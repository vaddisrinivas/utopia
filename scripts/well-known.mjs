// The two files that let a phone open https://<domain>/open#… in the installed app (app.config.ts associatedDomains / autoVerify).
// Both name the signer, which only the owner knows: APPLE_TEAM_ID and ANDROID_CERT_SHA256 (public values; pages.yml reads them from the
// repository variables of those names). Without a value its file is not written.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function wellKnown(id, env) {
  const { APPLE_TEAM_ID: team, ANDROID_CERT_SHA256: cert } = env, out = {};
  if (team) {
    if (!/^[A-Z0-9]{10}$/.test(team)) throw new Error("APPLE_TEAM_ID must be the 10-character Apple team id");
    out["apple-app-site-association"] = { applinks: { details: [{ appIDs: [`${team}.${id}`], components: [{ "/": "/open*" }, { "/": "/app/*" }] }] } };
  }
  if (cert) {
    const certs = cert.split(/[,\s]+/).filter(Boolean); // a store re-signs the app: both fingerprints may be listed
    if (!certs.every((c) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(c))) throw new Error("ANDROID_CERT_SHA256 must be SHA-256 fingerprints as keytool prints them (AA:BB:…, 32 bytes)");
    out["assetlinks.json"] = [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: id, sha256_cert_fingerprints: certs.map((c) => c.toUpperCase()) } }];
  }
  return out;
}

export function writeWellKnown(dist, id, env) {
  const files = Object.entries(wellKnown(id, env));
  if (!files.length) return;
  mkdirSync(join(dist, ".well-known"), { recursive: true });
  for (const [name, body] of files) writeFileSync(join(dist, ".well-known", name), JSON.stringify(body) + "\n");
}
