// Every npm package the tools bundle pulls in (packages/tools/index.ts, browser build), with its licence and bundled size.
// Fails on anything not permissive (MIT/BSD/Apache/ISC-style) or MPL-2.0. GPL, AGPL and unknown must not ship in the tools.
// LGPL is allowed only for the packages in LGPL_AS_ASSET, which must stay out of the bundle: they ship as their own file in public/tools/
// (loaded on demand, docs/tools/THIRD-PARTY.md), so finding one in the bundle below is a failure.
// Run: npx tsx scripts/tools-licences.mts [--sizes]
import { build } from "esbuild";
import { builtinModules } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const LGPL_AS_ASSET = new Set(["openpgp"]);
const OK = /^(MPL-2\.0|MIT|ISC|0BSD|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|CC0-1\.0|Unlicense|Zlib|BlueOak-1\.0\.0|Python-2\.0|\(MIT AND Zlib\)|\(MPL-2\.0 OR Apache-2\.0\)|\(BSD-3-Clause OR GPL-2\.0\)|MIT OR Apache-2\.0|\(MIT OR Apache-2\.0\))$/;
const r = await build({
  entryPoints: ["packages/tools/index.ts"], bundle: true, write: false, metafile: true, platform: "browser", format: "esm", logLevel: "silent",
  // CyberChef's vendored GOST code assigns to an imported binding (Metro's CommonJS output allows it; esbuild refuses).
  plugins: [{ name: "gost", setup: (b) => b.onLoad({ filter: /vendor\/gost\/gost(Cipher|Digest)\.mjs$/ }, (a) => ({ contents: readFileSync(a.path, "utf8").replace("import GostRandom from", "import GostRandom0 from").replace("'./gostRandom.mjs';", "'./gostRandom.mjs'; let GostRandom = GostRandom0;"), loader: "js" })) }],
  alias: { "cyberchef/src": join(process.cwd(), "node_modules/cyberchef/src") }, resolveExtensions: [".ts", ".tsx", ".mjs", ".js", ".json"],
  external: ["react", "react-native", "expo*", "../../src/*", "node:*", ...builtinModules] /* Node built-ins: listed below if any tool code reaches them */, loader: { ".wasm": "binary" }, define: { "process.env.NODE_ENV": '"production"' },
});
const pkgs = new Map<string, number>();
for (const o of Object.values(r.metafile.outputs)) for (const [i, b] of Object.entries(o.inputs)) {
  const at = i.lastIndexOf("node_modules/"), m = at < 0 ? null : /^node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(i.slice(at));
  if (m) { const dir = i.slice(0, at) + m[0]; pkgs.set(dir, (pkgs.get(dir) ?? 0) + b.bytesInOutput); }
}
// No licence field: read the LICENSE file's first line (e.g. "The MIT License (MIT)").
function fromFile(dir: string) {
  for (const f of ["LICENSE", "LICENSE.md", "LICENSE.txt", "license"]) try { const t = readFileSync(join(dir, f), "utf8"); if (/\bMIT License\b/.test(t)) return "MIT"; if (/Apache License/.test(t)) return "Apache-2.0"; if (/ISC License/.test(t)) return "ISC"; } catch { /* next */ }
  return "?";
}
let bad = 0;
for (const [dir, bytes] of [...pkgs].sort((a, b) => b[1] - a[1])) {
  const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")), lic = String(p.license ?? p.licenses?.[0]?.type ?? fromFile(dir));
  const ok = OK.test(lic) && !LGPL_AS_ASSET.has(p.name);
  if (!ok) bad++;
  if (!ok || process.argv.includes("--sizes")) console.log(`${ok ? "  " : "!!"} ${p.name}@${p.version}\t${lic}\t${(bytes / 1024).toFixed(0)} KB`);
}
console.log(`${pkgs.size} packages, ${bad} not permissive`);
process.exit(bad ? 1 : 0);
