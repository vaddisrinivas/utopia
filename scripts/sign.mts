// Publish a signed app source: tsx scripts/sign.mts out/repo.json apps/*.utopia.json
// The secret key lives in .utopia-key (made on first run, never committed). Devices pin your key per app.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { check } from "../packages/runtime/package";
import { fingerprint, keygen, sign } from "../packages/sync/sign";

const [out, ...files] = process.argv.slice(2);
if (!existsSync(".utopia-key")) writeFileSync(".utopia-key", keygen().secret, { mode: 0o600 });
const secret = readFileSync(".utopia-key", "utf8").trim();
const apps = files.map((f) => JSON.parse(readFileSync(f, "utf8"))).filter((p) => !check(p).length).map((p) => sign(p, secret));
writeFileSync(out, JSON.stringify(apps));
console.log(`signed ${apps.length} apps as ${fingerprint(apps[0]?.signature?.key ?? "")} → ${out}`);
