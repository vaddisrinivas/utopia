// Publishes the shell's code as a signed update (ADR 0174): plain files for a static host, at <url>/ios-1, <url>/android-1 and
// <url>/files. It only writes into its output folder; putting that online is the owner's own step.
//   npx tsx scripts/update.mts --key year.key (--out <updates folder> | --dry <folder>) [--cert year.pem] [--from <expo export>] [--installer-date <ISO>]
// --cert: beside the key. --from: an `expo export --no-bytecode` of both phones, else built here. --dry: no network, any folder.
import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, randomUUID, sign, verify, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** The Cloudflare rule names the same boundary (docs/roadmap/reports/FIX288/owner-cloudflare.md). */
const BOUNDARY = "utopia-update", KEEP = 3, LIMIT = 1e9, OURS = /^[A-Za-z0-9_-]{43}\.[a-z0-9]+$/;
const { values: a } = parseArgs({ options: { key: { type: "string" }, cert: { type: "string" }, out: { type: "string" }, dry: { type: "string" }, from: { type: "string" }, "installer-date": { type: "string" } } });
const stop = (why: string): never => { console.error(`update: ${why}`); process.exit(1); };
if (!a.key || !a.out === !a.dry) stop("needs --key year.key and one of --out <updates folder> or --dry <folder>");
const dry = !!a.dry, out = resolve((a.dry ?? a.out)!), work = a.from ? resolve(a.from) : mkdtempSync(join(tmpdir(), "utopia-update-"));
if (!a.from) process.on("exit", () => rmSync(work, { recursive: true, force: true }));
const root_ = fileURLToPath(new URL("..", import.meta.url));
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd: root_, encoding: "utf8", maxBuffer: 1 << 27, env: { ...process.env, CI: "1" } });
const updates = createRequire(import.meta.url)("../plugins/updates.js") as (c: object) => any;

// the address, root and shell numbers the app is built with (plugins/updates.js): read from the same place, never typed here
const set = updates({ name: "Utopia", slug: "utopia" }) as any;
const url: string = set.updates.url?.replace(/\/$/, "") ?? stop("updates are off: no brand.json `updates` (or UTOPIA_UPDATES)");

// built first: the key is opened only after a build's foreign code has run
if (!a.from) run("npx", "--no-install", "expo", "export", "--platform", "ios", "--platform", "android", "--no-bytecode", "--output-dir", work);
const saved = join(work, "expoClient.json"), printed = existsSync(saved) ? readFileSync(saved, "utf8") : run("npx", "--no-install", "expo", "config", "--type", "public", "--json");
const config = JSON.parse(printed.slice(printed.search(/^\{/m))); // the config step may print lines first

// what an installed app would accept: the yearly certificate is under the shell's root, in date, and the key is its own
const key = createPrivateKey(readFileSync(a.key!)), pem = readFileSync(a.cert ?? a.key!.replace(/\.key$/, ".pem")), cert = new X509Certificate(pem);
const root = new X509Certificate(readFileSync(resolve(root_, set.updates.codeSigningCertificate)));
const inDate = (c: X509Certificate) => Date.parse(c.validFrom) <= Date.now() && Date.now() <= Date.parse(c.validTo);
if (!cert.verify(root.publicKey)) stop("the certificate was not signed by the root the shell holds");
if (!cert.checkPrivateKey(key)) stop("the key does not belong to the certificate");
if (!inDate(cert)) stop(`the certificate is valid ${cert.validFrom} to ${cert.validTo} only`);
const left = Math.floor((Date.parse(cert.validTo) - Date.now()) / 864e5);
if (left < 90) console.log(`WARN the yearly certificate ends in ${left} days (${cert.validTo}): then no phone takes an update and a new install can't open. Renew it: docs/maintainer/without-a-release.md`);
// the date inside the update decides what is newer: a wrong clock here holds every later update back
if (!dry) {
  const served = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) }).then((r) => Date.parse(r.headers.get("date") ?? ""), () => NaN);
  if (Number.isNaN(served)) stop(`the server's date could not be read at ${url}`);
  if (Math.abs(served - Date.now()) > 5 * 60_000) stop("this Mac's clock and the server's date differ by more than 5 minutes");
}
// a phone takes no update older than the copy its installer carries
const installer = Date.parse(a["installer-date"] ?? run("git", "log", "-1", "--format=%cI").trim());
const tooOld = (at: string) => !(Date.parse(at) > installer);
if (tooOld(new Date().toISOString())) stop("the update's date would not be newer than the installer's: check the clock and --installer-date");

const exported = JSON.parse(readFileSync(join(work, "metadata.json"), "utf8")).fileMetadata;
const keptFile = join(out, "kept.json"), had = existsSync(keptFile), kept: Record<string, string[][]> = had ? JSON.parse(readFileSync(keptFile, "utf8")) : {};
const files = new Map<string, Buffer>(), manifests = new Map<string, Buffer>();
for (const platform of ["ios", "android"]) {
  const runtime: string = set[platform].runtimeVersion, names: string[] = [];
  // the hash is the name; a .js name is what a host compresses (the phone tells bytecode from text by its first bytes)
  // the CDN in front of the site rewrites every *.html it serves, so such a file is .bin there (the phone saves it as fileExtension says)
  // a phone saves a file as key + fileExtension and a page asks for its script by name, so the key is that name without its ending
  // it never downloads a key it holds, so the key has to change with what is in the file: Expo's names are the MD5 of it
  const held = new Map<string, string>();
  const put = (path: string, ext: string, contentType: string, code = false) => {
    const data = readFileSync(join(work, path)), hash = createHash("sha256").update(data).digest("base64url"), name = `${hash}.${ext === "html" ? "bin" : ext}`;
    files.set(name, data); names.push(name);
    const key = code ? `bundle-${hash}` : basename(path, `.${ext}`);
    if ((held.get(key) ?? name) !== name) stop(`${runtime}: two files would share one key: ${held.get(key)} and ${name}`);
    held.set(key, name);
    return { hash, key, contentType, fileExtension: code ? ".bundle" : `.${ext}`, url: `${url}/files/${name}` };
  };
  const launchAsset = put(exported[platform].bundle, "js", "application/javascript", true);
  const assets = exported[platform].assets.map((x: { path: string; ext: string }) => put(x.path, x.ext, "application/octet-stream"));
  // metadata stays empty: an unsigned filter could otherwise make room for an older update (ADR 0174)
  const body = Buffer.from(JSON.stringify({ id: randomUUID(), createdAt: new Date().toISOString(), runtimeVersion: runtime, launchAsset, assets, metadata: {}, extra: { expoClient: config } }));
  const part = (name: string, type: string, data: Buffer, headers = "") => Buffer.concat([Buffer.from(`--${BOUNDARY}\r\ncontent-disposition: form-data; name="${name}"\r\ncontent-type: ${type}\r\n${headers}\r\n`), data, Buffer.from("\r\n")]);
  manifests.set(runtime, Buffer.concat([
    part("manifest", "application/json; charset=utf-8", body, `expo-signature: sig="${sign("RSA-SHA256", body, key).toString("base64")}", keyid="main"\r\n`),
    part("certificate_chain", "application/x-pem-file", pem),
    Buffer.from(`--${BOUNDARY}--\r\n`),
  ]));
  kept[runtime] = [names, ...(kept[runtime] ?? [])].slice(0, KEEP);
}

/** Every page and script a page or script names is in the update, under the name the phone saves it as. */
const pages = (runtime: string, assets: { key: string; fileExtension: string; url: string }[]) => {
  const saved = new Set(assets.map((f) => f.key + f.fileExtension));
  for (const f of assets.filter((x) => /^\.(html|js)$/.test(x.fileExtension))) for (const [name] of readFileSync(join(out, "files", basename(f.url)), "utf8").matchAll(/\b[0-9a-f]{32}\.(?:html|js)\b(?!\.)/g)) if (!saved.has(name)) stop(`${runtime}: a page asks for ${name}, which no phone would have`);
};

// the written bytes, read back as a phone reads them
const check = (runtime: string) => {
  const parts = readFileSync(join(out, runtime), "utf8").split(`--${BOUNDARY}`).slice(1, -1).map((p) => { const at = p.indexOf("\r\n\r\n"); return { head: p.slice(0, at), body: p.slice(at + 4, -2) }; });
  const [manifest, chain] = parts, sig = /sig="([^"]+)"/.exec(manifest?.head ?? "")?.[1];
  if (!manifest || !chain || !sig) stop(`${runtime}: not a signed manifest with its certificate`);
  const leaf = new X509Certificate(chain!.body);
  if (!leaf.verify(root.publicKey) || !inDate(leaf) || !verify("RSA-SHA256", Buffer.from(manifest!.body), leaf.publicKey, Buffer.from(sig!, "base64"))) stop(`${runtime}: does not verify against the shell's root`);
  const m = JSON.parse(manifest!.body);
  if (Object.keys(m.metadata).length) stop(`${runtime}: metadata must stay empty`);
  if (m.runtimeVersion !== runtime || tooOld(m.createdAt)) stop(`${runtime}: wrong shell number or a date older than the installer's`);
  for (const f of [m.launchAsset, ...m.assets]) if (createHash("sha256").update(readFileSync(join(out, "files", basename(f.url)))).digest("base64url") !== f.hash) stop(`${runtime}: ${basename(f.url)} is not the file signed`);
  pages(runtime, m.assets);
};

const wanted = new Set(Object.values(kept).flat(2)), there = existsSync(join(out, "files")) ? readdirSync(join(out, "files")) : [];
// without the record of earlier runs nothing is removed
const old = had ? there.filter((f) => OURS.test(f) && !wanted.has(f)) : [], added = [...files.keys()].filter((f) => !there.includes(f));
mkdirSync(join(out, "files"), { recursive: true });
for (const f of added) writeFileSync(join(out, "files", f), files.get(f)!);
for (const [runtime, body] of manifests) writeFileSync(join(out, runtime), body); // after the files it names
for (const runtime of manifests.keys()) check(runtime);
writeFileSync(keptFile, JSON.stringify(kept));
for (const f of old) rmSync(join(out, "files", f)); // older than the running version and the two before
const size = (dir: string): number => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(join(dir, e.name)) : statSync(join(dir, e.name)).size), 0) : 0);
console.log(`${dry ? "dry run: " : ""}signed and checked ${[...manifests.keys()].join(", ")}; added ${added.length} files, removed ${old.length}; ${out}: ${(size(out) / 1e6).toFixed(1)} MB of the host's ${LIMIT / 1e9} GB (the whole site counts)`);
if (!dry) console.log(`after the folder is online: curl -sI ${url}/ios-1 (and /android-1). If Cloudflare still has the old one: purge those two addresses.`);
