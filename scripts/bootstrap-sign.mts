// Writes bootstrap/manifest.json: the sha256 of each bootstrap/<device>.utopia.json (ADR 0076). Run after any change to a bootstrap file, in a release commit that cites an Accepted ADR
// (bootstrap/ is core: scripts/core-guard.mts). `--check` only verifies (the release gate): exit 1 when the manifest is stale or a file is missing.
//   npx tsx scripts/bootstrap-sign.mts [--check]
// Signing with the release key (SIGN1): set BOOTSTRAP_SIGN_KEY (hex ed25519 secret) and the manifest gets `signature`; verification is enforced once `releaseKey.pinned` is set (packages/device/bootstrap.ts).
import { readFileSync, writeFileSync } from "node:fs";
import { checkSignature, DEVICES, hashOf, type Manifest } from "@utopia/device/bootstrap";
import { sign } from "@utopia/spec/sign";
import { canon } from "@utopia/util/json";

const dir = new URL("../bootstrap/", import.meta.url), at = (f: string) => new URL(f, dir);
const manifest: Manifest = { version: 1, files: Object.fromEntries(DEVICES.map((d) => [d, { sha256: hashOf(JSON.parse(readFileSync(at(`${d}.utopia.json`), "utf8"))) }])) };
const key = process.env.BOOTSTRAP_SIGN_KEY;
if (key) manifest.signature = sign({ files: manifest.files }, key).signature;
const text = `${JSON.stringify(manifest, null, 2)}\n`;
if (process.argv.includes("--check")) {
  const now = JSON.parse(readFileSync(at("manifest.json"), "utf8")) as Manifest;
  if (canon(now.files) !== canon(manifest.files)) { console.error("bootstrap/manifest.json is stale: run npx tsx scripts/bootstrap-sign.mts"); process.exit(1); }
  if (!checkSignature.verify(now)) { console.error("bootstrap/manifest.json is not signed by the pinned release key: set BOOTSTRAP_SIGN_KEY and run npx tsx scripts/bootstrap-sign.mts"); process.exit(1); } // the app would refuse every bootstrap
  console.log("bootstrap manifest ok");
} else { writeFileSync(at("manifest.json"), text); console.log(`wrote bootstrap/manifest.json (${DEVICES.length} files)`); }
