#!/usr/bin/env node
// Which packages a diff touches (ADR 0097, lane WS3): changed file -> owning packages/<name> -> every package that imports it, transitively.
// Pure `affected(files, graph)`; `graph` is the Map from scripts/pkg-graph.mjs `edges()` (from -> Map(to -> count)). `vitest related` stays the test selector:
// this only decides which fast paths are safe and explains why a package is in scope. An unknown path (root config, tsconfig, lockfile, scripts/, any package.json) selects everything.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { edges } from "./pkg-graph.mjs";

const DOC = /(^docs\/|\.md$)/;
const MANIFEST = /(^|\/)package(-lock)?\.json$/;

// kind: "all" (unknown path), "code" (a package, src or test file), "apps" (only apps/ and docs), "docs" (only docs)
export function affected(files, graph) {
  const rev = new Map();
  for (const [from, m] of graph) for (const to of m.keys()) (rev.get(to) ?? rev.set(to, []).get(to)).push(from);
  const why = new Map(); // node -> reason
  const queue = [];
  const seed = (n, f) => { if (!why.has(n)) { why.set(n, `changed ${f}`); queue.push(n); } };
  let all = null, apps = false, code = false;
  for (const f of files) {
    const pkg = /^packages\/([^/]+)/.exec(f);
    if (MANIFEST.test(f)) all ??= `${f} is a manifest or lockfile`;
    else if (DOC.test(f)) continue;
    else if (f.startsWith("apps/")) apps = true;
    else if (f.startsWith("test/")) code = true; // tests are selected by `vitest related`; no package owns them
    else if (pkg) { code = true; seed(pkg[1].replace(/\.[cm]?[jt]sx?$/, ""), f); }
    else if (f.startsWith("src/")) { code = true; seed("src", f); }
    else all ??= `${f} is not owned by a package`;
  }
  for (let n; (n = queue.shift()); ) for (const d of rev.get(n) ?? []) if (!why.has(d)) { why.set(d, `imports ${n}`); queue.push(d); }
  const kind = all ? "all" : code ? "code" : apps ? "apps" : "docs";
  return { kind, all: Boolean(all), reason: all, packages: [...why.keys()].sort(), why: Object.fromEntries(why) };
}

export function explain(r) {
  if (r.all) return `all: ${r.reason}`;
  const lines = [`${r.kind}: ${r.packages.length} package(s)`];
  for (const p of r.packages) lines.push(`  ${p}: ${r.why[p]}`);
  return lines.join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const args = process.argv.slice(2).filter((a) => a !== "--explain");
  const range = args[0] ?? `${execFileSync("git", ["merge-base", "master", "HEAD"], { encoding: "utf8" }).trim()}..HEAD`;
  const files = execFileSync("git", ["diff", "--name-only", "--diff-filter=d", range], { encoding: "utf8" }).split("\n").filter(Boolean);
  const r = affected(files, edges(process.cwd(), { tests: true }));
  console.log(process.argv.includes("--explain") ? explain(r) : JSON.stringify({ kind: r.kind, packages: r.packages }));
}
