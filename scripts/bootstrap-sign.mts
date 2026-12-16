// Writes bootstrap/manifest.json: the sha256 of each bootstrap/<device>.utopia.json (ADR 0076). Run after any change to a bootstrap file, in a release commit that cites an Accepted ADR
// (bootstrap/ is core: scripts/core-guard.mts). `--check` only verifies (the release gate): exit 1 when the manifest is stale or a file is missing.
//   npx tsx scripts/bootstrap-sign.mts [--check]
// F2 HOOK: signing with the release key. Set BOOTSTRAP_SIGN_KEY (hex ed25519 secret) and the manifest gets `signature`; src/shell/bootstrap.ts verifies it once the key is pinned (packages/device/bootstrap.ts checkSignature).
import { readFileSync, writeFileSync } from "node:fs";
import { DEVICES, hashOf, type Manifest } from "../packages/device/bootstrap.ts";
import { canon, sign } from "../packages/sync/sign.ts";

const dir = new URL("../bootstrap/", import.meta.url), at = (f: string) => new URL(f, dir);
const manifest: Manifest = { version: 1, files: Object.fromEntries(DEVICES.map((d) => [d, { sha256: hashOf(JSON.parse(readFileSync(at(`${d}.utopia.json`), "utf8"))) }])) };
const key = process.env.BOOTSTRAP_SIGN_KEY;
if (key) manifest.signature = sign({ files: manifest.files }, key).signature;
const text = `${JSON.stringify(manifest, null, 2)}\n`;
if (process.argv.includes("--check")) {
  const now = JSON.parse(readFileSync(at("manifest.json"), "utf8")) as Manifest;
  if (canon(now.files) !== canon(manifest.files)) { console.error("bootstrap/manifest.json is stale: run npx tsx scripts/bootstrap-sign.mts"); process.exit(1); }
  console.log("bootstrap manifest ok");
} else { writeFileSync(at("manifest.json"), text); console.log(`wrote bootstrap/manifest.json (${DEVICES.length} files)`); }
