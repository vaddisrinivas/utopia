// The signed list the Mac app asks for before it takes a hosted web build (desktop/mac/site.swift): writes <dir>/site.json.
// Run it last, on the files exactly as they will be served. The key is hex (packages/spec/sign.ts keygen), never in a file of the repo.
//   UTOPIA_SITE_KEY=<secret hex | path of a file holding it> tsx scripts/site-sign.mts [dist]
// After a stolen or lost key: sign once with the spare and UTOPIA_SITE_NEXT=<new public key>; later lists are signed with that key.
//   tsx scripts/site-sign.mts keygen <new file>   → the secret goes into that file, the public half is printed
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keygen, keyOf, sign } from "../packages/spec/sign";

const SHELL = 1; // Site.shell in desktop/mac/site.swift: raise only for a build an older app can't run
const [a = "dist", b] = process.argv.slice(2);
if (a === "keygen") {
  if (!b) throw new Error("keygen needs a file for the secret");
  const { secret, key } = keygen();
  writeFileSync(b, secret + "\n", { mode: 0o600, flag: "wx" });
  console.log(`public key: ${key}`);
  process.exit(0);
}
const held = process.env.UTOPIA_SITE_KEY?.trim();
if (!held) throw new Error("UTOPIA_SITE_KEY is not set");
const secret = /^[0-9a-f]{64}$/.test(held) ? held : readFileSync(held, "utf8").trim();
const read = (f: string) => readFileSync(join(a, f));
const html = read("index.html").toString();
const base: string = JSON.parse(readFileSync("app.json", "utf8")).expo?.experiments?.baseUrl ?? "";
// what index.html names, then what sw.js lists (scripts/pwa.mjs)
const local = (ref: string) => {
  let p = ref.split(/[?#]/)[0]!;
  if (ref.startsWith("#") || p.startsWith("//") || p.includes(":")) return [];
  if (base && p.startsWith(base + "/")) p = p.slice(base.length);
  p = p.replace(/^\/+/, "");
  return p && !p.endsWith("/") && existsSync(join(a, p)) ? [p] : [];
};
const refs = [...html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g)].flatMap((m) => local(m[1]!));
const listed: string[] = JSON.parse(/const FILES = (\[.*?\]);/.exec(read("sw.js").toString())?.[1] ?? "[]");
const names = [...new Set(["index.html", "sw.js", ...refs, ...listed])].sort();
const files = Object.fromEntries(names.map((n) => { const d = read(n); return [n, { sha256: createHash("sha256").update(d).digest("hex"), size: d.length }]; }));
const meta = (name: string) => new RegExp(`name="${name}" content="([^"]+)"`).exec(html)?.[1];
const version = meta("utopia-version"), build = meta("utopia-build");
if (!version || !build) throw new Error("index.html has no utopia-version or utopia-build: run scripts/pwa.mjs first");
// An app never takes anything older than what it has: a time far ahead (a wrong clock, a mistyped override) would shut out every later list.
const at = Number(process.env.UTOPIA_SITE_AT ?? Date.now()), commit = Number(execFileSync("git", ["log", "-1", "--format=%ct"], { encoding: "utf8" })) * 1000;
if (!(at >= commit && at <= commit + 90 * 864e5)) throw new Error(`the signing time ${at} is not within 90 days after the commit: check the clock and UTOPIA_SITE_AT`);
// The spare's signature retires the key in use: it has to name the one that follows (an app refuses it otherwise).
const spare: string | undefined = process.env.UTOPIA_SITE_SPARE ?? JSON.parse(readFileSync("brand.json", "utf8")).siteKeys?.[1];
const next = process.env.UTOPIA_SITE_NEXT || undefined;
if (spare === keyOf(secret) && (!next || next === spare)) throw new Error("signing with the spare needs UTOPIA_SITE_NEXT=<the public key in use from now on>");
const list = { v: 1, at, version, build, shell: Number(process.env.UTOPIA_SITE_SHELL ?? SHELL), files, next };
writeFileSync(join(a, "site.json"), JSON.stringify(sign({ body: Buffer.from(JSON.stringify(list)).toString("base64") }, secret)));
console.log(`site.json: ${names.length} files, build ${build}, signed by ${keyOf(secret)}`);
