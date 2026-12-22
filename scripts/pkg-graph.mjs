#!/usr/bin/env node
// Package-level import graph from real relative imports under packages/*.
// Prints sibling edges and strongly connected components (cycles).
// `--write-manifests` creates a missing packages/<dir>/package.json (ADR 0097, lane WS1).
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join, resolve, relative, sep } from "node:path";
import { spawnSync } from "node:child_process";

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
export const BLOCKED = /^packages\/(device\/nativeExports|runtime\/natives)\.tsx?$/;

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

// ADR 0110: core (L10) imports only packages that do not depend on core. Packages that do (transitively, per package.json) are computed, plus src/shell and apps. CORE mirrors scripts/core-guard.mts (a .mts, not loadable here).
const CORE = ["packages/core/", "packages/a2ui/", "src/app/", "src/renderer/", "src/a2ui/", "packages/util/brand.ts", "packages/util/brandErrors.ts", "app.config.ts", "packages/native/registry.ts", "bootstrap/"];
const FIXED_ABOVE = ["src/shell", "apps"];
// packages whose @utopia deps reach @utopia/core (transitively), from their package.json
export function aboveCore(root) {
  const pk = join(root, "packages");
  const deps = new Map();
  for (const d of existsSync(pk) ? readdirSync(pk) : []) {
    const mf = join(pk, d, "package.json");
    if (!existsSync(mf)) continue;
    const dd = JSON.parse(readFileSync(mf, "utf8")).dependencies ?? {};
    deps.set(d, Object.keys(dd).filter((k) => k.startsWith("@utopia/")).map((k) => k.slice(8)));
  }
  const up = new Set();
  for (let grew = true; grew; ) {
    grew = false;
    for (const [d, ds] of deps) if (d !== "core" && !up.has(d) && ds.some((x) => x === "core" || up.has(x))) { up.add(d); grew = true; }
  }
  return [...up].sort().map((d) => `packages/${d}`);
}
const inCore = (f) => CORE.some((c) => (c.endsWith("/") ? f.startsWith(c) : f === c));
const under = (p, t) => p === t || p.startsWith(t + "/");

// Count of imports from core files into each ABOVE target (non-test sources).
export function coreUp(root) {
  const out = {};
  const ABOVE = [...FIXED_ABOVE, ...aboveCore(root)];
  const dirs = ["packages", "src", "bootstrap"].map((d) => join(root, d)).filter(existsSync);
  for (const f of dirs.flatMap((d) => walk(d))) {
    const rf = relative(root, f).split(sep).join("/");
    if (!inCore(rf) || /(?:\.test\.|\/__tests__\/)/.test(rf)) continue;
    for (const m of readFileSync(f, "utf8").matchAll(IMPORT)) {
      const abs = m[1].startsWith("@utopia/") ? join(root, "packages", m[1].slice(8)) : resolve(f, "..", m[1]);
      const rp = relative(root, abs).split(sep).join("/");
      const t = ABOVE.find((a) => under(rp, a));
      if (t) out[t] = (out[t] ?? 0) + 1;
    }
  }
  return out;
}

// ADR 0111 clause 4: util is the one home of the small helpers. Names are derived from packages/util/*.ts exports (pad2 also bans pad).
// exports: another package exports a util name; locals: another package defines one (const/let/function, not exported); siblingImports: a util name imported from a sibling package, not @utopia/util.
const DEF = /^[ \t]*(export\s+)?(?:declare\s+)?(?:async\s+)?(?:const|let|function)\s+([A-Za-z_$][\w$]*)/gm;
const NAMED_IMPORT = /(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
// only the helper modules: util's ports, UI state and platform flags are not helpers other packages copy
const HELPERS = /^(?:obj|id|date|hash|strhash|bytes|json|store|text|math|time|url)\.ts$/;
export function utilNames(root) {
  const dir = join(root, "packages/util"), names = new Set();
  if (!existsSync(dir)) return names;
  for (const f of walk(dir)) {
    if (!HELPERS.test(f.slice(dir.length + 1))) continue;
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|function)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of src.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm)) for (const n of m[1].split(",")) { const a = n.trim().split(/\s+as\s+/).pop(); if (a && !a.startsWith("type ")) names.add(a); }
  }
  for (const n of [...names]) if (/\d$/.test(n) && n.replace(/\d+$/, "").length > 2) names.add(n.replace(/\d+$/, ""));
  names.delete("");
  return names;
}
export function utilCopies(root) {
  const names = utilNames(root), out = { exports: 0, locals: 0, siblingImports: 0 };
  const dirs = ["packages", "src"].map((d) => join(root, d)).filter(existsSync);
  const all = dirs.flatMap((d) => walk(d)).map((f) => [f, relative(root, f).split(sep).join("/")]);
  // git-ignored files (the generated tools overlay) are not hand-written code: leave them out
  const ig = spawnSync("git", ["check-ignore", "-z", "--stdin"], { cwd: root, input: all.map(([, r]) => r).join("\0"), encoding: "utf8" });
  const ignored = new Set((ig.stdout || "").split("\0").filter(Boolean));
  for (const [f, rf] of all) {
    if (ignored.has(rf)) continue;
    if (rf.startsWith("packages/util/") || /(?:\.test\.|\/__tests__\/|\.gen\.|\.d\.ts$)/.test(rf)) continue;
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(DEF)) if (names.has(m[2])) out[m[1] ? "exports" : "locals"]++;
    for (const m of text.matchAll(NAMED_IMPORT)) {
      const spec = m[2];
      if (spec === "@utopia/util" || spec.startsWith("@utopia/util/")) continue;
      const abs = spec.startsWith("@utopia/") ? join(root, "packages", spec.slice(8)) : spec.startsWith(".") ? resolve(f, "..", spec) : null;
      if (!abs || under(relative(root, abs).split(sep).join("/"), "packages/util")) continue;
      for (const n of m[1].split(",")) if (names.has(n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0])) out.siblingImports++;
    }
  }
  return out;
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
  return { cycleNodes: sccs(edges(root, { blocked: false })).reduce((a, c) => a + c.length, 0), srcImports, relCross, coreUp: coreUp(root), utilCopies: utilCopies(root) };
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
  console.log(`util copies: ${JSON.stringify(utilCopies(root))}`);
  console.log(`\n# cycles (strongly connected components): ${cyc.length}`);
  for (const c of cyc) console.log(`${c.length}: ${c.join(" ")}`);
}
