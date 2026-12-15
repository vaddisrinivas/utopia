// Moves the runtime out of src/ (docs/decisions/0059-core-freeze.md): src/utopia/*, src/net/*, src/capabilities/* go to packages/<area>/, and every import
// and path mention follows. Re-runnable: run it again after merging a lane that added files under src/utopia (they get an area and move) or edited moved files
// (a specifier that no longer resolves is read as it was written, from the old directory, and rewritten). Nothing to do: it changes nothing.
//   npx tsx scripts/move-runtime.mts            move + rewrite       npx tsx scripts/move-runtime.mts --check   exit 1 if anything would change
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";

// Area of each src/utopia file, by name without extension; a file not listed here goes to DEFAULT. src/net and src/capabilities move whole.
const AREAS: Record<string, string> = Object.fromEntries(Object.entries({
  sync: "crdt sync syncStatus syncWake syncWarn deltas devicesync devicekeys nostr nearby nearbyHere carrier channel channels vault sealed shared session sign tokens transparency conflicts folder google googleNative drive drime clouds backup backups blobs storage mirrors invite routes jobs publish feed",
  ai: "agent ai aiedit appEval brain deviceModel freehand modelrunner embed toolhost toolload consolidate prompt skills skills.gen guide spend here text3d",
  device: "device home modes osModes quick quickadd voice watch watchmail glance attention lock applock solo tv tvRoom platform resume restore firstRun bundle bundled starters curated pack families targets profile crash log",
  blocks: "calendar csv csvText bank barcode qr qrcode.d yaml base64 types grid timeline reorder suggest richtext depth draw plot3d scene3d vega board game gameDef live mark hotkeys fsrs translit",
}).flatMap(([area, names]) => names.split(" ").map((n) => [n, area])));
const DEFAULT = "runtime", WHOLE: Record<string, string> = { "src/net": "packages/net", "src/capabilities": "packages/capabilities" };
const check = process.argv.includes("--check");

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim(); process.chdir(root);
const sh = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const tracked = () => sh("ls-files", "-z").split("\0").filter(Boolean);
const stem = (f: string) => f.replace(/\.(web|ios|android|native)(?=\.[a-z]+$)/, "").replace(/\.(tsx?|json|mts|js)$/, "");
const AREA_DIRS = new Set([...new Set(Object.values(AREAS)), DEFAULT].map((a) => `packages/${a}`));

// where a file written in src/ was before: the origin of anything under a moved dir
const originOf = (f: string): string => {
  for (const [from, to] of Object.entries(WHOLE)) if (f.startsWith(`${to}/`)) return from + f.slice(to.length);
  const m = /^(packages\/[^/]+)\/(.+)$/.exec(f);
  return m && AREA_DIRS.has(m[1]) ? `src/utopia/${m[2]}` : f;
};
const target = (f: string): string => {
  for (const [from, to] of Object.entries(WHOLE)) if (f.startsWith(`${from}/`)) return to + f.slice(from.length);
  if (!f.startsWith("src/utopia/")) return f;
  const rest = f.slice("src/utopia/".length);
  return `packages/${AREAS[stem(rest)] ?? DEFAULT}/${rest}`;
};

// 1. move
let files = tracked(), moved = 0;
for (const f of files) {
  const to = target(f);
  if (to === f) continue;
  moved++;
  if (check) continue;
  mkdirSync(dirname(to), { recursive: true }); sh("mv", f, to);
}
if (!check) files = tracked();
const vindex = new Map<string, string>(); // where a file was (or is) -> where it is
for (const f of check ? files.map(target) : files) vindex.set(originOf(f), f);
const real = new Set(files.map(check ? target : (f) => f));

// 2. specifiers
const EXT = ["", ".ts", ".tsx", ".web.ts", ".web.tsx", ".ios.ts", ".android.ts", ".native.ts", ".d.ts", ".js", ".mjs", ".cjs", ".json", ".mts"];
const resolveIn = (p: string, has: (x: string) => boolean): { file: string; dir: boolean } | null => {
  for (const e of EXT) if (has(p + e)) return { file: p + e, dir: false };
  for (const e of EXT.slice(1, 4)) if (has(`${p}/index${e}`)) return { file: `${p}/index${e}`, dir: true };
  return null;
};
const CODE = /\.(tsx?|mts|cts|jsx?|mjs|cjs)$/;
let edited = 0;
const rel = (from: string, to: string) => { const r = relative(dirname(from), to).split(sep).join("/"); return r.startsWith(".") ? r : `./${r}`; };
for (const f of files.filter((x) => CODE.test(x) && !x.startsWith("node_modules/"))) {
  const cur = check ? target(f) : f, src = readFileSync(f, "utf8"), vdir = dirname(originOf(cur));
  const out = src.replace(/(["'])(\.{1,2}\/[^"'\\\n]*)\1/g, (all, q: string, spec: string) => {
    if (resolveIn(normalize(join(dirname(cur), spec)), (x) => real.has(x))) return all; // resolves as written: already right
    const hit = resolveIn(normalize(join(vdir, spec)), (x) => vindex.has(x) || real.has(x));
    if (!hit) return all;
    const to = vindex.get(hit.file) ?? hit.file;
    const bare = hit.dir ? to.replace(/\/index\.[a-z]+$/, "") : /\.(tsx?|mts|jsx?|mjs|cjs|json)$/.test(spec) ? to : stem(to).replace(/\.d$/, ".d");
    return q + rel(cur, hit.dir ? bare : bare) + q;
  });
  if (out !== src) { edited++; if (!check) writeFileSync(f, out); }
}

// 3. paths written out ("src/utopia/sign.ts" in docs, scripts, configs)
const TEXT = /\.(md|mdx|json|ya?ml|sh|txt|toml|mts|mjs|cjs|js|ts|tsx|swift|kt|rs)$|(^|\/)(\.gitignore|\.mirror-allow|CODEOWNERS)$/;
let texts = 0;
for (const f of files) {
  if (!TEXT.test(f) || f === "package-lock.json" || f.startsWith("test/golden/") || f.startsWith("docs/contracts/") || /^packages\/spec\/.*\.json$/.test(f) || f === "scripts/move-runtime.mts") continue;
  let src: string; try { src = readFileSync(f, "utf8"); } catch { continue; }
  const out = src.replace(/src\/(net|capabilities)(?=\/)/g, "packages/$1").replace(/src\/(utopia|net|capabilities)\/([A-Za-z0-9_./-]*[A-Za-z0-9_])/g, (all, d: string, rest: string) => {
    if (d !== "utopia") return `packages/${d}/${rest}`;
    const hit = resolveIn(`src/utopia/${rest}`, (x) => vindex.has(x));
    if (!hit) return all;
    const to = vindex.get(hit.file)!;
    return /\.[a-z]+$/.test(rest) && !/\.(web|d)$/.test(rest) && hit.file === `src/utopia/${rest}` ? to : stem(to);
  });
  if (out !== src) { texts++; if (!check) writeFileSync(f, out); }
}
console.log(`move-runtime: ${moved} files moved, ${edited} files' imports rewritten, ${texts} files' path mentions rewritten`);
if (check && (moved || edited || texts)) process.exit(1);
