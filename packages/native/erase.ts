import { appsOf, heldBy, managedIn, type HeldBy } from "@utopia/net/rules";
import { WIPED } from "@utopia/util/wiped";
import { dropRules, eraseDone, forgetApps, setHeld, stayOut, takenOut } from "@utopia/net/manage";
import { dropSecret, secretStays, type Secret } from "@utopia/net/secrets";
import { workspaces } from "@utopia/runtime/perms";
import { eraseKeys } from "@utopia/sync/devicesync";
import { forgetSpaces } from "@utopia/runtime/session/shared";
import { erasePages, takePagesDown } from "@utopia/sync/publish";
import { filesIn } from "@utopia/sync/folder";
import { log } from "@utopia/net/log";
import { forgetLock } from "@utopia/sync/applock";
import { osSearchAvailable, PHONE_FIND, replaceOSIndex } from "@utopia/sync/osSearch";
import { desktop, onDesktop } from "@utopia/sync/desktop";
import { requireOptionalNativeModule } from "expo";
import { library } from "@utopia/device/device";
import { dropLog } from "@utopia/device/deviceLog";
import { kept, named } from "@utopia/device/mediaStore";
import { tryParse } from "@utopia/util/json";
import { isIOS, isWeb } from "@utopia/util/platform";
import { emitRemoved } from "@utopia/util/removed";
import { ls, writeJson } from "@utopia/util/store";
import { isOn } from "@utopia/util/switches";
import { forget } from "./deviceRun";
import { driver } from "./deviceModule";

// Erasing (ADR 0172): a workspace leaves this device, or the whole of Utopia does. Files in a folder the person picked are theirs and stay; so does the rest of the phone.

const keys = () => Array.from({ length: ls().length }, (_, i) => ls().key(i) ?? "").filter((k) => k.startsWith("utopia"));
/** The keys that hold something of several apps: lists of their ids or of rows with `app`, or a record by app id. An app's own keys are `utopia:<name>:<app>`. */
const SHARED = ["apps", "pinned", "archived", "children", "assistantApps", "trash", "inbox", "uselog", "permaudit", "connApps", "connlog", "egress", "log", "crashes", "usage", "openedAt", "alias", "wat", "icons", "askday", "spend", "folders", "runAsked",
  "asked-schedules", "scheduled", "conflicts", "lastVisit", "parked", "tracks", "reminders", "jobs", "requests", "approvals", "typed", "games", "pinned-games", "locks", "lockHeld"];
type Row = { app?: string; id?: string; pkg?: unknown; apps?: unknown; args?: { app?: string; id?: string } };
const isList = (x: unknown): x is unknown[] => Array.isArray(x);
/** Whether a row is an app's own: by its `app`, a removed one by its package, a step that waits for a yes by the app it is for. Nothing is looked for inside what a row holds: a word there can be anybody's. */
function ofApp(key: string, x: unknown, out: Set<string>): boolean {
  if (typeof x === "string") return out.has(x.split("/")[0]);
  const r = (x ?? {}) as Row, is = (id?: string) => !!id && out.has(id);
  return is(r.app) || (r.pkg !== undefined && is(r.id)) || (key === "approvals" && (is(r.args?.app) || is(r.args?.id)));
}
const some = (l: unknown[], out: Set<string>) => (l.some((a) => out.has(a as string)) ? l.filter((a) => !out.has(a as string)) : l);
/** What the shared key `key` holds without these apps; the same object when none was in it, so it is not written again. */
function without(key: string, v: unknown, out: Set<string>): unknown {
  if (isList(v)) {
    if (key === "folders") return v.some((f) => isList((f as Row)?.apps) && some((f as Row).apps as unknown[], out) !== (f as Row).apps) ? v.map((f) => (isList((f as Row)?.apps) ? { ...(f as Row), apps: some((f as Row).apps as unknown[], out) } : f)) : v; // a folder is the person's own, whatever its id
    return v.some((x) => ofApp(key, x, out)) ? v.filter((x) => !ofApp(key, x, out)) : v;
  }
  if (!v || typeof v !== "object") return v;
  const had = Object.entries(v);
  if (key === "typed") return out.has((v as Row).app ?? "") ? undefined : v; // one row, not a record by app
  if (key === "connApps") return had.some(([, l]) => isList(l) && some(l, out) !== l) ? Object.fromEntries(had.map(([c, l]) => [c, isList(l) ? some(l, out) : l])) : v; // by connection
  return had.some(([k]) => out.has(k.split("#")[0])) ? Object.fromEntries(had.filter(([k]) => !out.has(k.split("#")[0]))) : v; // a lock's ring entries are `<app>#<key id>`
}
const put = (k: string, now: unknown) => (now === undefined ? ls().removeItem(k) : ls().setItem(k, JSON.stringify(now)));

/** The keys of these apps alone. */
const ownKeys = (out: Set<string>) => keys().filter((k) => { const [, name, id] = k.replace(/^utopia:bad:/, "utopia:").split(":"); return !["ws", "rules", "ruled", "erasing", "source", "tr"].includes(name) && out.has(id?.split(/[#/]/)[0]); });
async function forgetAll(apps: string[]) {
  for (const a of apps) {
    await forget(a).catch(() => undefined); // map areas, packs, routes: it reads the app's keys to find their files
    library.putAside(a);
    emitRemoved(a);
    forgetLock(a);
  }
}
/** The files only what goes from the shared keys names: a removed app's in Recently removed, a kept version's. */
const sharedFiles = (out: Set<string>) => SHARED.flatMap((k) => {
  const v = tryParse<unknown>(ls().getItem(`utopia:${k}`), null), now = without(k, v, out), stay = filesIn(now);
  return now === v ? [] : [...filesIn(v)].filter((n) => !stay.has(n));
});
function dropShared(out: Set<string>, keys: string[] = SHARED) {
  for (const k of keys) {
    const v = tryParse<unknown>(ls().getItem(`utopia:${k}`), null), now = without(k, v, out);
    if (now !== v) put(`utopia:${k}`, now);
  }
  for (const k of ["utopia:solo", "utopia:lock"]) { // the one app shown: gone with it
    const raw = ls().getItem(k), v = tryParse<unknown>(raw, raw);
    if (out.has(typeof v === "string" ? v : String((v as { app?: string } | null)?.app))) ls().removeItem(k);
  }
}

// The Keychain / Keystore outlives Utopia's own storage (on an iPhone also the app), so each entry is deleted, not blanked (its name would tell), and then read back.
const NAMES = "utopia:lockNames"; // the lock keys still to delete: entry names only, written down before anything goes, dropped once all read back blank
const noted = () => tryParse<Secret[] | null>(ls().getItem(NAMES), null) ?? [];
const note = (names: Secret[]) => writeJson(NAMES, [...new Set([...noted(), ...names])]);
/** The entries that can hold a lock key: each lock, its ring's earlier keys and the ones parked with removed apps. Without `out`: every app's. */
function lockNames(locks: string[], trash: { at: number; id?: string }[], out?: Set<string>): Secret[] {
  const mine = (id = "") => !out || out.has(id);
  return [...locks.map((r) => r.split("#")).filter(([id]) => mine(id)).flatMap(([id, k]): Secret[] => [`lock.${id}`, `lock.${id}.writer`, ...(k ? [`lock.${id}.${k}` as const] : [])]), ...trash.filter((t) => mine(t.id)).map((t): Secret => `lock.trash.${t.at}`)];
}
/** Those of `names` that still hold something, or can't be read. */
const stays = async (names: Secret[]) => { const is = await Promise.all(names.map(secretStays)); return names.filter((_, i) => is[i]); };
const drop = (names: Secret[]) => Promise.allSettled(names.map(dropSecret)); // what a refusal leaves is found by reading
async function eraseLockKeys(out?: Set<string>) {
  const locks = () => Object.keys(tryParse<object | null>(ls().getItem("utopia:locks"), null) ?? {});
  const names = () => lockNames(locks(), tryParse<{ at: number; id?: string }[] | null>(ls().getItem("utopia:trash"), null) ?? [], out);
  note(names());
  locks().map((r) => r.split("#")[0]).filter((id) => !out || out.has(id)).forEach(forgetLock);
  note(names()); // forgetting a lock keeps a copy of its key under the key's id
  await drop(noted());
}
/** The lock keys still there; none, and the note of them goes. */
async function lockKeysLeft() { const left = await stays(noted()); if (!left.length) ls().removeItem(NAMES); return left; }
const ERASING = (ws: string) => `utopia:erasing:${ws}`;
/** What is being erased, written down before anything goes: after a stop halfway the rest, and the files nothing names any more, are still known. `all`: the workspace itself goes too. */
type Going = { apps: string[]; files: string[]; all?: true };
const going = (ws: string) => { const g = tryParse<Going | null>(ls().getItem(ERASING(ws)), null); return g && isList(g.apps) && isList(g.files) ? g : null; };
async function erase(ws: string, more: string[], all?: true): Promise<string[]> {
  const had = going(ws), apps = [...new Set([...(had?.apps ?? []), ...more])], out = new Set(apps), whole = had?.all ?? all;
  const files = new Set([...(had?.files ?? []), ...filesIn(ownKeys(out).map((k) => ls().getItem(k))), ...sharedFiles(out), ...filesIn(library.allConflicts().filter((c) => out.has(c.app)))]); // before any row goes: a removed app's and an open question's files are named nowhere else
  writeJson(ERASING(ws), { apps, files: [...files], ...(whole && { all: whole }) } satisfies Going); // no room for it: erased all the same, that makes room
  const me = whole ? library.shareOf(`ws-${ws}`)?.me : undefined, noteOut = () => stayOut(ws, apps, me);
  noteOut(); // before anything goes, so that wherever this stops nothing comes back. A full storage may refuse it here: the deleting makes room, and it is asked again below
  erasePages(ws, out);
  await eraseLockKeys(out);
  await forgetAll(apps);
  ownKeys(out).forEach((k) => ls().removeItem(k));
  dropShared(out);
  if (whole) dropShared(new Set([`ws-${ws}`]), ["wat"]); // when its list of apps was edited, by app id: the list itself goes once the owner has the answer
  const used = named(true);
  await Promise.allSettled([...files].filter((n) => !used.has(n)).map((n) => kept.drop(n)));
  const left = [...ownKeys(out), ...(await lockKeysLeft())];
  if (left.length) return left;
  if (!noteOut()) return ["utopia:stayOut"]; // no room for the note even now: without it the apps would come back, so it isn't finished and goes on at the next start or order
  if (whole) { workspaces.drop(ws); dropRules(ws); dropLog(ws); } else forgetApps(ws, apps);
  ls().removeItem(ERASING(ws));
  return left;
}
const elsewhere = (ws: string) => new Set(Object.keys(workspaces.all()).filter((w) => w !== ws).flatMap(appsOf));

/**
 * Takes a workspace off this device: its apps with their data, history, files, locks and settings, its record and its rules. An app that also belongs to another
 * workspace here stays. Nothing goes to Recently removed. Everything else is left byte for byte. Returns the names of what could not be removed (none: it is gone).
 */
export const eraseWorkspace = (ws: string): Promise<string[]> => { const other = elsewhere(ws); return erase(ws, appsOf(ws).filter((a) => !other.has(a)), true); };
/** At the start: goes on with a workspace that was half erased, and erases what was taken out of a managed one. */
export async function goOnErasing() {
  void takePagesDown(); // those a relay didn't confirm yet
  const half = keys().filter((k) => k.startsWith(ERASING(""))).map((k) => k.slice(ERASING("").length));
  for (const ws of half) await erase(ws, []);
  if (isOn("managed") && isOn("erase")) for (const ws of managedIn()) { const other = elsewhere(ws), out = takenOut(ws).filter((a) => !other.has(a)); if (out.length) await erase(ws, out); }
}

/** One place Utopia keeps something on this device. `left`: how much is still there. */
export type Place = { name: string; erase: () => unknown; left: () => number | Promise<number> };
const named_ = async () => (globalThis.caches ? (await caches.keys()).filter((n) => /^(shared-files$|utopia(\.|-tools))/.test(n)) : []); // not the page itself: the service worker keeps that
/** Phones: everything in Utopia's documents and caches folders, and the pictures drawn for widgets. */
const files = async () => {
  if (isWeb()) return [];
  const { Directory, Paths } = await import("expo-file-system"), { widgetsDirectory } = await import("expo-widgets");
  const pics = widgetsDirectory ? new Directory(widgetsDirectory).list().filter((f) => f.name.startsWith("pic-")) : [];
  return [...Paths.document.list().filter((f) => f.name !== "SQLite"), ...Paths.cache.list(), ...pics]; // SQLite: the open store, emptied by "data"
};
/** Which workspaces' groups this phone has asked (asked.ts): in a folder of their own that no listing above shows. They go, and how many are left. */
const asked = () => driver.device()?.wipe?.() ?? 0;
const ALL_SECRETS: Record<Exclude<Secret, `lock.${string}`>, 1> = { key: 1, sync: 1, dav: 1, drime: 1, conn: 1, share: 1, hook: 1, google: 1, googleRefresh: 1, clouds: 1, devices: 1, fileKeys: 1, watch: 1, asked: 1 }; // a new one that isn't here doesn't compile
const eraseSecrets = async () => { await eraseLockKeys(); eraseKeys(); forgetSpaces(); await drop(Object.keys(ALL_SECRETS) as Secret[]); };
/** A packet of unsent changes, sealed for the person's other devices, on one's own device only (DEVICES writes and sends it): meant to stay, so it is not a leftover. */
export const PACKET = "utopia:packet";
/** How many changes wait in it: said by itself ("12 changes sealed for you"). */
export const sealedChanges = (): number => Number(tryParse<{ changes?: unknown } | null>(ls().getItem(PACKET), null)?.changes) || 0;
const KEPT = new Set(["utopia:held", NAMES, PACKET, PHONE_FIND, WIPED]); // PHONE_FIND: clearSearch alone removes it, or cuts it to "still to do"
const data = () => keys().filter((k) => !KEPT.has(k));
const kvStore = async () => { if (!isWeb() || !globalThis.indexedDB) return null; const i = await import("idb-keyval"); return { i, db: i.createStore("utopia", "kv") }; }; // the web's copy of the big keys (kv.ts)
const kvKeys = async () => { const s = await kvStore(); return s ? (await s.i.keys(s.db)).filter((k) => !KEPT.has(String(k))) : []; };
/** 1 while the Mac app still has a folder it may open. */
const macFolder = () => onDesktop("folderList").then((l) => (l ? 1 : 0), (e) => (String(e).includes("folder:none") ? 0 : 1));
/** Removed rows stay readable in a database's free pages and log until it is rewritten: each of Utopia's (phones) is. What is still not rewritten. */
async function rewrite() {
  if (isWeb()) return 0;
  const { Directory, Paths } = await import("expo-file-system"), { openDatabaseSync } = await import("expo-sqlite"), dir = new Directory(Paths.document, "SQLite");
  let left = 0;
  for (const f of dir.exists ? dir.list() : []) {
    if (/-(wal|shm|journal)$/.test(f.name)) continue;
    const db = openDatabaseSync(f.name, { useNewConnection: true });
    try {
      db.execSync("PRAGMA secure_delete=ON; VACUUM");
      left += (db.getFirstSync<{ busy?: number }>("PRAGMA wal_checkpoint(TRUNCATE)")?.busy ?? 0) + (db.getFirstSync<{ freelist_count: number }>("PRAGMA freelist_count")?.freelist_count ?? 1);
    } finally { db.closeSync(); }
  }
  return left;
}
const notices = async () => import("expo-notifications");
const tasks = async () => import("expo-task-manager");
/** A native module of Utopia's erases what it keeps and says how much is left; asking again is safe. No such module: it keeps nothing. */
function native(name: string, module: string, here: () => boolean = () => true): Place {
  const wipe = async () => (here() ? ((await requireOptionalNativeModule<{ wipe(): number | Promise<number> }>(module)?.wipe()) ?? 0) : 0);
  return { name, erase: wipe, left: wipe };
}
/** Every waiting and shown notification of ours goes: an erase, and a device locked as lost. */
export const cancelNotices = async () => { if (isWeb()) return; const n = await notices(); await n.cancelAllScheduledNotificationsAsync(); await n.dismissAllNotificationsAsync(); };
/** Without the build's push project id no token was ever made (device.ts registerPush); Android without Firebase then refuses the sign-off. */
const canPush = async () => { const c = (await import("expo-constants")).default; return !!((c.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId || c.easConfig?.projectId); };
/** Every place, in the order they go. Each is read back; "push messages" and "search" have nothing to read, so a refusal there throws. */
const PLACES: Place[] = [ // the keys first: stopped halfway, what is left can't be read
  { name: "keys", erase: eraseSecrets, left: async () => (await lockKeysLeft()).length + (await stays(Object.keys(ALL_SECRETS) as Secret[])).length },
  { name: "recordings and live status", erase: () => Promise.allSettled([...new Set(keys().map((k) => k.split(":")[2] ?? "").filter(Boolean))].map(forget)), left: () => keys().filter((k) => /^utopia:(live|track):/.test(k)).length }, // also each app's alarms and map areas
  { name: "reminders", erase: async () => {
    if (isWeb()) return;
    const d = driver.device();
    await cancelNotices();
    for (const id of (await d?.alarmIds()) ?? []) await d!.alarmCancel(id);
  }, left: async () => { if (isWeb()) return 0; const n = await notices(); return (await n.getAllScheduledNotificationsAsync()).length + (await n.getPresentedNotificationsAsync()).length + ((await driver.device()?.alarmIds())?.length ?? 0); } },
  { name: "push messages", erase: async () => { if (!isWeb() && (isIOS() || (await canPush()))) await (await notices()).unregisterForNotificationsAsync(); }, left: () => 0 }, // the relay never held the token: the phone's own sign-off ends it
  { name: "background work", erase: async () => { if (!isWeb()) await (await tasks()).unregisterAllTasksAsync(); }, left: async () => (isWeb() ? 0 : (await (await tasks()).getRegisteredTasksAsync()).length) }, // places watched, routes, the periodic run
  { name: "search", erase: async () => void (await clearSearch()), left: () => 0 }, // unanswered: the screen says so and every start asks again
  native("voice and car", "UtopiaVoice"),
  native("modes", "UtopiaModes", isIOS), // Android keeps none
  native("room maps", "UtopiaAr", () => !isWeb() && !!requireOptionalNativeModule<{ wipe?: unknown }>("UtopiaAr")?.wipe), // a phone app from before it had `wipe` can't
  native("watch", "UtopiaWatch"), // 1 until the watch has said it erased itself
  { name: "widgets", erase: async () => (await import("./widget")).emptyWidgets(), left: () => 0 }, // a widget keeps what it was last handed; there is nothing to read back
  { name: "files", erase: async () => { for (const n of await named_()) await caches.delete(n); for (const f of await files()) f.delete(); asked(); }, left: async () => (await named_()).length + (await files()).length + asked() },
  { name: "the picked folder's permission", erase: async () => { if (globalThis.indexedDB) await (await import("idb-keyval")).clear(); await onDesktop("folderForget"); }, left: async () => (globalThis.indexedDB ? (await (await import("idb-keyval")).keys()).length : 0) + (await macFolder()) }, // the permission only: its files are the person's
  { name: "browser database", erase: async () => { const s = await kvStore(); if (s) for (const k of await kvKeys()) await s.i.del(k, s.db); }, left: async () => (await kvKeys()).length },
  { name: "saved data", erase: () => data().forEach((k) => ls().removeItem(k)), left: () => data().length },
  { name: "removed entries", erase: rewrite, left: rewrite },
];
/** A system that never answers (Spotlight can) counts as a refusal, so the places after it are still erased. */
const within = <T>(p: T | Promise<T>, ms = 20_000) => new Promise<T>((ok, no) => { const t = setTimeout(() => no(new Error("no answer")), ms); Promise.resolve(p).then(ok, no).finally(() => clearTimeout(t)); });
/** Empties the system's search of Utopia's rows. No record, nothing was ever handed over. A record and no answer: it is cut to "still to do", with no app's name in it, and phoneSearch.ts asks again at every start. */
export async function clearSearch(): Promise<void> {
  const d = driver.device();
  let done = false;
  try {
    if (d?.searchSet) done = await within(d.searchSet("[]"), 15_000).then(() => true);
    else { if (!osSearchAvailable()) await within(desktop(), 5_000); done = await within(replaceOSIndex([]), 15_000); } // the Mac registers its indexer when it first answers
  } catch { log("", "action", "erasing: the system's search did not answer"); }
  if (done) ls().removeItem(PHONE_FIND);
  else if (ls().getItem(PHONE_FIND) !== null) writeJson(PHONE_FIND, { on: [], held: "?" });
}
/**
 * Erases all of Utopia on this device. It is locked first and opens again only when every place says it is empty, so a stop halfway shows nothing and goes on at the
 * next start (the app frame's locked screen calls this again). Returns the names of the places that still hold something.
 */
export async function eraseAll(by: HeldBy = heldBy() ?? { by: "", at: Date.now() }, places = PLACES): Promise<string[]> {
  const hold = () => setHeld({ ...by, erase: true }), held = hold(), left: string[] = [];
  const mark = () => { if (isWeb()) writeJson(WIPED, Date.now()); }; // other tabs: those from before, and again for those opened while erasing
  mark();
  for (const p of places) try { await within(p.erase()); if (await within(p.left())) left.push(p.name); } catch { log("", "action", `erasing: ${p.name} did not finish`); left.push(p.name); }
  if (!left.length) (mark(), ls().setItem("utopia:erased", "1"), eraseDone()); // the shell stays on "Erased" until the person starts over
  else if (!held) hold(); // there was no room for it before
  return left;
}
