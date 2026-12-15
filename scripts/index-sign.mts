// Edits and signs a tool-pack index (the key ceremony's hook): npx tsx scripts/index-sign.mts <index.json> [--min-app 2.3.0] [--deny-tool id] [--deny-family name] [--deny-catalog app-id] [--allow-all] [--cosign]
// Without --cosign: sets the policy (min app, kill switch) and signs as the primary publisher (key: .utopia-key, or the file in UTOPIA_KEY). Policy edits drop every earlier signature.
// With --cosign: adds this key's signature over the index as it is, for a second signer on another device. docs/guide/publisher-keys.md has the runbook.
import { readFileSync, writeFileSync } from "node:fs";
import { cosign, fingerprint, keyOf, sign } from "../packages/sync/sign";

const [file, ...a] = process.argv.slice(2);
if (!file) throw new Error("usage: index-sign.mts <index.json> [--min-app v] [--deny-tool id] [--deny-family f] [--deny-catalog id] [--allow-all] [--cosign]");
const secret = readFileSync(process.env.UTOPIA_KEY ?? ".utopia-key", "utf8").trim();
const arg = (f: string) => a.flatMap((x, i) => (x === f ? [a[i + 1]] : []));
const { signature, cosigs, ...idx } = JSON.parse(readFileSync(file, "utf8")) as { signature?: { keys?: never }; cosigs?: never; minApp?: string; deny?: Record<string, string[]> };
let out;
if (a.includes("--cosign")) out = cosign({ ...idx, signature, cosigs } as never, secret);
else {
  if (arg("--min-app")[0]) idx.minApp = arg("--min-app")[0];
  const deny = a.includes("--allow-all") ? {} : { ...idx.deny };
  for (const [flag, k] of [["--deny-tool", "tools"], ["--deny-family", "families"], ["--deny-catalog", "catalog"]]) if (arg(flag).length) deny[k] = [...new Set([...(deny[k] ?? []), ...arg(flag)])];
  idx.deny = Object.keys(deny).length ? deny : undefined;
  out = sign(idx, secret, signature?.keys);
}
writeFileSync(file, JSON.stringify(out));
console.log(`${a.includes("--cosign") ? "cosigned" : "signed"} ${file} as ${fingerprint(keyOf(secret))}`);
