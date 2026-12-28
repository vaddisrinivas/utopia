// An engine's real controller (games/<name>/src/main.js and its template) in a jsdom page of its own, with the drawing and the bridge stood in for.
import { build, version, type BuildOptions, type Plugin } from "esbuild";
import { createHash } from "node:crypto";
// @ts-expect-error jsdom ships no types here
import { JSDOM } from "jsdom";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const sha = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const built = new Map<string, Promise<string>>();

/** How a bundle is made is part of it: these count as its files too. */
const HOW = ["test/helpers/engine.ts", "tsconfig.json"];
/**
 * One bundle per engine and set of stand-ins, kept in the temp folder for every test file and run: a busy machine takes seconds for each. Stale once a file in it changes.
 * The hashes are of the very bytes esbuild was given, so a file edited during the build can't be kept as current.
 */
export async function bundle(key: string, options: BuildOptions, how = HOW): Promise<string> {
  const file = join(tmpdir(), `utopia-engine-${key}.json`), now = (p: string) => (existsSync(p) ? sha(readFileSync(p)) : "");
  try {
    const kept = JSON.parse(readFileSync(file, "utf8")) as { files: [string, string][]; code: string };
    if (kept.files.every(([p, h]) => now(p) === h)) return kept.code;
  } catch { /* none yet */ }
  const files = new Map(how.map((p) => [resolve(p), now(p)]));
  const reader: Plugin = { name: "reader", setup(b) { b.onLoad({ filter: /.*/, namespace: "file" }, (a) => { const contents = readFileSync(a.path); files.set(a.path, sha(contents)); return { contents, loader: "default" }; }); } };
  const code = (await build({ ...options, plugins: [...(options.plugins ?? []), reader], write: false })).outputFiles![0]!.text;
  writeFileSync(`${file}.${process.pid}`, JSON.stringify({ files: [...files], code }));
  renameSync(`${file}.${process.pid}`, file); // whole or not at all, with other workers writing
  return code;
}

/** `stubs`: module file name ("scene.js") -> source that replaces it; `globals` are set on the page before it runs. */
export async function engine(name: string, stubs: Record<string, string>, globals: Record<string, unknown> = {}, path = "") {
  const dir = resolve("games", name);
  const games = readdirSync(`${dir}/games`).filter((f) => f.endsWith(`.${name}.json`)).sort().map((f) => readFileSync(`${dir}/games/${f}`, "utf8"));
  const key = sha(JSON.stringify([version, dir, stubs, games]));
  if (!built.has(key)) built.set(key, bundle(key, {
    entryPoints: [`${dir}/src/main.js`], bundle: true, format: "iife", logLevel: "silent",
    plugins: [{ name: "stubs", setup(b) {
      b.onResolve({ filter: /^(engine|\w+):games$/ }, () => ({ path: "games", namespace: "stub" }));
      b.onResolve({ filter: /\.js$|:worker$/ }, (a) => (/[\\/]games[\\/]/.test(a.importer) && a.path.split("/").pop()! in stubs ? { path: a.path.split("/").pop()!, namespace: "stub" } : undefined));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.path === "games" ? `export default [${games.join(",")}];` : stubs[a.path]!, loader: "js" }));
    } }],
  }));
  const html = readFileSync(`${dir}/src/template.html`, "utf8").replace(/<script>[^]*?<\/script>/g, "");
  const page = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: `https://game.test/${path}` });
  page.window.DOMTokenList.prototype.supports = () => false; // jsdom throws for link relations
  Object.assign(page.window, { matchMedia: () => ({ matches: false, addEventListener() {} }), ResizeObserver: class { observe() {} disconnect() {} } }, globals); // what jsdom lacks
  page.window.eval(await built.get(key)!);
  await new Promise((r) => setTimeout(r, 20));
  return page.window as unknown as Window & typeof globalThis & Record<string, any>;
}

/** Stand-ins for what every engine draws and hears with. */
export const QUIET = {
  "audio.js": "export const tone = () => {}; export const sfx = () => {}; export const unlock = () => {}; export const setMuted = () => {}; export const muted = () => false; export const isMuted = () => false;",
  "xr.js": "export const setupXR = () => ({ update() {}, dispose() {} });",
};
