// test/apps-usage.json: which live apps/ each test file needs (ADR 0096). Generated from the tests' own string literals; never hand-edited.
//   "all"      whole-corpus or variable-id reads (readdir of apps/, apps/${id}): keep on live apps/, never move to fixtures (that would weaken them)
//   [ids...]   the app ids named by literal paths (apps/<id>.utopia.json, apps/system/<id>.utopia.json)
//   "none"     mentions apps/ only as a temp or non-live path
// Usage: tsx scripts/apps-usage.mts [--write]   (default prints the counts; --write rewrites test/apps-usage.json)
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export type Usage = "all" | "none" | string[];
export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const MANIFEST = "test/apps-usage.json";

/** Every .ts/.tsx under test/, relative with forward slashes, sorted. */
const testFiles = (root: string): string[] => {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      if (name === "__snapshots__" || name === "node_modules") continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name)) out.push(relative(root, p).split("\\").join("/"));
    }
  };
  walk(join(root, "test"));
  return out.sort();
};

/** Classify one file's text. A literal reads an app only when it starts (after ./ or ../) with apps/ and sits in quotes or backticks.
 *  `live(id)` says whether apps/<id>.utopia.json exists: a literal naming a missing app is not a live read, so it does not count. */
export const classify = (text: string, live: (id: string) => boolean = () => true): Usage | undefined => {
  if (!text.includes("apps/")) return undefined;
  const ids = new Set<string>();
  let whole = false;
  for (const m of text.matchAll(/["'`](?:\.{1,2}\/)*apps\/([^"'`]*)["'`]/g)) {
    const rest = m[1];
    if (rest.includes("${") || !rest.endsWith(".utopia.json")) whole = true;
    else if (live(rest.slice(0, -".utopia.json".length))) ids.add(rest.slice(0, -".utopia.json".length));
  }
  if (whole) return "all";
  return ids.size ? [...ids].sort() : "none";
};

/** The whole manifest for `root`: files that mention apps/, in path order. Pure: reads only. */
export const buildUsage = (root = ROOT): Record<string, Usage> => {
  const out: Record<string, Usage> = {};
  for (const f of testFiles(root)) {
    const u = classify(readFileSync(join(root, f), "utf8"), (id) => existsSync(join(root, "apps", `${id}.utopia.json`)));
    if (u !== undefined) out[f] = u;
  }
  return out;
};

export const counts = (m: Record<string, Usage>) => {
  const vals = Object.values(m);
  return { all: vals.filter((v) => v === "all").length, listed: vals.filter(Array.isArray).length, none: vals.filter((v) => v === "none").length };
};

export const render = (m: Record<string, Usage>) => `${JSON.stringify(m, null, 1)}\n`;

if (process.argv[1]?.endsWith("apps-usage.mts")) {
  const m = buildUsage(ROOT);
  if (process.argv.includes("--write")) writeFileSync(join(ROOT, MANIFEST), render(m));
  const c = counts(m);
  console.log(`apps-usage: all ${c.all}, listed ${c.listed}, none ${c.none}`);
}
