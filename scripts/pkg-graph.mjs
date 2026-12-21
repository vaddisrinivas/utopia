#!/usr/bin/env node
// Package-level import graph from real relative imports under packages/*.
// Prints sibling edges and strongly connected components (cycles).
// `--write-manifests` creates a missing packages/<dir>/package.json (ADR 0097, lane WS1).
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join, resolve, relative, sep } from "node:path";

const IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["'](\.[^"']*|@utopia\/[^"']*)["']/g;
const SRC = /\.(?:[cm]?[jt]sx?)$/;

export function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (SRC.test(e.name)) out.push(p);
  }
  return out;
}

// node id for an absolute path: packages/<dir>, or "src" for everything else
export function nodeOf(root, abs) {
  const parts = relative(root, abs).split(sep);
  if (parts[0] === "packages" && parts.length > 1) return parts[1].replace(SRC, "");
  return parts[0] === "src" ? "src" : `~${parts[0]}`; // repo-root dirs (spec/v3, catalog) are not packages
}

// Core-blocked edges, listed and not counted as cycles: device/nativeExports.ts is the
// one device -> native re-export (core packages/core/sysApp.tsx reads `native` from device.ts); runtime/natives.ts loads the natives table whose home is core packages/native/registry.ts (ADR 0097). core/utopiaCatalog and core/basicCatalog import @utopia/kit (the extension registry and its components, which import core back): one listed pair, ADR 0098.
export const BLOCKED = /^packages\/(device\/nativeExports|runtime\/natives|core\/utopiaCatalog|core\/basicCatalog)\.tsx?$/;

export function edges(root, { tests = false, rel = false, blocked = true } = {}) {
  const pk = join(root, "packages");
  const map = new Map();
  for (const f of walk(pk)) {
    if (!tests && /(?:\.test\.|\/__tests__\/)/.test(f)) continue;
    if (!blocked && BLOCKED.test(relative(root, f).split(sep).join("/"))) continue;
    const from = nodeOf(root, f);
    for (const m of readFileSync(f, "utf8").matchAll(IMPORT)) {
      if (rel && m[1].startsWith("@")) continue;
      const to = m[1].startsWith("@utopia/") ? m[1].split("/")[1] : nodeOf(root, resolve(f, "..", m[1]));
      if (to === from || to.startsWith("..")) continue;
      if (!map.has(from)) map.set(from, new Map());
      map.get(from).set(to, (map.get(from).get(to) ?? 0) + 1);
    }
  }
  return map;
}

export function sccs(map) {
  const nodes = new Set(map.keys());
  for (const m of map.values()) for (const k of m.keys()) nodes.add(k);
  let i = 0;
  const idx = new Map(), low = new Map(), on = new Set(), st = [], out = [];
  const go = (v) => {
    idx.set(v, i); low.set(v, i++); st.push(v); on.add(v);
    for (const w of map.get(v)?.keys() ?? []) {
      if (!idx.has(w)) { go(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const c = [];
      let w;
      do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v);
      if (c.length > 1) out.push(c.sort());
    }
  };
  for (const v of [...nodes].sort()) if (!idx.has(v)) go(v);
  return out.sort((a, b) => b.length - a.length);
}

// Ratchet numbers (scripts/pkg-graph-baseline.json): they may only fall.
export function measure(root) {
  const pk = join(root, "packages");
  const isPkg = (t) => existsSync(join(pk, t, "package.json"));
  const map = edges(root);
  const srcImports = {};
  for (const [f, m] of map) if (m.has("src")) srcImports[f] = m.get("src");
  let relCross = 0;
  for (const m of edges(root, { rel: true }).values()) for (const [t, n] of m) if (isPkg(t)) relCross += n;
  return { cycleNodes: sccs(edges(root, { blocked: false })).reduce((a, c) => a + c.length, 0), srcImports, relCross };
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const root = process.cwd();
  const map = edges(root);
  if (process.argv.includes("--write-baseline")) {
    writeFileSync(join(root, "scripts/pkg-graph-baseline.json"), JSON.stringify(measure(root), null, 2) + "\n");
  }
  if (process.argv.includes("--write-manifests")) {
    const pk = join(root, "packages");
    for (const d of readdirSync(pk)) {
      const dir = join(pk, d);
      if (!statSync(dir).isDirectory() || existsSync(join(dir, "package.json"))) continue;
      const deps = [...(map.get(d)?.keys() ?? [])].filter((t) => t !== "src" && existsSync(join(pk, t)) && statSync(join(pk, t)).isDirectory()).sort();
      const man = { name: `@utopia/${d}`, version: "0.0.0", private: true };
      if (deps.length) man.dependencies = Object.fromEntries(deps.map((t) => [`@utopia/${t}`, "*"]));
      writeFileSync(join(dir, "package.json"), JSON.stringify(man, null, 2) + "\n");
    }
  }
  console.log("# package edges (non-test imports)");
  for (const [f, m] of [...map].sort()) console.log(`${f} -> ${[...m].sort().map(([t, n]) => `${t}(${n})`).join(" ")}`);
  const cyc = sccs(edges(root, { blocked: false })); // format.ts (core-blocked) edges are listed above but not counted
  console.log(`\n# cycles (strongly connected components): ${cyc.length}`);
  for (const c of cyc) console.log(`${c.length}: ${c.join(" ")}`);
}
