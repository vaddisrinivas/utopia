import { library } from "@utopia/util/libraryPort";
import { quarantined, write } from "@utopia/device/device";
import { fileApps, parseBackup, type Backup } from "@utopia/device/backup";
import { SLOT_KEY } from "@utopia/device/backups";
import { getHlcFunctions } from "tinybase";
import { clashKeys, isSealed, isShut } from "@utopia/sync/applock";
import { openRows } from "@utopia/sync/clashseal";
import { load, snapshot } from "@utopia/runtime/session/crdt";
import { parsePackage } from "@utopia/runtime/package";
import { locale, UserError, w } from "@utopia/util/say";
import { parseJson, tryParse } from "@utopia/util/json";
import type { Snapshot } from "@utopia/sync/folder";
import { ls } from "@utopia/util/store";
import type { JsonObject } from "@utopia/a2ui";

/** Everything this device set aside: unreadable values, apps a restore left out, what a failed workflow replaced, the automatic backup kept here, the copy from before a change of device keys. `back`: it can be brought back, not only opened. */
export type Aside = { key: string; title: string; back: boolean };
type Undone = { at: number; flow: string; app: string; data: unknown };
type Kept = { pkg?: { name?: string }; data?: JsonObject; lock?: unknown };
const BAD = "utopia:bad:", UNDO = "utopia:flowUndo", KEYS = "utopia:crdt:beforeKeys", OVER = "utopia:startOverCopy"; // the last one is startOver.ts' copy, gone when starting over is finished
/** The only stored values that may be put back: an app's data, and lists that arrange apps already here. Never a lock, grant, signer, member, key or sync record. */
const LISTS = ["utopia:pinned", "utopia:folders", "utopia:apps"];
/** Copies of everything: returned to be restored the way any backup is. */
const WHOLE = ["slot", "beforeKeys", "beforeOver"];
const undone = (): Undone[] => { const v = tryParse<unknown>(ls().getItem(UNDO), []); return Array.isArray(v) ? v : []; };
const undoKey = (u: Undone) => `undo:${u.at}:${u.app}`;
const real = (key: string) => key.replace(/#.*$/, ""); // a later copy of the same place carries "#when"
const appOf = (key: string) => /^(?:backup:|utopia:(?:data|history|pkg):)([^#:]+)/.exec(key)?.[1];
const dataOf = (key: string) => /^utopia:data:([^#]+)/.exec(key)?.[1];
const name = (id: string) => library.get(id)?.name ?? id;
const when = (at: number, title: string) => (at > 1e11 ? w("{title}, {when}", { title, when: new Date(at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" }) }) : title);
const stored = (key: string) => (key === "beforeKeys" ? beforeKeys() : ls().getItem(key === "slot" ? SLOT_KEY : key === "beforeOver" ? OVER : BAD + key) ?? "");
/** The library as the sync store held it before device keys changed (devicesync.ts keeps that copy), written as a backup: it is restored the way any backup is. */
const beforeKeys = () => {
  const { order = [], apps = {}, data = {}, folders = [], locks } = snapshot(load(openRows(readable<unknown>(ls().getItem(KEYS) ?? ""), clashKeys()).content)) as Partial<Snapshot>;
  return JSON.stringify({ utopia: "backup", v: 1, at: keysAt(ls().getItem(KEYS)), order, apps: fileApps(apps), data, grants: {}, pinned: library.pinned(), folders, ...(locks && { locks }) });
};
const [, , , decodeHlc] = getHlcFunctions();
type Stamps = [[{ j?: [Record<string, [Record<string, [unknown, string]>]>] }]] | null;
let keysSeen: [string | null, number] = [null, 0];
/** When that copy last changed (its newest stamp); 0 when it can't be told. The list asks on every draw: worked out once per copy. */
const keysAt = (t: string | null) => {
  if (t !== keysSeen[0]) {
    let top = "";
    for (const [cells] of Object.values(tryParse<Stamps>(t, null)?.[0]?.[0]?.j?.[0] ?? {})) for (const [, hlc] of Object.values(cells)) if (hlc > top) top = hlc; // stamps sort by time
    keysSeen = [t, top ? decodeHlc(top)[0] : 0];
  }
  return keysSeen[1];
};

function title(key: string): string {
  const id = appOf(key);
  if (key.startsWith("backup:")) return w("{name}, left out of a restore", { name: parseJson<Kept>(stored(key)).pkg?.name ?? id! });
  if (id) return key.startsWith("utopia:history:") ? w("{app}: unreadable history", { app: name(id) }) : w("{app}: unreadable data", { app: name(id) });
  const what = real(key), shared = /^share:(.+)/.exec(what)?.[1];
  if (shared) return w("{app}: a shared copy that couldn't be opened", { app: name(shared) });
  return what === "utopia:pinned" ? w("Pinned apps that couldn't be read") : what === "utopia:folders" ? w("Home folders that couldn't be read") : what === "utopia:apps" ? w("The app list that couldn't be read") : w("Saved settings that couldn't be read ({what})", { what: what.replace(/^utopia:/, "") });
}

export const asideList = (): Aside[] => [
  ...Object.keys(quarantined()).map((key) => ({ key, title: when(Number(/#(\d+)$/.exec(key)?.[1]), title(key)), back: key.startsWith("backup:") || LISTS.includes(real(key)) || !!library.get(dataOf(key) ?? "") })),
  ...(ls().getItem(SLOT_KEY) ? [{ key: "slot", title: when(Number(/"at":\s*(\d+)/.exec(ls().getItem(SLOT_KEY)!)?.[1]), w("Automatic backup kept on this device")), back: true }] : []),
  ...(ls().getItem(OVER) ? [{ key: "beforeOver", title: when(Number(/"at":\s*(\d+)/.exec(ls().getItem(OVER)!)?.[1]), w("Everything as it was before the new sync code")), back: true }] : []),
  ...(ls().getItem(KEYS) ? [{ key: "beforeKeys", title: when(keysAt(ls().getItem(KEYS)), w("Everything as it was before your device keys changed")), back: true }] : []),
  ...undone().map((u) => ({ key: undoKey(u), title: when(u.at, w("{app} as {flow} left it", { app: name(u.app), flow: u.flow })), back: !!library.get(u.app) })),
];

/** A locked app's content leaves only once it is unlocked. A value that is not one app's (the sync base, the backup) may hold any of them. */
function unlocked(key: string) {
  const id = key.startsWith("undo:") ? key.split(":")[2] : appOf(key), shut = (id ? [id] : library.ids()).find((i) => isShut(i));
  if (shut) throw new UserError("Unlock {name} first", { name: name(shut) });
}
export function asideText(key: string): string {
  unlocked(key);
  const u = undone().find((x) => undoKey(x) === key);
  return u ? JSON.stringify(u.data) : stored(key);
}

const save = (id: string, data: JsonObject) => {
  if (isSealed(data)) throw new UserError("This one can only be opened");
  library.keep(id, "Before a restore");
  if (library.save(id, data) === false) throw new UserError("{name} couldn't be brought back", { name: name(id) });
};
const readable = <T,>(text: string): T => { try { return parseJson<T>(text); } catch { throw new UserError("It can't be read, so it can't be put back. You can still open it."); } }; // error-ok: parsing is the only thing that can fail here, and the sentence names it

/** Puts one back; nothing is granted. The automatic backup and the copy from before a key change are returned instead, to be restored the way any backup is. */
export function bringBack(key: string): Backup | undefined {
  if (!asideList().find((e) => e.key === key)?.back) throw new UserError("This one can only be opened");
  if (WHOLE.includes(key)) return parseBackup(stored(key));
  unlocked(key);
  const u = undone().find((x) => undoKey(x) === key), id = dataOf(key), place = real(key);
  if (u) {
    save(u.app, (u.data ?? {}) as JsonObject);
    write(UNDO, undone().filter((x) => undoKey(x) !== key));
  } else if (key.startsWith("backup:")) {
    const app = appOf(key)!, kept = readable<Kept>(stored(key));
    if (kept.lock || isSealed(kept.data)) throw new UserError("This one can only be opened");
    let pkg;
    try { pkg = parsePackage(kept.pkg, false, true); } catch (e) { throw new UserError("It still doesn't pass today's checks. It stays kept here. ({why})", { why: (e as Error).message.split("\n")[0]! }); }
    if (!library.get(app)) library.install(pkg, "", false, true);
    if (kept.data) save(app, kept.data);
    ls().removeItem(BAD + key);
  } else if (id) {
    save(id, readable<JsonObject>(stored(key)));
    ls().removeItem(BAD + key);
  } else {
    const got = readable<unknown>(stored(key)), now = ls().getItem(place);
    if (!Array.isArray(got)) throw new UserError("It can't be read, so it can't be put back. You can still open it.");
    const text = JSON.stringify(place === "utopia:apps" ? [...new Set([...library.ids(), ...got.filter((i) => typeof i === "string" && library.get(i))])] : got);
    if (now !== null && now !== text) { // today's value is set aside first, under the same place
      let at = Date.now();
      while (ls().getItem(`${BAD}${place}#${at}`) !== null) at++;
      ls().setItem(`${BAD}${place}#${at}`, now);
    }
    ls().setItem(place, text);
    ls().removeItem(BAD + key);
  }
  library.syncSoon();
}
