// Bundles the released 2.8.7 sync code (commit 5f092afb0, read straight from git) into one file, so mixed-version tests run what old devices really run.
// Run: node scripts/v287-fixture.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const SYNC = ["shortcode", "devicekeys", "live", "blobs", "folder", "nearby"], SESSION = ["sync", "crdt", "shared"];
const REV = "5f092afb0", dir = mkdtempSync(join(tmpdir(), "v287-"));
try {
  execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["archive", REV, "packages"], { maxBuffer: 1 << 28 }) });
  writeFileSync(join(dir, "entry.ts"), [...SYNC.map((m) => `export * as ${m} from "./packages/sync/${m}";`), ...SESSION.map((m) => `export * as ${m} from "./packages/runtime/session/${m}";`)].join("\n") + "\n");
  await build({
    entryPoints: [join(dir, "entry.ts")], outfile: "test/fixtures/v287/sync.mjs", bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], logLevel: "warning",
    alias: { "@utopia": join(dir, "packages") },
    plugins: [{ name: "npm-stays", setup: (b) => b.onResolve({ filter: /^[^./]/ }, (a) => (a.path.startsWith("@utopia/") ? undefined : { path: a.path, external: true })) }],
    banner: { js: `// Made by scripts/v287-fixture.mjs from ${REV}. Do not edit.` }, legalComments: "none",
  });
} finally { rmSync(dir, { recursive: true, force: true }); }
// Types for the tests: the old exports are called through today's signatures.
writeFileSync("test/fixtures/v287/sync.d.mts", [...SYNC.map((m) => [m, "sync"]), ...SESSION.map((m) => [m, "runtime/session"])].map(([m, at]) => `export declare const ${m}: typeof import("@utopia/${at}/${m}");\n`).join(""));
