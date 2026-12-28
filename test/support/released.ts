// The whole library of a released version, 2.8.9 for most (packages/device/device.ts and all it uses), built from git: what a person's device really ran before it was updated.
// It asks this version's test doubles for the disk, the secrets and the folder; the words and starter apps it carries are left out.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

type Lib = typeof import("@utopia/device/device") & { applock: typeof import("@utopia/sync/applock"); backup: typeof import("@utopia/device/backup") };
/** 2.8.9 as it was given out: the public repository's main. */
export const V289 = "77bed5b21c4ffd335046d6b4cf34d76c783f9091";
const OURS = ["@utopia/net/secrets", "@utopia/sync/store", "@utopia/sync/storage", "@utopia/ai/here"];
/** One copy of it per name: a device each, as they share no memory. `load` gives one started anew (after `vi.resetModules()`), `done` removes the files. */
export const library289 = (...names: string[]) => library(V289, ...names);
export async function library(ref: string, ...names: string[]) {
  const src = mkdtempSync(join(tmpdir(), "v289-")), out = mkdtempSync(join(import.meta.dirname, ".v289-")), git = (...a: string[]) => execFileSync("git", a, { maxBuffer: 1 << 30 });
  try {
    execFileSync("tar", ["-x", "-C", src], { input: git("archive", ref, ...git("ls-tree", "--name-only", ref).toString().trim().split("\n").filter((x) => !["test", "docs", "android", "ios", ".github"].includes(x))) });
    writeFileSync(join(src, "entry.ts"), 'export * from "./packages/device/device";\nexport * as applock from "./packages/sync/applock";\nexport * as backup from "./packages/device/backup";\n');
    await build({
      entryPoints: names.map((n) => ({ in: join(src, "entry.ts"), out: n })), outdir: out, outExtension: { ".js": ".mjs" }, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], logLevel: "error", jsx: "automatic",
      alias: { "@utopia": join(src, "packages"), "@": join(src, "src") }, loader: { ".png": "dataurl", ".ttf": "empty", ".html": "text" },
      plugins: [{ name: "ours", setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (a) => ((a.path.startsWith("@utopia/") && !OURS.includes(a.path)) || a.path.startsWith("@/") || a.kind === "entry-point" ? undefined : { path: a.path, external: true }));
        b.onLoad({ filter: /strings\/words\/\w+\.json$/ }, () => ({ contents: "{}", loader: "json" }));
      } }],
    });
    const load = (n: string) => import(/* @vite-ignore */ join(out, `${n}.mjs`)) as Promise<Lib>;
    return { libs: await Promise.all(names.map(load)), load, done: () => rmSync(out, { recursive: true, force: true }) };
  } catch (e) { rmSync(out, { recursive: true, force: true }); throw e; } finally { rmSync(src, { recursive: true, force: true }); }
}
/** The sync code of a version from git, in one file. */
export async function engine(ref: string, mods = ["folder", "nearby", "sync", "crdt", "shared", "sealed", "drive", "keybox"]): Promise<any> {
  const dir = mkdtempSync(join(tmpdir(), "engine-")), out = join(import.meta.dirname, `.engine-${ref.replace(/\W/g, "")}-${process.pid}.mjs`), git = (...a: string[]) => execFileSync("git", a, { maxBuffer: 1 << 30 });
  try {
    const top = git("ls-tree", "--name-only", ref).toString().trim().split("\n").filter((x) => !["test", "docs", "android", "ios", ".github"].includes(x)), all = new Set(git("ls-tree", "-r", "--name-only", ref, "packages/sync", "packages/runtime/session").toString().split("\n"));
    execFileSync("tar", ["-x", "-C", dir], { input: git("archive", ref, ...top) });
    writeFileSync(join(dir, "entry.ts"), mods.flatMap((m) => { const at = [`packages/runtime/session/${m}.ts`, `packages/sync/${m}.ts`].find((p) => all.has(p)); return at ? [`export * as ${m} from "./${at.slice(0, -3)}";`] : []; }).join("\n"));
    await build({
      entryPoints: [join(dir, "entry.ts")], outfile: out, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], logLevel: "error", jsx: "automatic", alias: { "@utopia": join(dir, "packages"), "@": join(dir, "src") }, loader: { ".png": "dataurl", ".ttf": "empty", ".html": "text" },
      plugins: [{ name: "npm-stays", setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (a) => (a.path.startsWith("@utopia/") || a.path.startsWith("@/") || a.kind === "entry-point" ? undefined : { path: a.path, external: true }));
        b.onLoad({ filter: /strings\/words\/\w+\.json$/ }, () => ({ contents: "{}", loader: "json" }));
      } }],
    });
    return await import(/* @vite-ignore */ out);
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(out, { force: true }); }
}
