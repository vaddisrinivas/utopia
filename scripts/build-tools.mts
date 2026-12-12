// Builds the tool families into signed bundles: npx tsx scripts/build-tools.mts [outdir=public/toolpack]  (key: .utopia-key, or the file in UTOPIA_KEY)
// Writes <outdir>/<family>.<sha>.js (one script per family, no eval, no imports) and a signed <outdir>/index.json, the same signature the apps catalog uses
// (src/utopia/sign.ts). It also writes packages/tools/catalog.json for the app to ship: tool id → family (so a tool app can show before any download) and the
// publisher key the app pins; bundles must verify against it. Run it from a checkout with the tools branch's files laid over master (npm run tools:dev).
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FAMILIES } from "../packages/tools/families";
import { sign, keyOf, fingerprint, type KeyNote } from "../src/utopia/sign";

const out = resolve(process.argv[2] ?? "public/toolpack"), root = resolve("."), T = join(root, "packages/tools");
const secret = readFileSync(process.env.UTOPIA_KEY ?? ".utopia-key", "utf8").trim();
const notes: KeyNote[] = existsSync(".utopia-keys.json") ? JSON.parse(readFileSync(".utopia-keys.json", "utf8")) : [];

// esbuild is stricter than Metro about two things in CyberChef's vendored code; everything else resolves the same way.
const plugin = {
  name: "tools",
  setup(b: import("esbuild").PluginBuild) {
    b.onLoad({ filter: /vendor\/gost\/gost(Cipher|Digest)\.mjs$/ }, (a) => ({ contents: readFileSync(a.path, "utf8").replace(/GostRandom = GostRandom \|\| root\.GostRandom;/, ""), loader: "js" }));
    b.onResolve({ filter: /^cyberchef\/src\// }, (a) => ({ path: join(root, "node_modules", a.path) + (/\.[mc]?js$/.test(a.path) ? "" : ".mjs") }));
  },
};
const entry = (fam: string, files: string[], ids: string[]) => `import ${JSON.stringify(join(T, "buffer-global"))};
import { runTool } from ${JSON.stringify(join(T, "run"))};
${fam === "chef-g-p" ? `import { runJs } from ${JSON.stringify(join(T, "chef-g-p-jsrun"))};\n` : ""}${files.map((f, i) => `import { tools as g${i} } from ${JSON.stringify(join(T, f))};`).join("\n")}
const keep = new Set(${JSON.stringify(ids)}), by = new Map([${files.map((_, i) => `...g${i}`).join(",")}].filter((t) => keep.has(t.id)).map((t) => [t.id, t]));
((globalThis as any).__utopiaTools ??= {})[${JSON.stringify(fam)}] = { ids: [...by.keys()], run: (id: string, form: any, io: any) => runTool(by.get(id)!, form, io)${fam === "chef-g-p" ? ", js: runJs" : ""} };`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const families: Record<string, { file: string; sha256: string; size: number; ids: string[] }> = {}, { fam } = JSON.parse(readFileSync(join(T, "catalog.json"), "utf8")) as { fam: Record<string, string> }; // npx tsx scripts/tools-list.mts writes the family of each tool
for (const [name, files] of Object.entries(FAMILIES)) {
  const ids = Object.keys(fam).filter((id) => fam[id] === name);
  const r = await build({
    stdin: { contents: entry(name, files, ids), resolveDir: root, loader: "ts" }, bundle: true, format: "iife", platform: "browser", minify: true, write: false, logLevel: "error", outfile: "o.js",
    alias: { tslib: "tslib/tslib.es6.mjs" }, define: { "process.env.EXPO_BASE_URL": '""', "process.env.NODE_ENV": '"production"' }, loader: { ".wasm": "binary" },
    conditions: ["browser"], resolveExtensions: [".ts", ".tsx", ".js", ".mjs", ".json"], plugins: [plugin],
    external: ["node:*", "fs", "path", "crypto", "os", "zlib", "child_process", "http", "https", "net", "tls", "worker_threads"],
  });
  const code = r.outputFiles[0].contents, sha256 = createHash("sha256").update(code).digest("hex"), file = `${name}.${sha256.slice(0, 12)}.js`;
  writeFileSync(join(out, file), code);
  families[name] = { file, sha256, size: code.length, ids };
  console.log(`${name}: ${ids.length} tools, ${(code.length / 1e6).toFixed(1)} MB`);
}
const at = Math.floor(Date.now() / 1000), key = keyOf(secret);
writeFileSync(join(out, "index.json"), JSON.stringify(sign({ name: "Utopia tools", publisher: fingerprint(key), at, families }, secret, notes)));
writeFileSync(join(T, "catalog.json"), JSON.stringify({ key, fam }) + "\n");
console.log(`${Object.keys(fam).length} tools in ${Object.keys(families).length} families, signed ${fingerprint(key)}`);
