// Publish every app to a folder: the apps repo (tsx scripts/publish.mts ../utopia-apps [--push]) or the web build's catalog (public/catalog).
// Writes signed apps/<id>.utopia.json, a light index.json for Discover (full apps download on Get), packs.json (packs/, checked) and a README,
// then commits. --push pushes only when the GitHub remote is private.
// Each index entry's utopia also has `score` (scripts/score.mts) and `updated` (Unix seconds: the file's last commit, else its mtime).
// The index is signed too, with `at` (publish time), and every file carries the key notes in .utopia-keys.json (docs/roadmap/design/publisher-keys.md).
// Recovery key (offline; its path in env UTOPIA_RECOVERY_KEY, unset by default: everything works without it, there's just no moving keys):
//   --recovery-init makes it there and notes "it may move my key"; --rotate moves to a new key; --revoke does too and says the old one was stolen.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { check, type UtopiaPackage } from "../src/utopia/package";
import { writePacks } from "./packs.mts";
const REPO = (JSON.parse(readFileSync("brand.json", "utf8")) as { repo: string }).repo; // who this build is (docs/guide/fork.md)
import { score } from "./score.mts";
import { fingerprint, keygen, keyOf, moveNote, recoveryNote, rev as revOf, sign, type KeyNote } from "../src/utopia/sign";

const [dir = "../utopia-apps"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const push = process.argv.includes("--push"), flag = (f: string) => process.argv.includes(f);
const at = Math.floor(Date.now() / 1000), recovery = process.env.UTOPIA_RECOVERY_KEY ?? "";
if (!existsSync(".utopia-key")) writeFileSync(".utopia-key", keygen().secret, { mode: 0o600 });
const notes: KeyNote[] = existsSync(".utopia-keys.json") ? JSON.parse(readFileSync(".utopia-keys.json", "utf8")) : [];
const addNote = (n: KeyNote) => (notes.push(n), writeFileSync(".utopia-keys.json", JSON.stringify(notes, null, 1)));
if ((flag("--recovery-init") || flag("--rotate") || flag("--revoke")) && !recovery) throw new Error("Set UTOPIA_RECOVERY_KEY to the recovery key's path (kept off this laptop)");
if (flag("--recovery-init")) {
  if (existsSync(recovery)) throw new Error("A recovery key is already there; not replacing it");
  writeFileSync(recovery, keygen().secret, { mode: 0o600 });
  addNote(recoveryNote(readFileSync(".utopia-key", "utf8").trim(), keyOf(readFileSync(recovery, "utf8").trim())));
  console.log(`recovery key ${fingerprint(keyOf(readFileSync(recovery, "utf8").trim()))} made; keep it off this laptop`);
}
if (flag("--rotate") || flag("--revoke")) { // the old key is kept beside it, renamed, never deleted
  const old = keyOf(readFileSync(".utopia-key", "utf8").trim()), next = keygen();
  renameSync(".utopia-key", `.utopia-key.old-${at}`);
  writeFileSync(".utopia-key", next.secret, { mode: 0o600 });
  addNote(moveNote(readFileSync(recovery, "utf8").trim(), old, next.key, flag("--revoke"), at));
  console.log(`moved ${fingerprint(old)} → ${fingerprint(next.key)}${flag("--revoke") ? " (old key revoked)" : ""}`);
}
const secret = readFileSync(".utopia-key", "utf8").trim();
const sh = (cmd: string) => execSync(cmd, { cwd: dir, encoding: "utf8" }).trim();
// When each app file last changed, for Discover's "New and updated": one git log for all files (newest first, so a file's first line is its
// last commit, as `git log -1 -- <file>` would say); outside a repo, or for a file not committed yet, its mtime.
const changed = new Map<string, number>();
try {
  let at = 0;
  for (const l of execSync("git log --format=@%ct --name-only --relative -- apps", { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).split("\n"))
    if (l.startsWith("@")) at = +l.slice(1); else if (l && !changed.has(l)) changed.set(l, at);
} catch { /* not a git checkout */ }
const updated = (f: string) => changed.get(`apps/${f}`) ?? Math.floor(statSync(`apps/${f}`).mtimeMs / 1000);

rmSync(`${dir}/apps`, { recursive: true, force: true });
mkdirSync(`${dir}/apps`, { recursive: true });
const index: object[] = [];
let key = "";
for (const f of readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort()) {
  const pkg = JSON.parse(readFileSync(`apps/${f}`, "utf8")) as UtopiaPackage;
  if (check(pkg).length) continue;
  pkg.utopia.rev = revOf(pkg);
  const signed = sign(pkg, secret, notes);
  key = signed.signature!.key;
  writeFileSync(`${dir}/apps/${pkg.utopia.id}.utopia.json`, JSON.stringify(signed));
  const { id, icon, color, category, rev, permissions } = pkg.utopia;
  index.push({ name: pkg.name, description: pkg.description, utopia: { v: 1, id, icon, color, category, rev, permissions, score: score(pkg).score, updated: updated(f) }, url: `apps/${id}.utopia.json` });
}
writeFileSync(`${dir}/index.json`, JSON.stringify(sign({ name: "Utopia apps", publisher: fingerprint(key), count: index.length, at, apps: index }, secret, notes)));
if (notes.length) writeFileSync(`${dir}/keys.json`, JSON.stringify(notes, null, 1)); // public: anyone can check the moves
const packs = writePacks("packs", dir, new Set(index.map((a) => (a as { utopia: { id: string } }).utopia.id)));
packs.notes.forEach((n) => console.warn(`packs/${n}`));
const rows = (index as { name: string; description: string; utopia: { id: string; icon?: string } }[]).map((a) => `| ${a.utopia.icon ?? ""} | **${a.name}** | ${a.description.replace(/\|/g, "/")} |`);
writeFileSync(`${dir}/README.md`, `# Utopia apps

**${index.length} apps.** Each is one signed JSON file that runs in Utopia on phones, tablets and the web. They're described, not coded, and carry no code.

**Get them:** in Utopia open Settings, go to App sources and add \`https://raw.githubusercontent.com/${REPO}/apps/index.json\` (or this folder's own \`index.json\` URL). Every app shows up in Discover, and updates arrive on their own.
**Make one:** describe it in Utopia ("✨ Make it"), or write a spec and forge it.
**Trust:** every file is signed by publisher \`${fingerprint(key)}\`. Devices pin that key per app and refuse tampered or re-signed copies.

| | App | What it does |
|---|---|---|
${rows.join("\n")}
`);

if (existsSync(`${dir}/.git`)) { // the apps repo commits; a build folder (public/catalog) doesn't
  sh("git add -A");
  if (sh("git status --porcelain")) sh(`git commit -q -m "Publish ${index.length} apps"`);
}
console.log(`published ${index.length} apps and ${packs.packs.length} packs as ${fingerprint(key)} → ${dir}`);
if (push) {
  if (sh("gh repo view --json isPrivate -q .isPrivate") !== "true") throw new Error("Refusing to push: the remote isn't a private repo");
  sh("git push -q -u origin main");
  console.log("pushed");
}
