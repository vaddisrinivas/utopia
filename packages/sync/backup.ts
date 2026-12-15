import type { JsonObject } from "../../src/a2ui";
import { isSealed } from "../device/applock";
import { counts, library } from "../device/device";
import { homeFolders, type HomeFolder, type Snapshot } from "./folder";
import { HOMES } from "../device/home";
import { parsePackage } from "../runtime/package";
import { v1to2 } from "../../packages/spec/src/v1to2";
import { admit, type Signed } from "./sign";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { differ, union } from "./crdt";
import { open, seal, space, space2, type Vault } from "./sync";
import { vaultIn } from "./vault";
import { pickText, sendFile } from "../../packages/native/files";

/**
 * Everything on this device in one file: every app and its data, the order, grants, pins, home folders and the home layout.
 * Never the sync code or History. Secrets and connector settings (AI key, logins, MCP servers) ride in `vault`, each sealed with
 * the sync code's key as in sync (vault.ts): only a device that has your code opens them, so the file never holds one in the clear.
 * A locked app's data stays sealed, with its key wrapped by the sync key (`locks`): restoring it needs that sync code.
 * Consent is per device: as with sync, importing allows only apps that need no permissions; the rest ask on first open.
 */
export type Backup = { utopia: "backup"; v: 1; at: number; order: string[]; apps: Snapshot["apps"]; data: Snapshot["data"]; grants: Snapshot["grants"]; pinned: string[]; folders: HomeFolder[]; home?: string; locks?: Snapshot["locks"]; vault?: Vault }; // older files have no folders, locks or vault

const ls = () => globalThis.localStorage;
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

export function makeBackup(): Backup {
  const { order, apps, data, grants, folders = [], locks, vault } = library.snapshot();
  return { utopia: "backup", v: 1, at: Date.now(), order, apps: Object.fromEntries(Object.entries(apps).map(([id, p]) => [id, v1to2(p as never) as never])), data, grants, pinned: library.pinned(), folders, home: ls().getItem("utopia:home") ?? undefined, ...(locks && { locks }), ...(vault && { vault }) };
}

export const backupName = (d = new Date()) => `utopia-backup-${d.toLocaleDateString("en-CA")}.json`;

/**
 * "Encrypt with my sync code": a key of its own from your sync code (not the relay's or the vault's), so any device of yours opens it.
 * New backups use the v2 key (Argon2id then labelled HKDF, sync.ts `space2`, marked `k: 2`); an older sealed file (no `k`) still opens under the v1 key.
 */
const backupKey = (v2 = true) => {
  const code = library.vaultCode();
  return v2 ? hkdf(sha256, space2(code).key, undefined, utf8ToBytes("utopia/backup/v2"), 32) : sha256(new Uint8Array([...space(code).key, 4]));
};
/** The file's text: the backup as is, or `sealed` (its `at` still readable, for the date). */
export const backupText = (sealed = false) => {
  const b = makeBackup();
  return JSON.stringify(sealed ? { utopia: "backup", v: 1, k: 2, at: b.at, sealed: seal(backupKey(), b) } : b, null, 1);
};

/** Reads a backup file; every app must be a valid package with an intact signature (a backup file is untrusted input). */
export function parseBackup(text: string): Backup {
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    throw new Error("That isn't a Utopia backup");
  }
  if (isObj(b) && b.utopia === "backup" && typeof b.sealed === "string") {
    try {
      b = open(backupKey(b.k === 2), b.sealed);
    } catch {
      throw new Error("This backup is encrypted with another sync code. Join your other devices with that code (Settings → Storage), then try again.");
    }
  }
  if (!isObj(b) || b.utopia !== "backup" || b.v !== 1 || !isObj(b.apps)) throw new Error("That isn't a Utopia backup");
  const apps: Backup["apps"] = {};
  for (const [id, p] of Object.entries(b.apps)) {
    const pkg = parsePackage(p);
    if (pkg.utopia.id !== id) throw new Error(`${pkg.name} is filed under the wrong id`);
    admit(pkg as Signed, "");
    apps[id] = pkg;
  }
  const only = (x: unknown, ok: (v: unknown) => boolean) => Object.fromEntries(Object.entries(isObj(x) ? x : {}).filter(([id, v]) => apps[id] && ok(v)));
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === "string") : []);
  return {
    utopia: "backup", v: 1, at: Number(b.at) || 0, apps,
    order: [...new Set([...strings(b.order), ...Object.keys(apps)])].filter((id) => apps[id]),
    data: only(b.data, isObj) as Backup["data"], grants: only(b.grants, (g) => g === true) as Backup["grants"],
    pinned: strings(b.pinned).filter((id) => apps[id]), folders: homeFolders(b.folders).map((f) => ({ ...f, apps: f.apps.filter((id) => apps[id]) })),
    home: typeof b.home === "string" && b.home in HOMES ? b.home : undefined,
    locks: only(b.locks, (l) => isObj(l) && Object.values(l).every((x) => typeof x === "string")) as Backup["locks"],
    ...(isObj(b.vault) && { vault: Object.fromEntries(Object.entries(b.vault).filter(([, e]) => isObj(e) && typeof e.at === "number" && typeof e.blob === "string")) as Vault }),
  };
}

/** What importing would bring in: how many apps (and how many are new here) and list items. */
export const preview = (b: Backup) => ({
  apps: Object.keys(b.apps).length,
  fresh: Object.keys(b.apps).filter((id) => !library.get(id)).length,
  items: Object.values(b.data).reduce((n, d) => n + counts(d).reduce((m, [, k]) => m + k, 0), 0),
});

/**
 * Merge: your apps and their clashing values win, the backup adds what you lack (merge3 with an empty base; folders you lack, each app staying in yours). Replace: the library becomes the backup.
 * Every app that is touched is kept in History first (Y5), so either can be rolled back.
 * Secrets newer than this device's come in when this device has the sync code they were sealed with. Returns how many stayed sealed
 * (another code: join with that code under Storage, then restore again).
 */
export function restoreBackup(b: Backup, how: "merge" | "replace"): number {
  const mine = library.snapshot(), ids = library.ids(), replace = how === "replace";
  if (replace) for (const id of ids) if (b.apps[id]) admit(b.apps[id] as Signed, library.signer(id)); // a backup can't move an app to another publisher; checked before anything changes
  ids.filter((id) => replace || b.apps[id]).forEach((id) => library.keep(id, "Before an import"));
  const stash = ids.filter((id) => replace && !b.apps[id]).map((id) => [id, library.history(id)] as const); // remove() would take the history of an app the backup lacks
  const apps = replace ? b.apps : { ...b.apps, ...mine.apps }, order = replace ? b.order : [...new Set([...mine.order, ...b.order])];
  const folders = replace ? b.folders : [...(mine.folders ?? []), ...b.folders.filter((f) => !mine.folders?.some((x) => x.id === f.id))]; // apply keeps an app in the first folder that has it
  if (replace) for (const id of ids) { // apply only adds: clear what the backup doesn't have
    if (!b.data[id]) ls().removeItem(`utopia:data:${id}`);
    if (!b.grants[id]) library.revoke(id);
  }
  for (const id of order) { // pin each new app's publisher, as an install would
    if (mine.apps[id] && !replace) continue;
    const signer = admit(apps[id] as Signed, "");
    if (signer) ls().setItem(`utopia:signer:${id}`, signer);
  }
  const data = (replace ? b.data : union(mine.data, b.data)) as Record<string, JsonObject>;
  if (!replace) for (const id of Object.keys(data)) if (isSealed(mine.data[id]) || isSealed(b.data[id])) data[id] = mine.data[id] ?? b.data[id]; // sealed: whole, yours first, never a mix
  const set = replace ? [] : differ({ data: mine.data }, { data: b.data }); // your values stay where both have one; the backup's are kept beside them
  library.apply({ order, apps, data, grants: replace ? b.grants : { ...b.grants, ...mine.grants }, folders, locks: replace ? b.locks : { ...b.locks, ...mine.locks } });
  for (const [id, h] of stash) if (h.length) ls().setItem(`utopia:history:${id}`, JSON.stringify(h));
  const pins = library.pinned(), pinned = (replace ? b.pinned : [...pins, ...b.pinned.filter((id) => !pins.includes(id))]).filter((id) => apps[id]);
  ls().setItem("utopia:pinned", JSON.stringify(pinned));
  if (b.home && (replace || !ls().getItem("utopia:home"))) ls().setItem("utopia:home", b.home);
  else if (replace) ls().removeItem("utopia:home");
  library.keepBoth(set);
  const sealed = b.vault ? vaultIn(b.vault, space(library.vaultCode()).key) : 0;
  library.syncSoon();
  return sealed;
}

/** One app from a backup, as it was at that time: its data (and its file when it is gone from here). What it replaces goes to History first, so it can be undone. */
export function restoreApp(b: Backup, id: string) {
  const pkg = b.apps[id], data = b.data[id];
  if (!pkg) throw new Error("That app isn't in this backup");
  if (isSealed(data)) throw new Error("That app is locked: restore the whole backup to bring its data back");
  library.keep(id, "Before a restore");
  if (!library.get(id)) library.install(pkg, "");
  library.save(id, data ?? {});
  if (!data) ls().removeItem(`utopia:data:${id}`); // it had no data then: like Reset data
  library.syncSoon();
}

/** The file goes out the way a shared app does: a download on the web, the Share sheet on a phone. */
export const exportBackup = (sealed = false) => sendFile(backupName(), backupText(sealed), "application/json", "Utopia backup");

/** A file picker (the system's on a phone). null when nothing was picked. */
export async function pickBackup(): Promise<Backup | null> {
  const text = await pickText(["application/json"]);
  return text == null ? null : parseBackup(text);
}
