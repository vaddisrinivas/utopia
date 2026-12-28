// Publish every app to a folder: the apps repo (tsx scripts/publish.mts ../utopia-apps [--push]) or the web build's catalog (public/catalog).
// `--kind games` does the same for games/ (the `games` branch, ADR 0024): signed games/<id>.utopia.json and its own index.json, so give it its own folder; no packs.
// Key: .utopia-key, or the file in UTOPIA_KEY.
// Writes signed apps/<id>.utopia.json (spec 2), a light index.json for Discover (full apps download on Get), packs.json (packs/, checked) and a README,
// then commits. --push pushes only when the GitHub remote is private.
// Each index entry's utopia also has `score` (scripts/score.mts) and `updated` (Unix seconds: the file's last commit, else its mtime).
// The index is signed too, with `at` (publish time), and every file carries the key notes in .utopia-keys.json (docs/roadmap/design/publisher-keys.md).
// Recovery key (offline; its path in env UTOPIA_RECOVERY_KEY, unset by default: everything works without it, there's just no moving keys):
//   --recovery-init makes it there and notes "it may move my key"; --rotate moves to a new key; --revoke does too and says the old one was stolen.
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { check, type UtopiaPackage } from "@utopia/runtime/package";
import { writePacks } from "./packs.mts";
import { compile, fullFiles, KINDS, presetFiles, type Kind } from "./lib/catalog";
import { readGames } from "./lib/games";
import { gameId } from "@utopia/spec/gameEntry";
import { withPresets } from "@utopia/runtime/presets";
const REPO = (JSON.parse(readFileSync("brand.json", "utf8")) as { repo: string }).repo; // who this build is (docs/guide/fork.md)
import { score } from "./score.mts";
import { derive } from "@utopia/runtime/targets";
import { append as appendLog } from "@utopia/sync/transparency";
import type { Signoffs } from "@utopia/runtime/review";
import { needsProblem } from "@utopia/spec/src/needs";
import { fingerprint, keygen, keyOf, moveNote, recoveryNote, rev as revOf, sign, type KeyNote } from "@utopia/spec/sign";

const kindAt = process.argv.indexOf("--kind"), kind = (kindAt > 0 ? process.argv[kindAt + 1] : "apps") as Kind;
if (!KINDS.includes(kind)) throw new Error(`--kind is one of ${KINDS.join(", ")}`);
const [dir = `../utopia-${kind}`] = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--kind");
const push = process.argv.includes("--push"), flag = (f: string) => process.argv.includes(f);
const at = Math.floor(Date.now() / 1000), recovery = process.env.UTOPIA_RECOVERY_KEY ?? "";
const keyFile = process.env.UTOPIA_KEY ?? ".utopia-key";
if (!existsSync(keyFile)) writeFileSync(keyFile, keygen().secret, { mode: 0o600 });
const notes: KeyNote[] = existsSync(".utopia-keys.json") ? JSON.parse(readFileSync(".utopia-keys.json", "utf8")) : [];
const addNote = (n: KeyNote) => (notes.push(n), writeFileSync(".utopia-keys.json", JSON.stringify(notes, null, 1)));
if ((flag("--recovery-init") || flag("--rotate") || flag("--revoke")) && !recovery) throw new Error("Set UTOPIA_RECOVERY_KEY to the recovery key's path (kept off this laptop)");
if (flag("--recovery-init")) {
  if (existsSync(recovery)) throw new Error("A recovery key is already there; not replacing it");
  writeFileSync(recovery, keygen().secret, { mode: 0o600 });
  addNote(recoveryNote(readFileSync(keyFile, "utf8").trim(), keyOf(readFileSync(recovery, "utf8").trim())));
  console.log(`recovery key ${fingerprint(keyOf(readFileSync(recovery, "utf8").trim()))} made; keep it off this laptop`);
}
if (flag("--rotate") || flag("--revoke")) { // the old key is kept beside it, renamed, never deleted
  const old = keyOf(readFileSync(keyFile, "utf8").trim()), next = keygen(), note = moveNote(readFileSync(recovery, "utf8").trim(), old, next.key, flag("--revoke"), at); // first: without the recovery key nothing is swapped
  renameSync(keyFile, `${keyFile}.old-${at}`);
  writeFileSync(keyFile, next.secret, { mode: 0o600 });
  addNote(note);
  console.log(`moved ${fingerprint(old)} → ${fingerprint(next.key)}${flag("--revoke") ? " (old key revoked)" : ""}`);
}
const secret = readFileSync(keyFile, "utf8").trim();
const sh = (cmd: string) => execSync(cmd, { cwd: dir, encoding: "utf8" }).trim();
// When each app file last changed, for Discover's "New and updated": one git log for all files (newest first, so a file's first line is its
// last commit, as `git log -1 -- <file>` would say); outside a repo, or for a file not committed yet, its mtime.
const changed = new Map<string, number>();
try {
  let at = 0;
  for (const l of execSync(`git log --format=@%ct --name-only --relative -- ${kind}`, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).split("\n"))
    if (l.startsWith("@")) at = +l.slice(1); else if (l && !changed.has(l)) changed.set(l, at);
} catch { /* not a git checkout */ }
const fileAt = (f: string) => changed.get(`${kind}/${f}`) ?? Math.floor(statSync(`${kind}/${f}`).mtimeMs / 1000);
/** A preset is new when its base app is, too: its file is made from both. */
const updated = (f: string) => Math.max(fileAt(f), f.startsWith("presets/") ? fileAt(`${JSON.parse(readFileSync(`${kind}/${f}`, "utf8")).extends}.utopia.json`) : 0);
/** Every app with the file it lives in: apps/<id>.utopia.json, or apps/presets/<id>.preset.json (expanded here, so the published file is the full app as ever). */
const catalogFiles = () => {
  const full = fullFiles(kind), presets = presetFiles(`${kind}/presets`), all = withPresets(full.map((f) => f.pkg), presets.map((p) => p.preset));
  const hold: { id: string }[] = existsSync(`${kind}/hold.json`) ? JSON.parse(readFileSync(`${kind}/hold.json`, "utf8")) : []; // held: not signed, not listed, not fetchable ("id*" = prefix)
  const held = all.filter((p) => hold.some((h) => (h.id.endsWith("*") ? p.utopia.id.startsWith(h.id.slice(0, -1)) : p.utopia.id === h.id)));
  if (held.length) console.log(`held: ${held.map((p) => p.utopia.id).join(", ")}`);
  return all.filter((p) => !held.includes(p)).map((pkg) => ({ pkg, f: presets.some((p) => p.id === pkg.utopia.id) ? `presets/${pkg.utopia.id}.preset.json` : `${pkg.utopia.id}.utopia.json` })).sort((a, b) => (a.f < b.f ? -1 : 1));
};

/** What the blocks an app uses imply about where it works, when that is not "everywhere": the listing carries it, so Discover can badge it without the whole file. */
const narrow = (pkg: Parameters<typeof derive>[0]) => { const t = derive(pkg); return t.devices.length < 4 || t.bestOn.length ? { targets: t } : {}; };

rmSync(`${dir}/${kind}`, { recursive: true, force: true });
mkdirSync(`${dir}/${kind}`, { recursive: true });
const index: object[] = [];
let key = "";
for (const { pkg, f } of catalogFiles()) {
  if (check(pkg).length) { console.warn(`${f}: not published: ${check(pkg)[0]}`); continue; }
  if (needsProblem(pkg).length) throw new Error(`${f}: ${needsProblem(pkg)[0]}`); // an older Utopia would answer with a wall of names
  pkg.utopia.rev = revOf(pkg);
  const signed = sign(pkg, secret, notes, Math.max(updated(f), at) * 1000); // when it was signed (ADR 0194); the commit's time where this clock is behind
  key = signed.signature!.key;
  writeFileSync(`${dir}/${kind}/${pkg.utopia.id}.utopia.json`, JSON.stringify(signed));
  const { id, icon, color, category, rev, permissions } = compile(pkg).utopia; // the catalog publishes spec 2 files; the listing is the app card
  index.push({ name: pkg.name, description: pkg.description, utopia: { v: 1, id, icon, color, category, rev, permissions, ...(pkg.utopia.targets ? { targets: pkg.utopia.targets } : narrow(pkg)), score: score(compile(pkg)).score, updated: updated(f) }, url: `${kind}/${id}.utopia.json` });
}
// Retired apps (apps/retired, RT): signed and published beside the others, never listed, so a copy someone installed can still be fetched by id.
if (kind === "apps" && existsSync("apps/retired")) {
  const full = fullFiles("apps"), gone = fullFiles("apps/retired"), presets = presetFiles("apps/retired/presets");
  for (const pkg of withPresets([...full, ...gone].map((f) => f.pkg), presets.map((p) => p.preset)).filter((p) => gone.some((g) => g.id === p.utopia.id) || presets.some((s) => s.id === p.utopia.id))) {
    if (check(pkg).length) { console.warn(`retired ${pkg.utopia.id}: not published: ${check(pkg)[0]}`); continue; }
    pkg.utopia.rev = revOf(pkg);
    writeFileSync(`${dir}/${kind}/${pkg.utopia.id}.utopia.json`, JSON.stringify(sign(pkg, secret, notes, at * 1000)));
  }
}
// Web games (ADR 0026): games/<id>/entry.json and its mirrored files, hashes verified (readGames throws on a mismatch). The entry is signed with the same key; its files are
// copied unchanged to games/<id>/files/ beside it, so a game runs offline and cannot change underneath anyone. The listing points at the entry.
if (kind === "games") {
  for (const { id: folder, dir: from, entry } of readGames("games")) {
    const signed = sign(entry, secret, notes), to = `${dir}/games/${folder}`;
    key = signed.signature.key;
    for (const f of entry.files) { mkdirSync(dirname(`${to}/files/${f.path}`), { recursive: true }); copyFileSync(`${from}/files/${f.path}`, `${to}/files/${f.path}`); }
    writeFileSync(`${to}/entry.json`, JSON.stringify(signed));
    index.push({ name: entry.name, description: entry.description, utopia: { v: 1, id: gameId(entry), icon: typeof (entry as { icon?: unknown }).icon === "string" ? String((entry as { icon?: unknown }).icon) : "\u{1F3AE}", ...(typeof (entry as { color?: unknown }).color === "string" ? { color: String((entry as { color?: unknown }).color) } : {}), category: "Games", rev: entry.commit.slice(0, 12), permissions: [], ...(entry.targets && { targets: entry.targets }), game: { category: entry.category, licence: entry.licence }, score: 50, updated: updated(`${folder}/entry.json`) }, url: `games/${folder}/entry.json` });
  }
}
// maintainer sign-offs (catalog/reviews.json) for the revisions being published go into the signed index; the index's hash joins the append-only transparency log
const signoffs: Signoffs = existsSync("catalog/reviews.json") ? JSON.parse(readFileSync("catalog/reviews.json", "utf8")) : {};
const reviews = Object.fromEntries(index.flatMap((a) => { const u = (a as { utopia: { id: string; rev: string } }).utopia; return signoffs[u.id]?.rev === u.rev ? [[u.id, signoffs[u.id]]] : []; }));
const signedIndex = sign({ name: `Utopia ${kind}`, publisher: fingerprint(key), count: index.length, at, apps: index, reviews }, secret, notes);
writeFileSync(`${dir}/index.json`, JSON.stringify(signedIndex));
if (kind === "apps" && existsSync("apps/demos")) { rmSync(`${dir}/demos`, { recursive: true, force: true }); mkdirSync(`${dir}/demos`, { recursive: true }); for (const f of readdirSync("apps/demos").filter((n) => n.endsWith(".demo.json"))) copyFileSync(`apps/demos/${f}`, `${dir}/demos/${f}`); } // demo tracks (ADR 0077 §5): the web build fetches the one it plays; they change nothing but a throwaway copy
writeFileSync(`${dir}/transparency.log`, appendLog(existsSync(`${dir}/transparency.log`) ? readFileSync(`${dir}/transparency.log`, "utf8") : "", signedIndex, at));
if (notes.length) writeFileSync(`${dir}/keys.json`, JSON.stringify(notes, null, 1)); // public: anyone can check the moves
const packs = kind === "apps" ? writePacks("packs", dir, new Set(index.map((a) => (a as { utopia: { id: string } }).utopia.id))) : { packs: [], notes: [] }; // packs name apps; games ship none
packs.notes.forEach((n) => console.warn(`packs/${n}`));
const rows = (index as { name: string; description: string; utopia: { id: string; icon?: string } }[]).map((a) => `| ${a.utopia.icon ?? ""} | **${a.name}** | ${a.description.replace(/\|/g, "/")} |`);
writeFileSync(`${dir}/README.md`, `# Utopia ${kind}

**${index.length} ${kind}.** Each is one signed JSON file that runs in Utopia on phones, tablets and the web. They're described, not coded, and carry no code.

**Get them:** in Utopia open Settings, go to App sources and add \`https://raw.githubusercontent.com/${REPO}/${kind}/index.json\` (or this folder's own \`index.json\` URL). Every one shows up in Discover, and updates arrive on their own.
**Make one:** describe it in Utopia ("✨ Make it"), or write a spec and forge it.
**Trust:** every file is signed by publisher \`${fingerprint(key)}\`. Devices pin that key per app and refuse tampered or re-signed copies.

| | ${kind === "games" ? "Game" : "App"} | What it does |
|---|---|---|
${rows.join("\n")}
`);

if (existsSync(`${dir}/.git`)) { // the apps repo commits; a build folder (public/catalog) doesn't
  sh("git add -A");
  if (sh("git status --porcelain")) sh(`git commit -q -m "Publish ${index.length} ${kind}"`);
}
console.log(`published ${index.length} ${kind}${kind === "apps" ? ` and ${packs.packs.length} packs` : ""} as ${fingerprint(key)} → ${dir}`);
if (push) {
  if (sh("gh repo view --json isPrivate -q .isPrivate") !== "true") throw new Error("Refusing to push: the remote isn't a private repo");
  sh(`git push -q -u origin ${kind === "apps" ? "main" : `HEAD:${kind}`}`); // the games folder is a checkout of the games branch
  console.log("pushed");
}
