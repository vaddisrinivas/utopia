// Which test files need the whole shell (renderer catalog, system apps) loaded before their tests. Loading it is several seconds on a busy machine,
// inside the setup hook, so only a file whose imports can reach the shell's ports gets it. Decided here, from imports alone:
// `needsShell` (the file imports app code or a helper of its own, not just node and the leaf packages) and `reachesShell` (something it imports,
// however far down, uses the renderer host, a system app's package or an unfilled device port).
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const IMPORTS = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*|[mM]ock\(\s*)["']((?:@utopia\/|(?:\.\.\/)+(?:src|packages|scripts|games)\/|\.\/)[^"']*)["']/g;
const LEAF = /^(?:@utopia\/|(?:\.\.\/)+packages\/)(?:util|spec|types)\//;

export const needsShell = (source: string) => !/^\/\/ @no-shell$/m.test(source) && [...source.matchAll(IMPORTS)].some((m) => !LEAF.test(m[1]));

const ROOT = resolve(import.meta.dirname, "../..");
const PORTS = /[\\/](?:packages[\\/]core[\\/]host|src[\\/]shell[\\/]sys[\\/]lazyApp)\.ts$/;
// The library and native ports (ADR 0097) are filled by device.ts as it loads; code that reaches a port without it counts on the shell to load it.
const DEVICE_PORT = /[\\/]packages[\\/]util[\\/](?:library|native)Port\.ts$/, DEVICE = /[\\/]packages[\\/]device[\\/]device\.ts$/;
const EDGES = /(?:^\s*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s*|^\s*import\s*|\bimport\s*\(\s*|\brequire\(\s*|[mM]ock\(\s*)["']((?:@utopia\/|\.)[^"']*)["']/gm;
const ENDINGS = ["", ".web.tsx", ".web.ts", ".tsx", ".ts", ".js", ".mjs", "/index.web.tsx", "/index.tsx", "/index.ts", "/index.js"];
const found = new Map<string, string[]>();

const locate = (from: string, spec: string) => {
  const base = spec.startsWith("@utopia/") ? join(ROOT, "packages", spec.slice(8)) : resolve(dirname(from), spec);
  return ENDINGS.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile());
};
const imports = (file: string) => {
  let out = found.get(file);
  if (!out) found.set(file, (out = /\.(?:gen\.ts|json)$/.test(file) ? [] : [...readFileSync(file, "utf8").matchAll(EDGES)].flatMap((m) => locate(file, m[1]) ?? [])));
  return out;
};

export function reachesShell(testFile: string) {
  if (/\bimport\s*\(\s*[^"'\s]|import\.meta\.glob/.test(readFileSync(testFile, "utf8"))) return true; // a computed import: can't tell
  const seen = new Set([testFile]);
  for (const file of seen) { if (PORTS.test(file)) return true; for (const next of imports(file)) seen.add(next); }
  const all = [...seen];
  return all.some((f) => DEVICE_PORT.test(f)) && !all.some((f) => DEVICE.test(f));
}
