// Registry operations (ADR 0068): produces the signed static index. Keys come from files named in env, never from the repo:
//   UTOPIA_ROOT_KEY  offline root secret (base64), only for `cert`   UTOPIA_CI_KEY  CI release secret (base64)   UTOPIA_REGISTRY  output dir (default registry-out)
// npx tsx scripts/registry.mts keygen <file>                      new base64 secret in <file>, prints the public key
//   cert <ci-public-key> [--epoch n] [--revoke key]… [--days 365]  root signs (or rotates to) a CI key -> cert.json
//   publish <manifest.json> [--approve]                            scan, then list, queue for review, or reject (files beside the manifest)
//   review [approve|reject <id> <version>]   takedown <id> [version] <reason…>   restore <id> [version]   rate <id> <1-5>   verify <root-public-key>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { certify, decide, emptyIndex, enqueue, keypair, publishEntry, rate, restore, scan, signIndex, takedown, verdict, verifyIndex, type Cert, type Queue, type Ratings, type SignedIndex } from "../relay/registry";

const [cmd, ...a] = process.argv.slice(2), out = process.env.UTOPIA_REGISTRY ?? "registry-out", DAY = 86400, LIFE = 14 * DAY;
mkdirSync(out, { recursive: true });
const rd = <T,>(f: string, d: T): T => (existsSync(join(out, f)) ? JSON.parse(readFileSync(join(out, f), "utf8")) : d), wr = (f: string, v: unknown) => writeFileSync(join(out, f), JSON.stringify(v, null, 1));
const secret = (env: string) => { const p = process.env[env]; if (!p) throw new Error(`Set ${env} to the key file's path`); return readFileSync(p, "utf8").trim(); };
const opt = (f: string) => a.flatMap((x, i) => (x === f ? [a[i + 1]] : []));
const now = Math.floor(Date.now() / 1000);
const reissue = (body: ReturnType<typeof emptyIndex>) => wr("index.json", signIndex(body, secret("UTOPIA_CI_KEY"), rd("cert.json", undefined as never)));
const body = () => rd<SignedIndex | undefined>("index.json", undefined)?.body ?? emptyIndex(now + LIFE);

if (cmd === "keygen") {
  const k = keypair(); writeFileSync(a[0], k.secret, { mode: 0o600, flag: "wx" }); /* never over a key that is there */ console.log(k.key);
} else if (cmd === "cert") {
  const cert: Cert = { key: a[0], epoch: Number(opt("--epoch")[0] ?? 1), expires: now + Number(opt("--days")[0] ?? 365) * DAY, revokes: opt("--revoke") };
  wr("cert.json", certify(secret("UTOPIA_ROOT_KEY"), cert)); console.log(`certified ${cert.key.slice(0, 8)} epoch ${cert.epoch}`);
} else if (cmd === "publish") {
  const m = JSON.parse(readFileSync(a[0], "utf8")), dir = dirname(a[0]);
  const files = Object.fromEntries((m.files ?? []).filter((f: { path: string }) => existsSync(join(dir, f.path))).map((f: { path: string }) => [f.path, readFileSync(join(dir, f.path))]));
  const findings = scan(m, Object.fromEntries(Object.entries(files).map(([p, b]) => [p, /\.(json|js|mjs|ts|md|txt)$/.test(p) ? String(b) : (b as Buffer)])));
  const v = a.includes("--approve") && verdict(findings) === "review" ? "publish" : verdict(findings);
  if (v === "reject") { console.error("rejected:\n" + findings.filter((f) => f.level === "block").map((f) => " - " + f.why).join("\n")); process.exit(1); }
  if (v === "review") { wr("review-queue.json", enqueue(rd<Queue>("review-queue.json", []), m, findings, now)); console.log(`queued ${m.id} ${m.version} for review`); }
  else { reissue(publishEntry(body(), m, now + LIFE)); console.log(`published ${m.id} ${m.version}`); }
} else if (cmd === "review") {
  const q = rd<Queue>("review-queue.json", []);
  if (a[0] === "approve" || a[0] === "reject") {
    wr("review-queue.json", decide(q, a[1], a[2], a[0] === "approve" ? "approved" : "rejected"));
    console.log(a[0] === "approve" ? `approved; now run: publish <manifest> --approve` : "rejected");
  } else console.log(JSON.stringify(q.filter((x) => x.status === "pending"), null, 1));
} else if (cmd === "takedown") reissue(takedown(body(), { id: a[0], ...(/^\d/.test(a[1] ?? "") && { version: a[1] }), reason: a.slice(/^\d/.test(a[1] ?? "") ? 2 : 1).join(" ") || "removed" }, now, now + LIFE));
else if (cmd === "restore") reissue(restore(body(), a[0], a[1], now + LIFE));
else if (cmd === "rate") wr("ratings.json", rate(rd<Ratings>("ratings.json", {}), a[0], Number(a[1])));
else if (cmd === "verify") { const r = verifyIndex(rd<SignedIndex>("index.json", undefined as never), a[0]); console.log(r.ok ? `ok seq ${r.index.seq}` : r.reason); process.exit(r.ok ? 0 : 1); }
else throw new Error("usage: registry.mts keygen|cert|publish|review|takedown|restore|rate|verify (see the header)");
