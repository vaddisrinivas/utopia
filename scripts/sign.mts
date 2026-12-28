// Publish a signed app source: tsx scripts/sign.mts out/repo.json apps/*.utopia.json
// The secret key lives in .utopia-key (made on first run, never committed). Devices pin your key per app.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { check } from "@utopia/runtime/package";
import { fingerprint, keygen, sign } from "@utopia/spec/sign";

const [out, ...files] = process.argv.slice(2);
if (!existsSync(".utopia-key")) writeFileSync(".utopia-key", keygen().secret, { mode: 0o600 });
const secret = readFileSync(".utopia-key", "utf8").trim();
const apps = files.flatMap((f) => { const p = JSON.parse(readFileSync(f, "utf8")), bad = check(p); if (bad.length) console.warn(`${f}: left out: ${bad[0]}`); return bad.length ? [] : [sign(p, secret, undefined, Date.now())]; });
writeFileSync(out, JSON.stringify(apps));
console.log(`signed ${apps.length} apps as ${fingerprint(apps[0]?.signature?.key ?? "")} → ${out}`);
