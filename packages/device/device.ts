import { distinctData } from "@utopia/util/rowids";
import { setLoads } from "@utopia/util/loadPort";
import { newId } from "@utopia/util/id";
import { localDay } from "@utopia/util/date";
import { Platform } from "react-native";
import { changeIn, isOurs, noFit, onlyRead, refusedCopy, screens, setLibrary } from "@utopia/util/libraryPort";
import { parseJson, tryParse } from "@utopia/util/json";
import { isObj } from "@utopia/util/obj";
import { shaHex } from "@utopia/util/hash";
import type { FieldName } from "@utopia/util/snapshot";
import { appKeys, offInEither, switchedOff, type AppKey } from "@utopia/util/keys";
import { emitRemoved } from "@utopia/util/removed";
import { release } from "@utopia/util/held";
import { makeRequests, Request } from "@utopia/sync/requests";
import { type Lock, type Sealed, check, clashKeys, dropParked, foldIn, forgetLock, hadLock, holdBack, isHeldBack, isLocked, letGo as letHeld, isSealed, isShut, landed, newLock, noKeyHere, openVersion, parkLock, resting, sealArrived, sealClashes, sealCopies, sealNow, sealVersion, sealWith, setDoor, snapLocks, takeLocks, toStore, unfinished, unlock, unparkLock, unseal, view } from "@utopia/sync/applock";
import { backUnasked } from "@utopia/sync/putback289";
import type { JsonObject } from "@utopia/a2ui";
import { untouched } from "@utopia/runtime/demoData";
import type { Listing } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { asksAny, asksMore, catalogFile, dataVersionOf, extraAsks, initialData, olderThan, parsePackage, permsAsked, tooNew, type UtopiaMeta, type UtopiaPackage } from "@utopia/runtime/package";
import { accessChanged, forget, perms, workspaces } from "@utopia/runtime/perms";
import { canWait, onlyThese, openThings, withYes, without } from "@utopia/runtime/openAsks";
import { startersNow } from "@utopia/runtime/startersLoad";
import { canon, sameContent } from "@utopia/util/json";
import { forgetAllowed, pinCreds } from "@utopia/runtime/connectors";
import { admit, follows, keyOf, learn, contentOf, rev, ring, sameAsOneOf, stolen, verify, type Ring, type Signed, type Signature } from "@utopia/spec/sign";
import { Busy, filesIn, homeFolders, putFiles, syncFolder, type Snapshot } from "@utopia/sync/folder";
import { openFolder } from "@utopia/sync/store";
import { homeStore } from "@utopia/sync/sealed";
import { log } from "@utopia/net/log";
import { alone, onChanged, saveFailed, setJoin } from "@utopia/sync/storage";
import * as status from "@utopia/sync/syncStatus";
import { secret, setSecret } from "@utopia/net/secrets";
import { client } from "@utopia/ai/ai";
import { httpIo, newCode, Older, space2, syncCrdt, Unreadable, type Io } from "@utopia/runtime/session/sync";
import { apply as applyKeys, askList, fileSpaces, follow, info, passRoots, passSigner, retireOld, stopped } from "@utopia/sync/devicesync";
import { spend } from "@utopia/runtime/session/invite";
import { diff, patched } from "@utopia/runtime/watchSync";
import { cellsOf, landedBase, ownStore, withoutApp } from "@utopia/runtime/session/roads";
import * as crdt from "@utopia/runtime/session/crdt";
import { readText } from "@utopia/runtime/session/counted";
import { bothShut, heldShut, openRows, sealRows } from "@utopia/sync/clashseal";
import { keepRowLock } from "@utopia/runtime/shut";
import { appOnScreen } from "@utopia/ai/here";
import { UserError, w } from "@utopia/util/say";
import type { Conflict } from "@utopia/runtime/session/crdt";
import { choose, equal, merged, unsure, type Version } from "@utopia/runtime/session/sealedmerge";
import type { MergeableStore } from "tinybase";
import { appAllowed, limit } from "@utopia/net/build";
import { routeList, type Route } from "@utopia/sync/routes";
import { climbRace as climb } from "@utopia/sync/net/race";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { isNostr, nostrIo } from "@utopia/sync/nostrRoute";
import { setNostrIo } from "@utopia/runtime/session/nostrPort";
import { googleIo } from "@utopia/sync/google";
import { blobKey, putBlobs } from "@utopia/sync/blobs";
import { BACKUP_KEY, confirmSynced } from "@utopia/spec/src/migrate";
import { deviceName, nameForOthers } from "@utopia/runtime/descriptor";
import type { Members, Role } from "@utopia/runtime/session/session";
import { Asked, close, Closed, forgetSpaces, handOver, joinShare, lib, newShare, offScreen, passes, passOf, roleOf, sessionId, rotate, signedByOwner, slice, space, syncShare, unseenKept, unheard, untilAsked, within, type Asks, type Share as LiveShare, type Slice } from "@utopia/runtime/session/shared";
import { alive, type Source } from "./attention";
import { hearOthers, leftHere, newOwner, stillGoing, tellAgain, toldNow } from "./shareOwners";
import { myNotes, noteAt, takeNotes } from "./ownNotes";
import { didLetIn, didShare } from "./deviceDeeds";
import { mayTakeCode } from "./notTheirs";
import { ending, heardBack, heardFirst, passOn, spoke, withOwners } from "./managedRounds";
import { lockedByOwn, notHeld, ownOrders } from "./orderRounds";
import { alsoOn, BY_APP, managedIds, notOwn, staysIn, type Theirs, withManaged, withoutManaged, workOf } from "@utopia/net/manage";
import { kept as rulesOf, managedIn, mayOpen, unasked } from "@utopia/net/rules";
import { underWay } from "./quietRound";
import { appRound, endShare, everyShare, keepList, lapsed, manyGone, reading, takeHome, tellUnsent, waits } from "./shareRounds";
import { goingApps, isIndex, mayGrow, refusal } from "./workspaceShare";
import { need } from "@utopia/util/switches";
import { z } from "zod";
import { tally } from "./tally";
import { sourceAllowed } from "@utopia/net/egress";
import { inLog } from "@utopia/sync/transparency";
import { parseText } from "@utopia/blocks/yaml";

import { answering, keepForms, nobodyTyped, noteTyped } from "./forms";
import { blobHome, dropBlob, kept, namedOwn, sweep, tidy, unnamed } from "./mediaStore";
import { netFetch } from "@utopia/net/fetch";
import * as tokens from "@utopia/spec/tokens";
import { ls } from "@utopia/util/store";
import { newDay, over, type Days } from "@utopia/util/time";
const fetch = netFetch("shell");
/** Everything device-side: the local library (localStorage on every platform; on the web big keys sit in IndexedDB behind it, see storage.ts), files, links, native ops. */
/** Settings that sync with the library: the language and its digit style (strings/index.ts LANG_KEY, DIGITS_KEY: literals here, this data layer doesn't import the shell). */
const PREFS = ["utopia:lang", "utopia:digits", "utopia:calendar", "utopia:look", "utopia:config"]; // the language and the look follow you to every device
export const read = <T,>(k: string, fallback: T): T => {
  let raw: string | null = null;
  try { raw = ls().getItem(k); } catch { return fallback; } // no storage (a worker, a test): the default
  if (raw == null) return fallback; // a missing key is the common case; JSON.parse("") would throw, and building 2000 errors at start-up cost 1.5 s (PERF1)
  try {
    return readText<T | null>(raw) ?? fallback; // "null" is no value: every round threw on one
  } catch {
    quarantine(k, raw);
    return fallback;
  }
};
const BAD = "utopia:bad:";
/**
 * Keeps a text nothing here can open, beside those kept before under that name: the first and the newest two, because everyone who may write to a share can send any number.
 * Throws when it can't be stored: what it stands for must then not be written over.
 */
function keepUnread(key: string, text: string) {
  const first = BAD + key, at = (k: string) => Number(k.slice(first.length + 1)), later = () => Array.from({ length: ls().length }, (_, i) => ls().key(i)!).filter((k) => k.startsWith(`${first}#`)).sort((a, b) => at(a) - at(b)), old = later();
  if ([first, ...old].some((k) => ls().getItem(k) === text)) return;
  const drop = (left: number) => later().slice(0, -left).forEach((k) => ls().removeItem(k));
  const put = () => {
    const k = ls().getItem(first) === null ? first : `${first}#${Math.max(Date.now(), old.length ? at(old.at(-1)!) + 1 : 0)}`;
    try { ls().setItem(k, text); } catch { return false; }
    return ls().getItem(k) === text;
  };
  if (put()) drop(2);
  else if (old.length < 2 || (drop(1), !put())) throw new UserError("There is no room here to keep the copy that can't be read, so nothing was written over it. Free some space and sync again");
}
/** For each shared space, the latest revision a finished round had read or written, and which round ended (in this run, counted). */
const ended: Record<string, { at: number; n: number }> = {};
const stillGranted = (t: Trashed) => !!t.granted && isObj(t.keys) && Object.values(t.keys).every((v) => typeof v === "string");
/** It was shared here and the app was removed from this device. */
const takenOff = (id: string) => !library.get(id) && !!library.sharedBase(id).apps?.[id];
/** Why a share's round failed, for the person; null when the share itself is closed, or somebody has to be asked first. */
function whyNot(id: string, c: LiveShare, e: unknown): Error | null {
  if (e instanceof Unreadable && e.stuck && c.role !== "owner") return new UserError("The shared copy of {name} can't be read. Its owner's device puts it back the next time it syncs. Your changes stay here until then", { name: library.get(id)?.name ?? id });
  return e instanceof Closed || e instanceof Asked ? null : (e as Error);
}
/** Asks and tells the relay. The owner's list goes along, `members` when it is a new one, with each guest's pass made or renewed (ADR 0047). */
function askShare(id: string, c: LiveShare, s: Parameters<typeof syncShare>[3], sent: Slice, so: ReturnType<typeof reading>, o: { leave: boolean; members?: Members; again: boolean }) {
  const base = library.sharedBase(id), list = c.role === "owner" ? passes(c, o.members ?? base.members ?? {}, ringSigner() ?? c.key) : o.members, roster = list && Object.keys(list).length ? { members: list } : {};
  return syncShare(c, base, { ...sent, ...roster, conflicts: answered(id) }, s, { ...so, aside: (blob) => keepUnread(`share:${id}`, blob) }, o.leave, { apps: isIndex(id) ? goingApps(id) : undefined, again: o.again, handed: o.leave ? undefined : () => stillGoing(id) });
}
/** What a round brought goes into the library, and what it changed in the share is written down. */
function landRound(id: string, c: LiveShare, had: LiveShare, part: Slice, sent: Slice, so: ReturnType<typeof reading>) {
  if (lapsed(id, c)) return;
  if (c.role === "owner") manyGone(id, sent, part);
  const was = library.sharedBase(id);
  landShare(id, part, sent);
  if (!part.waits) { so.done(); carried(id, part, sent); }
  if (c.role === "owner") { keepAsks(id, part); heardBack(id, part); }
  c.role = roleOf(part, c) ?? (c.code || c.ask ? "viewer" : c.role);
  keepShare(id, had, c); // moved to a new code, or the owner changed your role
  if (had.code && c.owner !== had.owner) newOwner(id, c, had, was);
}
/** The owner keeps who is asking to join, and what recipients asked for. */
function keepAsks(id: string, part: Slice) {
  write(`utopia:shareAsks:${id}`, part.asks ?? {});
  const reqs = makeRequests(ls()); // recipients' requests (WR6): listed once by id, never decided here
  for (const r of Object.values(part.requests ?? {})) { const p = Request.safeParse(r); if (p.success && p.data.app === id) reqs.add(p.data); }
}
/** Writes down what a round changed in the share itself, and only that: what was written down meanwhile stays. */
function keepShare(id: string, had: LiveShare, c: LiveShare) {
  const news = Object.fromEntries((Object.keys({ ...had, ...c }) as (keyof LiveShare)[]).filter((k) => JSON.stringify(c[k]) !== JSON.stringify(had[k])).map((k) => [k, c[k]]));
  if (Object.keys(news).length) library.setShare(id, { ...library.shareOf(id)!, ...news });
}
let rounds = 0;
/** Runs `f` again when a round of this device went ahead of it: what it asks for was not sent. */
async function overtaken<T>(f: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) try { return await f(); } catch (e) { if (!(e instanceof Older) || tries >= 3) throw e; }
}
/** A key that no longer parses: its raw text is kept under utopia:bad:<key> (the next save of the key would overwrite it) so it can be exported or put back; the app opens on the default meanwhile, and the person is told. Never overwrites an earlier copy. */
const quarantine = (k: string, raw: string) => {
  if (k.startsWith(BAD)) return;
  try {
    const first = ls().getItem(BAD + k), at = first == null || first === raw ? BAD + k : `${BAD}${k}#${shaHex(raw, 8)}`;
    if (ls().getItem(at) != null) return;
    ls().setItem(at, raw);
  } catch {
    return; // a full store: the original is still there untouched
  }
  if (k !== "utopia:inbox") library.note({ app: "utopia", title: w("Some saved data couldn't be read"), body: w("Its raw text is kept on this device, and sync doesn't treat it as deleted: a copy on another of your devices puts it back.") });
};
/** Stored, but it doesn't parse or isn't what that key holds (the app list and the folders are lists, the rest objects): its value is unknown, never empty. Kept aside on the way. */
const lost = (k: string): boolean => {
  const t = ls().getItem(k);
  if (t == null) return false;
  try {
    const v = parseJson<unknown>(t);
    if (k === "utopia:apps" ? Array.isArray(v) && v.every((x) => typeof x === "string") : k === "utopia:folders" ? Array.isArray(v) : isObj(v)) return false;
  } catch { /* said below */ }
  quarantine(k, t);
  return true;
};
/** The app list rebuilt from the stored app files, in the order last synced: what `utopia:apps` held when it can't be read. */
const installed = (): string[] => {
  const s = ls(), have = Array.from({ length: s.length }, (_, i) => s.key(i) ?? "").filter((k) => k.startsWith("utopia:pkg:")).map((k) => k.slice("utopia:pkg:".length));
  const order = read<Partial<Snapshot>>("utopia:syncBase", {}).order ?? [];
  return [...order.filter((id) => have.includes(id)), ...have.filter((id) => !order.includes(id))];
};
/** Data that couldn't be read is being saved over: the sync base forgets it too, so the new rows add to the other copies instead of replacing them. */
const unbase = (id: string) => {
  const b = read<Partial<Snapshot>>("utopia:syncBase", {});
  if (!b.data?.[id]) return;
  const { [id]: _, ...data } = b.data;
  write("utopia:syncBase", { ...b, data });
};
/** The quarantined keys and their raw text, for an export. */
export const quarantined = (): Record<string, string> => {
  const s = ls(), out: Record<string, string> = {};
  for (let i = 0; i < s.length; i++) { const k = s.key(i) ?? ""; if (k.startsWith(BAD)) out[k.slice(BAD.length)] = s.getItem(k) ?? ""; }
  return out;
};
/**
 * `utopia:wat`: when this device last edited each cell of each app's data (`row cell`; "" stands for every cell not named). A plain number, from an older
 * version or a device that never synced (its first round needs no times), is one time for the whole app. Past WAT_MAX characters every app falls back to
 * its newest time: what is lost is only which of two offline edits was first, and both versions stay as a conflict.
 */
type Wat = Record<string, number | Record<string, number>>;
const WAT_MAX = 250_000;
const noteEdits = (app: string, was: string | null, now: unknown) => {
  const wat = read<Wat>("utopia:wat", {}), had = wat[app], t = Date.now(), put = (w: Wat) => ls().setItem("utopia:wat", JSON.stringify(w));
  if (!ls().getItem("utopia:deviceId")) return put({ ...wat, [app]: t });
  const at: Record<string, number> = typeof had === "number" ? { "": had } : { ...had };
  crdt.touched(app, tryParse<unknown>(was, undefined), now, (r, c) => { at[`${r} ${c}`] = t; });
  const { [`~${app}`]: _, ...rest } = wat, next: Wat = isSealed(now) ? { ...rest, [app]: { [`["data"] ${app}`]: t } } : { ...wat, [app]: at }; // locked: the names of its fields and rows go too
  const short = () => put(Object.fromEntries(Object.entries(next).map(([id, w]) => [id, typeof w === "number" || id[0] === "~" ? w : Object.values(w).reduce((a, b) => Math.max(a, b), 0)])));
  if (JSON.stringify(next).length > WAT_MAX) return short();
  try { put(next); } catch { short(); } // a store this full took the data: the times shrink rather than fail that save
};
/**
 * `utopia:shareEdits:<app>` (ADR 0176), and for the person's own sync `~<app>` in `utopia:wat` (ADR 0179): the cells changed here and put back to what was
 * last synced, before a round took them along: by value they read as never touched. Never sent.
 */
const shareEdits = (id: string) => read<Record<string, number>>(`utopia:shareEdits:${id}`, {});
/** Too many to list: all of the app's. */
const listed = (had: unknown, cells: Record<string, number>) => (typeof had === "number" || JSON.stringify(cells).length > WAT_MAX / 2 ? Date.now() : cells);
function noteShared(id: string, before: unknown, after: unknown): boolean {
  const shared = !!(library.shareOf(id) || takeHome(id)), own = ownSyncOn();
  if (isLocked(id) || !(shared || own)) return true;
  const cells = new Set<string>();
  crdt.touched(id, before, after, (r, c) => void cells.add(`${r}\0${c}`));
  const noted = (had: Record<string, number>, base: unknown) => {
    const away = new Set<string>(), now = { ...had };
    if (cells.size) crdt.touched(id, base, after, (r, c) => void away.add(`${r}\0${c}`));
    for (const k of cells) if (away.has(k)) delete now[k]; else now[k] = Math.max(Date.now(), (had[k] ?? 0) + 1); // away from it, it reads as an edit anyway
    return JSON.stringify(now) === JSON.stringify(had) ? undefined : now;
  };
  const wat = own ? read<Wat>("utopia:wat", {}) : {}, had = wat[`~${id}`], mine = own && noted(isObj(had) ? had as Record<string, number> : {}, ownBase<Partial<Snapshot>>({}).data?.[id]);
  if (mine && !write("utopia:wat", { ...wat, [`~${id}`]: listed(had, mine) })) return false;
  const theirs = shared && noted(shareEdits(id), library.sharedBase(id).data?.[id]);
  return !theirs || write(`utopia:shareEdits:${id}`, theirs);
}
/** `+<app>` in `utopia:wat`: when its person removed an app or put it back (ADR 0179). `-<app>`: put back (`back`) before any round took the removal along. It was never away, and as an edit of every line it would take the place of what was typed elsewhere: only an older removal by another device is undone (`movedCells`), for as long as one can come in. */
function noteMoved(id: string, back = false) {
  const { [`+${id}`]: had, [`-${id}`]: _, ...wat } = read<Wat>("utopia:wat", {}), t = Date.now();
  if (ownSyncOn()) write("utopia:wat", { ...wat, [id]: t, [`${back && had ? "-" : "+"}${id}`]: t });
}
/** What `edit` takes `again` for the person's own sync: the cells noted as put back, and those of the apps removed or put back. Not of one that gave its data to another app (`migrate`): what others typed in it, unseen here, isn't deleted with it. */
function ownAgain(s: MergeableStore, mine: Snapshot): Record<string, number> {
  const all = Object.entries(read<Wat>("utopia:wat", {})), out = [notOwn().ids, waitsShut()], by = (c: string) => all.filter(([k]) => k[0] === c && !out.some((x) => x.has(k.slice(1)))), alias = read<object>("utopia:alias", {});
  const moved = [...by("~"), ...by("+").filter(([k]) => !Object.hasOwn(alias, k.slice(1)) || library.get(k.slice(1)))].flatMap(([k, at]) => (typeof at === "number" ? [[k.slice(1), at]] : [])), undone = by("-").map(([k, at]) => [k.slice(1), at as number]);
  return Object.assign(moved.length || undone.length ? crdt.movedCells(s, mine, Object.fromEntries(moved), Object.fromEntries(undone)) : {}, ...by("~").map(([, v]) => (isObj(v) ? v : {})));
}
export const write = (k: string, v: unknown) => {
  try {
    const text = JSON.stringify(v), cap = limit("storageMB");
    if (cap && k.startsWith("utopia:data:") && text.length > cap * 1048576) throw new UserError("This build keeps an app's data under {cap} MB, so that save was refused (what you had is kept)", { cap }); // build.ts
    const d = /^utopia:data:(.+)/.exec(k)?.[1], was = d ? ls().getItem(k) : null;
    ls().setItem(k, text);
    try { if (d) noteEdits(d, was, v); } catch (e) { saveFailed(e); } // when the user edited it: sync stamps the change with that, not with the time of the sync. No room for it: the data is in all the same, and "nothing was saved" would have it typed twice
    return true;
  } catch (e) {
    saveFailed(e); // a full disk: the banner says so, rather than an error nobody catches
    return false;
  }
};

/** A write that must last: stored, read back and compared, else it throws. For recovery copies and the steps before something is destroyed (`write` only tells the banner). */
const commit = (k: string, v: unknown) => {
  const text = JSON.stringify(v);
  try { ls().setItem(k, text); if (ls().getItem(k) === text) return; } catch { /* said below */ }
  throw new UserError("This device couldn't save a copy to keep, so nothing was changed");
};
/** A write of sync's own files that the steps after it build on: refused, they don't happen. A base written after a store that wasn't would call an edit synced that nothing holds, and the next round would take it back. */
const must = (k: string, v: unknown) => { if (!write(k, v)) throw new UserError("This device couldn't save a copy to keep, so nothing was changed"); };
// The data door (ADR 0119): every write of an app's data key is one of these three; test/dataloss/door.test.ts refuses another.
/** Stores an app's data as given (a locked app's already sealed). False when the device refused it; with `sure` it is read back, and a refusal throws. */
export const putData = (id: string, data: unknown, sure = false): boolean => {
  if (!sure) return write(`utopia:data:${id}`, data);
  commit(`utopia:data:${id}`, data);
  return true;
};
/** Copies the stored text to another id, only while that one holds none. */
const copyData = (from: string, to: string) => { const v = ls().getItem(`utopia:data:${from}`); if (v != null && ls().getItem(`utopia:data:${to}`) == null) ls().setItem(`utopia:data:${to}`, v); };
export const dropData = (id: string) => ls().removeItem(`utopia:data:${id}`); // kept: by each caller (test/no-silent-loss.test.ts looks at them)
let asked: Conflict[] = []; // fields two versions of a locked app both changed, found while it was opened: into the store with the next `joinShut`
setDoor({
  put(id, v, asks) {
    const { $edits, ...was } = raw(id) ?? {};
    if ($edits !== undefined) library.keep(id, "Before a sync", was as JsonObject); // what rode along replaces what was typed under the lock: that stays in History
    putData(id, v, true);
    asked.push(...asks);
  },
  join: (id) => { try { joinShut(id); } catch (e) { saveFailed(e); } }, // it opens all the same, and what waits goes on waiting
});
/** What waits for an open locked app, put into `mine`: the versions other devices made, sealed or in the clear, and what is left to ask. Where nobody can say which is newer (`unsure`) it waits until a person has chosen (`chosen`). */
function putTogether(id: string, mine: Version, s: MergeableStore, at: number, chosen = false) {
  const asks: Conflict[] = [], done: string[] = [], waits: string[] = [];
  let all = mine;
  for (const c of crdt.waiting(s, id)) {
    const two = crdt.isClear(c.other) ? [{ data: {}, ...c.other }] : [c.keep, ...(c.gone ? [] : [c.other])].map((x) => openVersion(id, x as never));
    if (two.some((x) => !x || (x.old && !isLocked(id)))) continue; // its key isn't here, or the lock is off and nothing says when it was made: it waits on
    const wins = two.map((x) => unsure(id, mine, x!));
    if (wins.some(Boolean)) {
      waits.push(c.id!);
      if (!chosen) continue;
    }
    two.forEach((x, i) => { const { t } = all, m = merged(id, all, wins[i] ?? x!, at); all = m.version; asks.push(...m.asks.filter((q) => !wins[i] || t[q.row!]?.[q.cell!])); });
    done.push(c.id!);
  }
  return { all, asks, done, waits };
}
const waitStore = (id: string) => (notOwn().ids.has(id) ? clashStore(id).s : crdt.load(opened().content));
/** The one question about an open app that was locked by a Utopia that sealed no times: as it is here, or with what the other devices changed in it. */
export function whichNewer(app: string): Conflict[] {
  const was = raw(app), mine = isSealed(was) && !isShut(app) ? openVersion(app, was) : undefined;
  if (!mine?.old) return [];
  const { all, waits } = putTogether(app, mine, waitStore(app), Date.now(), true);
  return waits.length ? [{ id: waits[0], app, path: w("It was locked before an update, so it isn't known which version is newer. The other version is yours with the other device's changes in it. Entries deleted before the update may be back in it."), at: 0, other: all.data, keep: mine.data, keepBy: "here" }] : [];
}
/** The app opened to turn its lock off: not while that question waits, as its times go with the lock, and then nobody could tell the other version from an old one. Nor while another device's version can't be opened here. */
const openToEnd = async (id: string, name: string) => {
  if (cutOff(id) && noKeyHere(id)) return check(`Unlock ${name}`); // nothing was ever sealed: only its record goes
  const ok = await unlock(id, name);
  if (ok && whichNewer(id).length) throw new UserError("Both versions are kept. Open Conflicts to choose.");
  if (ok && crdt.waiting(waitStore(id), id).length) throw new UserError("{name}'s key isn't on this device: sync with a device that has it", { name }); // that version would be left out
  return ok;
};
/** The person hears of that question once, in place of "put together when you unlock it". */
function sayWaits(app: string) {
  const key = ASKED + app, body = w("Both versions are kept. Open Conflicts to choose.");
  if (library.inbox().some((n) => n.key === key && n.body === body)) return;
  library.dropNotes(key);
  library.note({ app, key, title: w("Two devices changed {name}", { name: library.get(app)?.name ?? app }), body });
}
/** An app as `joinShut` finds it: open under its lock, or with the lock turned off elsewhere (`off`) while versions sealed under it waited here. */
function asItIs(id: string, its: boolean): { from: MergeableStore; mine: Version; off?: boolean } | undefined {
  const was = raw(id), from = waitStore(id), mine = isSealed(was) ? openVersion(id, was) : undefined;
  if (mine || isLocked(id) || !was || !hadLock(id) || !crdt.waiting(from, id).length) return mine && { from, mine };
  const { s } = storeOf(id, its);
  return { from: s, mine: crdt.known(s, id) as Version, off: true };
}
/** Puts the versions of an open locked app that two devices made (crdt.ts `waiting`) together: the app holds what each changed, and only a field both changed is asked. `how`: the answer to `whichNewer`; what isn't taken goes to History. */
function joinShut(id: string, how?: "keep" | "other") {
  if (isShut(id)) return;
  foldIn(id); // plain edits that ride along first: a version put together with others has them in it
  const its = notOwn().ids.has(id);
  if (its) putAside(); // what waits in the person's own store from before goes to the app's file first
  const at = Date.now(), here = asItIs(id, its);
  if (!here) return;
  const { from, mine, off } = here;
  const got = putTogether(id, mine, from, at, !!how), { all, asks } = how === "keep" ? putTogether(id, mine, from, at) : got, { done } = got;
  if (!how && got.waits.length) sayWaits(id);
  if (how === "keep") library.keep(id, "Before a sync", sealVersion(id, got.all) as unknown as JsonObject);
  asks.unshift(...asked.filter((c) => c.app === id));
  if (!done.length && !asks.length) return;
  asked = [...asked.filter((c) => c.app !== id), ...asks]; // until they are stored: with no room the next unlock asks them
  if (!equal(id, all, mine)) {
    library.keep(id, "Before a sync");
    putData(id, off ? all.data : sealVersion(id, all), true);
  }
  const { s, keep } = storeOf(id, its);
  crdt.record(s, asks, at);
  crdt.joinedShut(s, done, at, true);
  keep();
  asked = asked.filter((c) => !asks.includes(c));
  changed({ why: "sync" });
  library.syncSoon();
}
/** Data as an app's lock is now, for its store. */
const asLocked = (id: string, data: JsonObject) => (!isSealed(data) ? toStore(id, data, library.get(id)?.name) : isShut(id) ? data : isLocked(id) ? toStore(id, unseal(id, data)) : unseal(id, data)) as JsonObject;
/** A round with no one else, where this device syncs: the store has every edit then. */
const soloRound = async () => {
  if (!ls().getItem("utopia:crdt")) return;
  const busy = !!waiting, round = crdtRound(async () => undefined, true).catch(saveFailed);
  if (!busy) await round;
};
/** Settles a question about a locked app: on its opened data, saved like any edit, as the sync store holds it only sealed. `its`: the question lies in the app's own file. */
function settleShut(app: string, id: string, how: "keep" | "other" | "merge" | "undo", to: unknown, its: boolean) {
  const name = library.get(app)?.name ?? app, before = storeOf(app, its).s, c = crdt.conflicts(before).find((x) => x.id === id);
  if (how !== "undo" && whichNewer(app).some((q) => q.id === id)) {
    joinShut(app, how === "other" ? how : "keep");
    if (how === "merge" && library.save(app, to as JsonObject) === false) throw notStored(app);
    return;
  }
  if (isShut(app) || !c || crdt.whole(c)) throw new UserError("{name} is locked: unlock it first", { name });
  const { data, rows } = choose(app, library.data(app) ?? {}, crdt.asks(before, app), id, how, to);
  if (library.save(app, data as JsonObject) === false) throw notStored(app);
  const { s, keep } = storeOf(app, its);
  crdt.putAsks(s, rows);
  keep();
}
/** What waits for an unlock is no question while the app isn't locked here (the lock came in without a key, or went off elsewhere): nobody can read it, and it is never an answer. */
const noneHere = (c: Conflict) => !isLocked(c.app) && crdt.whole(c);
/** A sealed version against nothing: a lock went off over it. Where the app is here it is asked opened, against the app as it is; without the key it isn't shown. */
const overOff = (c: Conflict) => !c.done && c.row === '["data"]' && isSealed(c.other) && !!c.keepGone && !isShut(c.app);
const inClear = (c: Conflict): Conflict[] => {
  const now = library.data(c.app);
  try { return [{ ...c, other: unseal(c.app, c.other), ...(now && { keep: now, keepGone: undefined }) }]; } catch { return []; }
};
/** Its answer: the text that isn't taken goes to History first, sealed if the app is locked, and the lock stays as it is. */
function settleOver(s: MergeableStore, c: Conflict, how: "keep" | "other" | "merge", merged: unknown) {
  const id = c.app, [q] = inClear(c), name = library.get(id)?.name ?? id;
  if (!q) throw new UserError("{name}'s key isn't on this device: sync with a device that has it", { name });
  for (const x of how === "keep" ? [q.other] : how === "other" ? [q.keep] : [q.other, q.keep]) library.keep(id, "Before a sync", asLocked(id, x as JsonObject));
  if (how !== "keep" && library.save(id, (how === "merge" ? merged : q.other) as JsonObject) === false) throw notStored(id);
  crdt.putAsks(s, { [c.id!]: { rs: JSON.stringify({ pick: how, at: Date.now(), by: crdt.devId(), prev: "" }) } });
}
/** A question as a list may show it: of a locked app that isn't open, only that there is one. Its versions that wait for the unlock are no question. */
const shownClashes = (list: Conflict[]): Conflict[] => {
  const shut = new Set<string>();
  return list.flatMap((c) => {
    if (c.done && c.other === undefined && (!c.gone || (c.row === '["data"]' && c.keep === undefined))) return []; // put together
    if (noneHere(c) || nobodyTyped(c)) return [];
    if (overOff(c)) return inClear(c);
    if (!isShut(c.app) && !(isLocked(c.app) && crdt.whole(c))) return [c];
    if (c.done || shut.has(c.app)) return [];
    shut.add(c.app);
    const old = whichNewer(c.app);
    if (old.length) return old;
    const sealedOnly = (v: unknown) => (isSealed(v) ? v : undefined);
    return [{ id: c.id, app: c.app, path: c.app, at: c.at, other: sealedOnly(c.other), keep: sealedOnly(c.keep) }];
  });
};
/** An app's data as stored: a locked app's sealed (applock.ts). */
export const raw = (id: string) => read<JsonObject | undefined>(`utopia:data:${id}`, undefined);
// what this device learned about publisher keys (moves, stolen keys) lives with the library
ring.read = () => read<Ring>("utopia:keys", {});
ring.write = (r) => write("utopia:keys", r);

const syncSecret = (): { relay: string; code: string } | null => { return tryParse(secret("sync"), null); };
/** What changed, told by the store itself so no writer can forget it (ADR 0162): `save`, an app's data (`before`, `after`); `sync`, anything, from another device, another tab or a settled conflict; `list`, an app installed, updated or removed. */
export type Change = { why: "save"; id: string; before: JsonObject | undefined; after: JsonObject } | { why: "list"; id: string } | { why: "sync" };
const watching = new Set<(c: Change) => void>();
export const changed = (c: Change) => watching.forEach((f) => f(c));
const dials: { near?: () => Promise<boolean>; peers?: (addrs: string[]) => Promise<boolean> } = {}; // how to reach devices nearby and at known addresses (nearbyHere.ts)
onChanged(() => changed({ why: "sync" })); // another tab saved (web): reload like after a sync
/** An inbox note. `src` says where it came from (attention.ts), `key` names what it is about (a reminder: "app/id") so it can be dropped when that is done, `expires` when it stops being news, `info` that it needs nothing from you (listed, never counted in the badge). */
export type Note = { app: string; title: string; body: string; at: number; src?: Source; key?: string; expires?: number; info?: boolean };
/** Copies an app's own keys to another id, each only where that one has none; what was switched off on either stays off while the other still waits for consent. */
const carry = (what: "moves" | "limits", from: string, to: string) => appKeys(what).forEach((k) => {
  const at = `utopia:${k}:${to}`, v = ls().getItem(`utopia:${k}:${from}`), had = ls().getItem(at);
  if (v != null && had == null) ls().setItem(at, v);
  else if (v != null && !library.granted(to) && appKeys("limits").includes(k)) ls().setItem(at, JSON.stringify(offInEither(switchedOff(had), switchedOff(v))));
});
/** Removes the app `id` replaces. When that fails the old one stays in use, so a copy of its data just made (not `own`) goes: at the next try it would be taken for the newer one's own, without what is typed until then. */
function makeWay(old: string, id: string, own: boolean) {
  try { library.remove(old); } catch (e) { if (!own && library.ids().includes(old)) dropData(id); throw e; } // kept: the old one still has it
}
/** ADR 0093: an app that `replaces` an installed one takes over its data, history, grants, switches, flows and opens (only where it has none yet); the old file stays in History and the old id becomes an alias. A locked old app stays as it is (its data is sealed to its own id). Never adds a permission: a grant carries over only when this app asks for nothing more. Only when `vouched` (this build ships the file, or the person said yes) or both are pinned to one publisher: any other file naming your app takes nothing. */
function migrate(old: string, pkg: UtopiaPackage, vouched: boolean) {
  const id = pkg.utopia.id, was = library.get(old);
  if (old === id || !was || isLocked(old) || workOf(old, id) || !(vouched || (!!library.signer(old) && !!library.signer(id) && follows(library.signer(old), library.signer(id)))) || tooNew(pkg, raw(old), {})) return; // the last: this app could only read that data, so both stay
  library.keep(old, `Replaced by ${id}`);
  keepRowLock(id, was);
  const own = ls().getItem(`utopia:data:${id}`) !== null;
  copyData(old, id);
  carry("moves", old, id);
  if (!library.granted(id) && library.granted(old) && !asksMore(library.narrow(was).utopia, pkg.utopia)) library.grant(id);
  makeWay(old, id, own);
  write("utopia:alias", { ...read<Record<string, string>>("utopia:alias", {}), [old]: id });
}
/** An app with that id is here: a share of it is joined only after the person chooses (sys/open.ts). */
export class SameApp extends UserError {
  constructor(readonly invite: string, readonly app: string, readonly title: string) { super("You already have {name}: open the invite link to choose what happens to yours", { name: title }); }
}
/** Stops an app on one of Utopia's own ids: a new one from outside, or, from the person's own copies too, a real screen's. */
const notOurs = (id: string, name: string, own?: boolean) => { if (isOurs(id) && (!own || screens.has(id))) throw new UserError("{name} can't be installed: its id is one of Utopia's own", { name }); };
/** Why nothing may be written over `d`, the app's data: the app is older than it, or a sync brought a newer app and data that this Utopia refused (what is written here would land in that data on the next round). */
const stale = (id: string, d?: JsonObject) => {
  const p = library.get(id), copy = read<{ form: number; signer?: boolean }>(`utopia:ahead:${id}`, { form: 0 });
  if (!p) return undefined;
  return copy.form > dataVersionOf(p) ? (copy.signer ? refusedCopy : onlyRead)(p.name) : olderThan(p, d) ? onlyRead(p.name) : undefined;
};
export const notStored = (id: string) => new UserError("Nothing was saved in {name}: what you had is kept", { name: library.get(id)?.name ?? id });
/** Keeps the app here as its own copy (`<id>-2`, with its data and History) and takes it off `id`, so a share can land there without reading or writing yours. Returns the way back. */
export function setAside(id: string) {
  const copy = keepBeside(id);
  library.remove(id); // kept: the copy has its data and History, and this one is in Recently removed
  return () => { library.untrash(library.trash().find((t) => t.id === id)!.at); library.remove(copy); }; // kept: remove() puts the copy in Recently removed, or refuses (test/removed-apps.test.ts)
}
/** A second app with this one's file, data, History and switches, which can be changed even when this one can only be read; answers its id. This one stays. */
export function keepBeside(id: string): string {
  const pkg = library.get(id)!;
  if (isLocked(id)) throw new UserError("{name} is locked: unlock it and turn its lock off first", { name: pkg.name });
  if (!mayOpen(id)) throw new UserError("{name} is closed on this device", { name: pkg.name }); // the copy would open
  staysIn(id, pkg.name);
  let n = 2;
  while (library.get(`${id}-${n}`)) n++;
  const copy = `${id}-${n}`, as = ({ signature: _, ...p }: Signed) => ({ ...p, name: `${p.name} ${n}`, utopia: { ...p.utopia, id: copy, replaces: undefined } }) as UtopiaPackage; // the signature covered the old id
  const now = library.data(id), data = now && olderThan(pkg, now) ? { ...now, $version: dataVersionOf(pkg) } : now, history = library.history(id), granted = library.granted(id);
  library.install(as(pkg as Signed), undefined, false, true);
  if (data && library.save(copy, data) === false) { const no = notStored(copy); library.remove(copy); throw no; } // before yours leaves its id
  if (history.length) write(`utopia:history:${copy}`, history.map((h) => ({ ...h, pkg: as(h.pkg as Signed) }))); // a file put back there must not land on this app
  carry("limits", id, copy); // what the person switched off, before the consent it narrows
  if (granted) { library.grant(copy); for (const k of OPEN) { const v = ls().getItem(`utopia:${k}:${id}`); if (v != null) ls().setItem(`utopia:${k}:${copy}`, v); } } // what is still open stays open in the copy
  return copy;
}
/** What is still open about an app: what it was allowed when it asked for more, and what was answered with "Not now". */
const OPEN = ["had", "notnow"] as const;
/** The question is over: allowed as a whole, or not at all. */
const settle = (id: string) => OPEN.forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
/** What was allowed when the app asked for more. `earlier`: the file that came then may be another app, so it asks for everything. */
const yesOf = (id: string) => { const v = read<(Partial<UtopiaMeta> & { earlier?: Partial<UtopiaMeta> }) | null>(`utopia:had:${id}`, null); return isObj(v) ? (v.earlier ?? v) : null; };
/** Whether the earlier yes is only kept beside, for a file that may be another app's. */
const putBack = (id: string) => { const v = read<unknown>(`utopia:had:${id}`, null); return isObj(v) && "earlier" in v; };
/** The earlier yes, as far as it is this file's: one kept beside is for Utopia's own file alone, never for a publisher's app or a changed copy under its id. */
const yesFor = (p: UtopiaPackage) => (!putBack(p.utopia.id) || (!library.signer(p.utopia.id) && sameAsOneOf(startersNow() as Signed[], p as Signed)) ? yesOf(p.utopia.id) : null);
/** The parts of a file a yes to the whole app covers. */
const allowedIn = (p: UtopiaPackage): Partial<UtopiaMeta> => ASKS.reduce<Record<string, unknown>>((o, k) => (p.utopia[k] === undefined ? o : { [k]: p.utopia[k], ...o }), { permissions: permsAsked(p.utopia) });
/** Worked out once per file and answer: screens compare what they get by the object. */
const cutDown = new WeakMap<UtopiaPackage, { raw: string; things: string[]; pkg: UtopiaPackage }>();
function stillOpen(pkg: UtopiaPackage): { things: string[]; pkg: UtopiaPackage } {
  const id = pkg.utopia.id, raw = ls().getItem(`utopia:had:${id}`);
  if (raw == null || !library.granted(id)) return { things: [], pkg };
  const hit = cutDown.get(pkg);
  if (hit?.raw === raw) return hit;
  const had = read<Partial<UtopiaMeta> | null>(`utopia:had:${id}`, null), things = openThings(isObj(had) ? had : {}, pkg.utopia), made = { raw, things, pkg: without(pkg, things) }; // unreadable: nothing is known to be allowed
  cutDown.set(pkg, made);
  return made;
}
/** After `pkg` went over `had`: one that asks for more asks again, for just the new things. An update before the last one's answer keeps the first approval. */
function askAgain(had: UtopiaPackage, pkg: UtopiaPackage) {
  const id = pkg.utopia.id;
  if (!asksMore(had.utopia, pkg.utopia)) return void (library.granted(id) && !library.openAsks(id).length && settle(id)); // it no longer asks for what was open
  const approved = read<unknown>(`utopia:had:${id}`, null) ?? (library.granted(id) ? allowedIn(had) : null);
  library.revoke(id);
  if (approved) write(`utopia:had:${id}`, approved);
}
/** An unsigned app changed by a sync: maybe another app, like a Replace, so it asks for everything anew. The earlier yes counts only if the file turns out to be Utopia's own: not loaded yet, or in the next build (hold). */
function maybeAnother(id: string, pkg: UtopiaPackage) {
  if (sameAsOneOf(startersNow() as Signed[], pkg as Signed)) return;
  const yes = yesOf(id) ?? (library.granted(id) ? allowedIn(library.get(id)!) : null);
  library.revoke(id);
  if (yes) write(`utopia:had:${id}`, { earlier: yes });
}
const maybeAnotherKept = (id: string, kept: UtopiaPackage) => !library.signer(id) && asksMore({}, kept.utopia) && contentOf(kept) !== contentOf(library.get(id) ?? {});
/** The yes of an app that comes back, with what was still open about it. */
function grantBack(t: Trashed) {
  library.grant(t.id);
  for (const k of OPEN) { const v = t.keys?.[k]; if (v) ls().setItem(`utopia:${k}:${t.id}`, v); }
}
/** The parts of an app file that ask the person for something: what an update is compared with. */
const ASKS = ["permissions", "hosts", "connectors", "uses", "reads", "writes", "subscribes", "shares", "schedule"] as const;
export type Trashed = { id: string; at: number; /** the day of the count it went on (`daySeen`) */ n?: number; flows?: boolean; pkg: UtopiaPackage; data?: JsonObject; history: Kept[]; granted: boolean; lock?: Lock; /** its other keys as stored (util/keys.ts `kept`), and its use log. `keys` is always written: without it (before 2.8.8) the consent does not come back */ keys?: Partial<Record<AppKey, string>>; uses?: ReturnType<typeof perms.uses>; /** what waited for its lock when a new copy was installed over it, as the store's file keeps it (ADR 0190) */ waits?: crdt.Content };
/** A restore never gives more than the person's last word (ADR 0161): taking a yes back, or switching workflows off, reaches the entries already in Recently removed, and what a newer removal holds switched off goes to the older ones. */
const unsay = (id: string, change: (t: Trashed) => Trashed) => { const all = library.trash(); if (all.some((t) => t.id === id)) write("utopia:trash", all.map((t) => (t.id === id ? change(t) : t))); };
/** What waited for an app that is gone for good goes with it, on every device: a fresh install takes nothing old in. */
function dropWaiting(ids: string[]) {
  if (!ids.length || !ls().getItem("utopia:crdt")) return;
  const { content, shut } = opened(), s = crdt.load(content, undefined, identify()), out = ids.flatMap((id) => crdt.waiting(s, id).map((c) => c.id!)), left = Object.entries(shut).filter(([, r]) => !ids.includes(String(r[0].a?.[0])));
  if (!out.length && left.length === Object.keys(shut).length) return;
  crdt.joinedShut(s, out);
  write("utopia:crdt", sealRows(s.getMergeableContent() as crdt.Content, clashKeys(), Object.fromEntries(left)));
  library.syncSoon();
}
/** A new copy goes in where a removed one is still in Recently removed: what waits for the old one's lock goes into its entry beside what is there already, and comes back with it. The person is told: another device may never have heard of it. */
function keepWaiting({ utopia: { id }, name }: UtopiaPackage, own = false) {
  const all = library.trash(), locked = all.findIndex((t) => t.id === id && t.lock), i = locked < 0 ? all.findIndex((t) => t.id === id) : locked;
  if (own || library.get(id) || i < 0 || !ls().getItem("utopia:crdt")) return;
  const { content, shut } = opened(), s = crdt.load(content), its = crdt.waiting(s, id), left = Object.fromEntries(Object.entries(shut).filter(([, r]) => r[0].a?.[0] === id));
  if (!its.length && !Object.keys(left).length) return;
  const was = openRows(all[i].waits ?? NONE, clashKeys());
  commit("utopia:trash", all.map((t, n) => (n === i ? { ...t, waits: sealRows(rowsOf(s, its.map((c) => c.id!), was.content), clashKeys(), bothShut(was.shut, left)) } : t)));
  dropWaiting([id]);
  library.note({ app: id, title: w("Recently removed"), body: w("Something changed in the {name} you removed was still waiting for its lock. It is kept with that copy in Recently removed, and isn't in this new one.", { name }) });
}
const NONE = crdt.load().getMergeableContent() as crdt.Content;
const rowsOf = (s: MergeableStore, ids: string[], into?: crdt.Content) => { const file = crdt.load(into); for (const id of ids) file.setRow("k", id, s.getRow("k", id)); return file.getMergeableContent() as crdt.Content; };
function waitAgain({ waits }: Trashed) {
  if (!waits) return;
  const { content, shut } = opened(), s = crdt.load(content, undefined, identify()), its = openRows(waits, clashKeys());
  for (const [id, row] of Object.entries(crdt.load(its.content).getTable("k"))) s.setRow("k", id, row);
  must("utopia:crdt", sealRows(s.getMergeableContent() as crdt.Content, clashKeys(), { ...shut, ...its.shut }));
}
/** Entries that have left Recently removed for good: their keys go, what waited for them, and the media files nothing else here names. */
const letGo = (gone: Trashed[]) => {
  dropWaiting([...new Set(gone.map((t) => t.id))].filter((id) => !library.ids().includes(id) && !library.trash().some((t) => t.id === id)));
  const media = filesIn(gone.flatMap((t) => [t.data, t.history]));
  gone.forEach((t) => dropParked(`trash.${t.at}`));
  if (media.size) void sweep(media).catch(() => undefined);
};
const days = () => read<Days | undefined>("utopia:days", undefined);
const narrowed = (old: Trashed, last: Trashed): Trashed => {
  if (old.id !== last.id || !old.keys) return old;
  const keys = { ...old.keys };
  for (const k of appKeys("limits")) { const off = offInEither(switchedOff(keys[k]), switchedOff(last.keys?.[k])); if (off.length) keys[k] = JSON.stringify(off); }
  return { ...old, keys };
};
/** History keeps the last 5 versions, and besides those the 3 newest taken before an app update or a data migration: later saves never push out the way back from an update. */
const retain = (all: Kept[]) => {
  let safe = 0, plain = 0;
  return all.filter((k) => (/^Before (an update|a data update)$/.test(k.why) && safe++ < 3) || plain++ < 5);
};
/** An app file and its data as they were before something replaced them (History). */
export type Kept = { at: number; why: string; pkg: UtopiaPackage; data?: JsonObject };
let soon: ReturnType<typeof setTimeout> | undefined;

/** The name other people see: in a share, a live game, a managed workspace. One's own devices see `deviceName`. */
export const whoAmI = nameForOthers;

/**
 * Sync state (crdt.ts): `utopia:crdt` is this device's CRDT store, `utopia:syncBase` what the library looked like after the last round.
 * The store is created from the base on the first round (the old snapshot is read, never changed or removed). This device's edits since the base go in,
 * each stamped with when it was made (`utopia:wat`, written by `write`). A round commits by merging its result into whatever is stored now,
 * so a nearby round that landed meanwhile isn't lost; rounds run one at a time. The one place the store is kept.
 */
const opened = () => openRows(read<crdt.Content | undefined>("utopia:crdt", undefined), clashKeys());
/** This device's stable stamp id (random, made once) and name: conflicts say which device made which version. */
let isNamed = false;
const identify = () => {
  isNamed = true;
  const k = "utopia:deviceId";
  let id = ls().getItem(k);
  if (!id) ls().setItem(k, (id = newId(12)));
  const u = read<Partial<Sent>>("utopia:unsent", {}), cells = Array.isArray(u.cells) ? u.cells.filter((x) => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string") : [];
  crdt.identify(id, deviceName(), (mine = { ...crdt.madeFrom(u.made), ws: isObj(u.ws) ? u.ws as crdt.Kept["ws"] : {} }), whoAmI);
  return cells;
};
/** The device has its name also before any round of its own ran: a question about what two typed says who typed it. Once only, so that a round under way keeps what it noted. */
const named = () => { if (!isNamed) identify(); };
/** The link leads back into a workspace that manages this device and whose share is gone from here (the stored keys were lost): only one its owner's own key signed. */
const backIn = (text: string, app: string) => { const k = isIndex(app) && !library.shareOf(app) ? rulesOf(app.slice(3)) : undefined; return !!k && signedByOwner(text) === k.owner; };
/** An app's own share. One that is left on an app of a workspace somebody else manages here (made before it was the workspace's) ends before anything more goes to its people; they keep what they have, and the app syncs with the workspace alone. */
function ownShare(id: string): LiveShare | null {
  const c = library.shareOf(id);
  if (!c || !workOf(id) || unasked(id)) return c; // not asked yet: nothing goes out anyway (`waits`), and what is known here may be old
  const name = library.get(id)?.name ?? id;
  library.setShare(id, null);
  library.note({ app: "utopia", key: `ownShare/${id}`, title: w("{name} isn't shared any more", { name }), body: w("{name} belongs to a workspace that someone else manages on this device.", { name }) });
  return null;
}
/**
 * `utopia:unsent`: this device's own edits (crdt.ts `Kept`): the last 1,000 times it stamped any with and on which cells, each workspace as it was before its last edits, and the cells the store holds
 * that no finished round has carried (`all`: every such one, also of a round with no one else). Written with the store before a round sends anything, never at a save, and before the store: a cell whose edit isn't there counts for nothing.
 */
type Sent = { made: (number | string)[]; ws: Record<string, string | null>; cells: crdt.Unsent[]; all?: 1 };
let mine: crdt.Kept = { ...crdt.madeFrom([]), ws: {} };
const UNSENT = 5000; // more cells than that aren't kept: they get their time at the round that carries them
const made = (e: { times: number[] }) => e.times.forEach((t) => (mine.made.delete(t), mine.made.add(t)));
/** Whether the cells no other device has are all listed: not in what a version before 2.8.10 left. */
const allListed = () => !!read<Partial<Sent>>("utopia:unsent", {}).all || !ls().getItem("utopia:crdt");
/** `done`: a round with others has ended. */
const noteSent = (cells: crdt.Unsent[], done?: boolean) => {
  const of = (r: string, c: string) => (r.startsWith('["data"') ? crdt.cellOf(r, c)! : ""), few = cells.length <= UNSENT, shut = new Set([...new Set(cells.map(([r, c]) => of(r, c)))].filter((id) => isLocked(id) && (!raw(id) || isSealed(raw(id)))));
  const left = few ? cells.filter(([r, c]) => !shut.has(of(r, c))) : [], all = few && (done || allListed()); // what a locked app's cells were before isn't kept in the clear, once it is sealed
  const v = JSON.stringify({ made: crdt.madeText(mine), ws: Object.fromEntries(Object.entries(mine.ws).slice(-50)), cells: left, ...(all && { all: 1 }) } satisfies Sent);
  if ((mine.made.size || left.length || all) && ls().getItem("utopia:unsent") !== v) ls().setItem("utopia:unsent", v);
};
/** What each open store's edits were noted in (written when they are), and which of its unsent cells another device has once the round ends well. */
const noted = new WeakMap<object, { kept: crdt.Kept; gone: Set<string>; left: crdt.Unsent[]; /** a round with others */ all?: boolean }>();
const stampOf = ([r, c, , at]: crdt.Unsent) => `${r}\0${c}\0${at}`;
/** Notes an edit's times, and the cells no other device gets with the round under way. */
const typed = (s: MergeableStore, e: ReturnType<typeof crdt.edit>) => { made(e); const left = noted.get(s)?.left; for (const x of e.unsent) left?.push(x); };
/** When the user last edited a cell of an app's data (`write` notes it): sync stamps a change with that, not with the time of the sync. Never later than now: a clock that was ahead has been put right since. An app just put back is as new as its lines, or a removal in between would take them alone. */
const watOf = () => {
  const wat = read<Wat>("utopia:wat", {}), now = Date.now();
  return (p: unknown[], c: string) => {
    const id = (p.length > 1 ? p[1] : c) as string, own = wat[id], back = wat[`-${id}`], w = p[0] === "data" ? own : p[0] === "apps" ? (wat[`+${id}`] ?? (back === (isObj(own) ? own[""] : own) ? back : undefined)) : undefined, at = typeof w === "object" ? (w[`${JSON.stringify(p)} ${c}`] ?? w[""]) : w;
    return at === undefined ? undefined : Math.min(at, now);
  };
};
/**
 * The questions in an app of a workspace somebody else manages here stay on this device, in a file of the app's own (`utopia:clash:<app>`, conflict rows as the sync
 * store keeps them): never in the person's own sync, folder or backups, and gone with the app. The other members get theirs over the workspace's share.
 */
const CLASH = (app: string) => `utopia:clash:${app}`;
const clashStore = (app: string) => {
  const { content, shut } = openRows(read<crdt.Content | undefined>(CLASH(app), undefined), clashKeys()), s = crdt.seed(slice(library.snapshot(), app)), had = crdt.load(content);
  for (const [id, row] of Object.entries(had.getTable("k"))) s.setRow("k", id, row);
  return { s, keep() {
    must(CLASH(app), sealRows(rowsOf(s, s.getRowIds("k")), clashKeys(), shut));
    nothingLeft();
  } };
};
/** The store an app's questions are written to: its own file (`its`), or the person's sync store. */
const storeOf = (app: string, its: boolean) => { if (its) return clashStore(app); const s = crdtStore(); return { s, keep: () => crdtCommit(s) }; };
/**
 * Takes such questions out of the person's own store, here and (each row is left empty and settled) on their other devices. Not where the own store has an app under
 * that id as well: whose question it is can't be told there, and one's own is never taken away.
 */
function putAside(apps = managedIds()) {
  if (!apps.size || !listIn("utopia:crdt").some((c) => apps.has(c.app))) return;
  const { content, shut } = opened(), s = crdt.load(content, undefined, identify()), mine = (crdt.snapshot(s) as Partial<Snapshot>).apps ?? {};
  const out = crdt.conflicts(s).filter((c) => apps.has(c.app) && !mine[c.app]);
  if (!out.length) return;
  for (const app of new Set(out.map((c) => c.app))) {
    const at = clashStore(app);
    for (const c of out) if (c.app === app) at.s.setRow("k", c.id!, { ...s.getRow("k", c.id!), ...(c.by && { lb: `~${c.by}` }), ...(c.keepBy && { wb: `~${c.keepBy}` }) });
    at.keep();
  }
  for (const c of out) s.setPartialRow("k", c.id!, { a: "", p: "", o: "null", w: "null", row: "", cell: "", ...(s.hasCell("k", c.id!, "g") && { g: "" }), rs: JSON.stringify({ pick: "keep", at: Date.now(), by: ls().getItem("utopia:deviceId") }) });
  write("utopia:crdt", sealRows(s.getMergeableContent() as crdt.Content, clashKeys(), shut)); // after the app's own file: a stop in between leaves the question twice, never nowhere
}
const lists = new Map<string, { raw?: string | null; list: Conflict[] }>(); // read on every home render: worked out again only when the file changed
function listIn(key: string): Conflict[] {
  const raw = ls().getItem(key), had = lists.get(key);
  if (had && had.raw === raw) return had.list;
  const { content, shut } = openRows(read<crdt.Content | undefined>(key, undefined), clashKeys());
  const list = crdt.asksIn(sealRows(content, { seal: () => undefined, open: () => undefined }, shut)).filter((c) => c.app); // one that no key here opens is listed all the same, sealed; one put aside is empty
  lists.set(key, { raw: Object.keys(shut).length ? undefined : raw, list });
  return list;
}
let synced: { raw: string; v?: Partial<Snapshot> } | undefined;
/** What the last round left, parsed once for one text: every snapshot asks for it. Only read, never changed. */
// error-ok: no storage means nothing was ever synced: nothing is shown to anybody
const lastSynced = (): Partial<Snapshot> | undefined => { let raw: string | null = null; try { raw = ls().getItem("utopia:syncBase"); } catch { /* no storage: nothing */ } if (raw === null) return undefined; if (synced?.raw !== raw) synced = { raw, v: read<Partial<Snapshot> | undefined>("utopia:syncBase", undefined) }; return synced.v; };
const began = new WeakMap<object, object>(); // the library as a round started: what was saved after is an edit made during the round
/** The library as another round noted it in the store while this one waited: the store has every edit up to here. Compared with its start alone, a value changed and changed back would look untouched, and the one in between would stand. */
const sinceNoted = new WeakMap<object, object>();
/** What this device changed since `base`, written into `s` with its times. */
const saved = (s: MergeableStore, base: object, now = ownSnapshot()) => crdt.edit(s, base, now, watOf(), undefined, ownAgain(s, now));
/** What goes to the person's own devices and folder: never a workspace somebody else manages here (ADR 0172). */
const ownSnapshot = () => withoutManaged(library.snapshot(), notOwn());
/** What it looked like after the last round, under the same rule: an app that went over the person's own sync before the device was managed isn't "deleted" now. */
const ownBase = <T extends object>(none: T): T => withoutManaged((lastSynced() as T | undefined) ?? none, notOwn());
let landing: { id: string; part: Slice } | undefined; // what a share's round is putting into the library just now: not noted as its base yet, and no edit of this device
/** What the very first round of the own sync starts from: each app as its share last held it here, so that what was typed since counts as an edit of its time and not as text of any age. */
const fromShares = (snap: Snapshot): Partial<Snapshot> => {
  const held = (id: string) => (landing?.id === id ? landing.part : library.sharedBase(id));
  const ids = Object.keys(snap.apps ?? {}).filter((id) => library.shareOf(id) && held(id).apps?.[id] && !isLocked(id));
  return ids.length ? ids.reduce<Snapshot>((all, id) => within(all, id, slice(held(id), id)), snap) : {};
};
/** The very first round leaves out what each app came with and nobody touched (`untouched`), and an earlier try didn't note (changed then, and changed back): a person's other devices may have their own rows there, and these would stand beside them. Once theirs are in, what nobody has goes back, as old as can be. */
const starts = new WeakMap<object, Record<string, JsonObject>>();
const asCame = (ids: string[]) => Object.fromEntries(ids.flatMap((id) => { const p = library.get(id), d = p && !isLocked(id) ? untouched(p, library.data(id)) : {}; return Object.keys(d).length ? [[id, d]] : []; }));
const startsOut = (s: MergeableStore, snap: Snapshot, base: Partial<Snapshot>): Snapshot => {
  const all = Object.entries(snap.data ?? {}), told = (crdt.snapshot(s) as Partial<Snapshot>).data ?? {}, came = asCame(all.flatMap(([id]) => (base.data?.[id] ? [] : [id])));
  const kept = Object.fromEntries(Object.entries(came).map(([id, d]) => [id, Object.fromEntries(Object.entries(d).filter(([k]) => !(k in (told[id] ?? {}))))]));
  starts.set(s, kept);
  return { ...snap, data: Object.fromEntries(all.map(([id, d]) => [id, kept[id] ? Object.fromEntries(Object.entries(d as object).filter(([k]) => !(k in kept[id]))) : d])) } as Snapshot;
};
const startsBack = (s: MergeableStore) => {
  const kept = starts.get(s) ?? {}, ids = Object.keys(kept);
  starts.delete(s);
  if (!ids.length) return;
  const has = (crdt.snapshot(s) as Partial<Snapshot>).data ?? {}, still = asCame(ids);
  crdt.take(s, { data: Object.fromEntries(ids.map((id) => [id, Object.fromEntries(Object.entries(kept[id]).filter(([k]) => !(k in (has[id] ?? {})) || !(k in (still[id] ?? {}))))])) });
};
/**
 * `out`: "goes": it is about to leave this device, so its edits are stored first: should no answer come, the next round sends the same edits, not newer ones.
 * "went": it did, and this is the answer. Without: nothing leaves this device.
 */
const crdtStore = (out?: "goes" | "went") => {
  putAside();
  const cut = waitsShut();
  if (cut.size) unnote(cut);
  const cells = identify(), { content: state, shut } = opened();
  const snap = ownSnapshot(), had = ownBase<Partial<Snapshot>>({}), begun = !!state || Object.keys(had).length > 0, base: Partial<Snapshot> = begun ? had : fromShares(snap), s = state ? crdt.load(state, undefined, cells) : crdt.seed(base, undefined, !begun);
  const e = saved(s, base, had.order ? snap : startsOut(s, snap, base)); // only a finished round writes the order: a try without an answer is followed by another first one
  noted.set(s, { kept: mine, gone: new Set((out === "goes" ? e.unsent : out ? cells : []).filter(([r, c]) => !cut.has(crdt.cellOf(r, c)!)).map(stampOf)), left: [] });
  typed(s, e);
  if (out === "goes" && (cut.size || ((state || base === had) && e.times.length && e.unsent.length <= UNSENT))) {
    noteSent(e.unsent);
    write("utopia:crdt", sealRows(s.getMergeableContent() as crdt.Content, clashKeys(), shut));
    if (waiting) sinceNoted.set(waiting, snap);
  }
  began.set(s, snap);
  return s;
};
crdt.onStart((p) => initialData(p as unknown as UtopiaPackage));
/** Content stamped well ahead of this clock was held back (crdt.ts): one of your devices' date or time is off. Said once a day, in the inbox. */
crdt.onSkew((ms) => {
  status.note({ held: true });
  const title = w("Your devices' clocks disagree");
  if (library.inbox().some((n) => n.app === "utopia" && n.title === title && Date.now() - n.at < 864e5)) return;
  library.note({ app: "utopia", title, body: w("An edit from another device is stamped about {n} h ahead of this device's clock, so sync holds it back for now. Check the date and time on your devices.", { n: Math.max(1, Math.ceil(ms / 36e5)) }) });
});
/** Another device still has an older Utopia: the two no longer sync. Said once a day, in the inbox. */
crdt.onLate((who) => {
  const title = w("Update Utopia on {name}", { name: who.join(", ") });
  if (!library.inbox().some((n) => n.app === "utopia" && n.title === title && Date.now() - n.at < 864e5)) library.note({ app: "utopia", title, body: w("It has an older version, which no longer syncs with this device. Nothing made there is lost: its changes come in once it is updated.") });
});
let waiting: MergeableStore | undefined; // the round out on the network
/** The app on screen, and every app with something half typed here (forms.ts), keep form, view and ui over `theirs`: no other device's text replaces them. Every other app takes the newest. */
export const keepOpen = <T,>(theirs: Record<string, T>, mine: Record<string, unknown> | undefined): Record<string, T> => keepForms(theirs, mine, appOnScreen());
/** Two people edited one field: the other version is kept, as everywhere else (ADR 0022). */
const keepNew = (id: string, ...found: (Conflict[] | undefined)[]) => { const held = new Set(library.conflicts().map((x) => x.id)); library.keepBoth(found.flatMap((x) => x ?? []).filter((x) => x.app === id && !held.has(x.id))); };
/** The questions about an app that were answered here: a share tells the others. */
export const answered = (id: string) => library.conflicts().filter((x) => x.app === id && x.done);
/** Of the questions somebody answered before they came here (`settled`), those about a text that was in the app on this device (`sent`) and gave way: kept with their answer, so whoever typed it finds it there, with Undo. */
function gaveWay(id: string, settled: Conflict[], sent: Slice): Conflict[] {
  const held = new Set(library.conflicts().map((x) => x.id)), [was, now] = [sent, slice(library.snapshot(), id)].map((x) => crdt.flatten({ data: x.data ?? {} })), said = (v: unknown, gone?: boolean) => (gone ? undefined : JSON.stringify(v ?? null));
  return settled.filter((x) => { const mine = was.get(x.row ?? "")?.[x.cell ?? ""]; return !held.has(x.id) && mine !== undefined && mine !== now.get(x.row!)?.[x.cell!] && [said(x.other, x.gone), said(x.keep, x.keepGone)].includes(mine); });
}
/** An answer somebody else gave in the share: the question closes here too. */
function takeAnswers(id: string, settled: Conflict[] = [], sent?: Slice) {
  const lost = sent ? gaveWay(id, settled, sent) : [];
  if (lost.length) { const at = ls().getItem(CLASH(id)) === null ? undefined : clashStore(id), s = at?.s ?? crdtStore(); crdt.record(s, lost.map(({ done: _, ...x }) => x)); crdt.takeAnswers(s, lost); if (at) at.keep(); else crdtCommit(s); }
  const held = new Map(library.conflicts().map((x) => [x.id, x.done])), given = settled.filter((x) => held.has(x.id) && (held.get(x.id)?.at ?? 0) < x.done!.at);
  if (!given.length) return;
  const at = ls().getItem(CLASH(id)) === null ? undefined : clashStore(id), s = crdtStore();
  if (at && crdt.takeAnswers(at.s, given)) at.keep(); // a managed workspace's app keeps its questions in its own file
  if (crdt.takeAnswers(s, given)) crdtCommit(s);
}
/** Without those answered before, here or on another device of this person: what was answered stays. A later edit is asked about anew. */
const anew = (found: Conflict[] = []) => { const held = library.conflicts(), done = new Set(held.filter((x) => x.done).map((x) => x.id)), old = (x: Conflict) => x.at < 864e5; return [...found.filter((x) => !old(x)), ...crdt.askAnew(found.filter(old), held)].filter((x) => !done.has(x.id)); };
/** Whether the person's own sync is on, by a relay or a folder (nearby needs the relay's), or its first round is out. */
const ownSyncOn = () => !!library.syncConfig() || !!library.folderAt() || !!waiting;
/** An app the person's own store has, and may note things about. */
const inStore = (id: string) => ["utopia:crdt", "utopia:syncBase"].every((k) => ls().getItem(k)) && !resting(id) && !!ownSnapshot().apps?.[id];
/** This device's own store with what was typed here noted in it, when the app is in it too: not without sync (a store made for a question alone says nothing about who typed what, 411), nor while it is locked or held back, nor for what somebody else manages here. */
const ownRoad = (id: string): MergeableStore | undefined => (ownSyncOn() && inStore(id) ? crdtStore("goes") : undefined);
const cellsIn = (s: MergeableStore) => s.getMergeableContent() as crdt.Content;
/** The app as a round of its share takes it along: with the stamps the own store has for it (roads.ts). */
export const taking = (id: string): Slice => ({ ...slice(library.snapshot(), id), cells: () => { const s = ownRoad(id); return s && cellsOf(cellsIn(s), id, library.get(id), true); }, typed: watOf(), again: shareEdits(id) });
/** What was typed under the lock is an edit for the share, also where it is back to what the share has. */
function noteUnderLock(id: string, d: unknown) {
  const v = library.shareOf(id) && isSealed(d) && openVersion(id, d), typed = v ? crdt.typedUnder(opened().content!, id, v.t) : {};
  if (Object.keys(typed).length) write(`utopia:shareEdits:${id}`, listed({}, { ...shareEdits(id), ...typed }));
}
/** What a share brought goes into the own store with its stamps, before the library changes: should that stop half way, the library is behind the store. Returns what is left to do after. */
function noteLanded(id: string, s: MergeableStore, theirs: crdt.Content, settled: Conflict[] = []) {
  crdt.takeAnswers(s, settled); // first the answers: what one of them chose is nothing to ask about
  crdt.giveWay(s, cellsOf(theirs, id, library.get(id)), lib(library.sharedBase(id)), shareEdits(id));
  crdt.take(s, { crdt: cellsOf(theirs, id, library.get(id), true) }, undefined, { guest: true });
  const held = cellsIn(s), was = library.snapshot();
  must("utopia:crdt", sealRows(held, clashKeys(), opened().shut));
  return () => {
    const base = <T extends object>(x: T) => landedBase(x as Snapshot, id, was, library.snapshot(), held, theirs);
    write("utopia:syncBase", base(ownBase({})));
    if (!waiting || !began.has(waiting)) return;
    began.set(waiting, base(began.get(waiting)!));
    sinceNoted.set(waiting, base(began.get(s)!));
  };
}
/**
 * Without own sync the store is only there for the questions, and no round goes by it. It gets the app exactly as the share has it, stamps and all, in place of what it held: should
 * the own sync begin later, nothing in it is older than the share or passes for an edit made here, and what was typed here and not sent is one, of its own time.
 */
function followShare(id: string, theirs: crdt.Content) {
  if (ownSyncOn() || !inStore(id)) return;
  const { content, shut } = opened(), s = crdt.load(content && withoutApp(content, id, library.get(id)), undefined, identify());
  crdt.take(s, { crdt: cellsOf(theirs, id, library.get(id), true) }, undefined, { guest: true });
  if (content) crdt.toldOwn(s, content);
  const now = slice(crdt.snapshot(s) as Slice, id);
  if (!now.apps?.[id]) return; // (all of it waits for this device's clock)
  must("utopia:crdt", sealRows(s.getMergeableContent() as crdt.Content, clashKeys(), shut));
  return () => write("utopia:syncBase", within(ownBase({}), id, now));
}
/** What a round brought (`part`), with what was typed since it began (`sent` → `mine`) on top: applying it alone would drop that. `landed`: to do once it is applied. With changes here that aren't sent, the own store only hears of what the app shows. */
function joined(id: string, part: Slice, { sent, mine, asked }: { sent: Slice; mine?: Slice; asked: Conflict[] }): { take: Slice; landed?: () => void } {
  const theirs = part.over ? undefined : part.cells?.(), own = theirs ? ownRoad(id) : undefined, landed = !theirs ? undefined : own ? noteLanded(id, own, theirs, part.settled) : followShare(id, theirs), take = part.over ? { ...part, ...untilAsked(part.over, part, asked) } : part;
  if (!mine) return { take, landed };
  if (own) return { take: { ...take, ...slice(crdt.snapshot(own) as Slice, id) }, landed };
  const store = crdt.seed(slice(take, id));
  crdt.edit(store, sent, mine);
  return { take: { ...take, ...(crdt.snapshot(store) as Slice) }, landed };
}
/** What a round of a shared app brought, put into the library, and noted as what the space holds. `sent`: the app as the round took it along. */
/** A round that landed took these along: they are no longer owed. */
export function carried(id: string, part: Slice, { again }: Slice) {
  const had = shareEdits(id), left = Object.entries(had).filter(([k, at]) => again?.[k] !== at);
  if (!part.over && !part.doubt && left.length < Object.keys(had).length) write(`utopia:shareEdits:${id}`, Object.fromEntries(left));
}
const stays = <T extends Slice>(x: T, was: Slice, back: Conflict[]): T => (back.length ? { ...x, ...untilAsked(lib(x), was, back) } : x); // `x` as `was` at the cells `back`
/** The cells put back while a round was out (ADR 0176): it did not take them along, so what it brought does not take their place. */
const backSince = (id: string, { again }: Slice) => Object.entries(shareEdits(id)).filter(([k, at]) => again?.[k] !== at).map(([k]) => { const i = k.indexOf("\0"); return { row: k.slice(0, i), cell: k.slice(i + 1) } as Conflict; });
const typedSince = (mine: Slice, sent: Slice, back: Conflict[]) => back.length > 0 || JSON.stringify(mine) !== JSON.stringify({ ...sent, again: undefined });
const sawBy = (part: Slice) => part.cells && { saw: crdt.sawIn(part.cells()) };
/** A share brought something: open screens reload, and one's own other devices hear of it. */
const brought = () => { changed({ why: "sync" }); if (library.syncConfig()) library.syncSoon(); };
export function landShare(id: string, part: Slice, sent: Slice) {
  if (part.waits || isHeldBack(id)) return keepList(id, part); // not certain yet what this device may still send, or a lock without its key came in meanwhile (431): its copy stays as it is
  const before = JSON.stringify([library.get(id), raw(id)]), mine = slice(library.snapshot(), id);
  // edited while the round was on the network: those edits go on top of what came, or applying it would drop them
  const back = backSince(id, sent);
  const edited = !!part.apps?.[id] && typedSince(mine, sent, back);
  const [asked, clashes] = [part.asked, part.conflicts].map(anew) as [Conflict[], Conflict[]];
  if (part.dropped) keepNew(id, clashes, asked); // the questions first: a stop in between asks again, and loses nothing
  const { take, landed } = joined(id, part, { sent, mine: edited ? mine : undefined, asked }), now = library.apply(within(library.snapshot(), id, stays(take, mine, back)), true); // kept: `take` is both sides put together, what was typed during the round too; two texts for one line are asked
  landed?.();
  landing = { id, part };
  try { if (!part.dropped) keepNew(id, clashes); } finally { landing = undefined; }
  takeAnswers(id, part.settled, sent);
  write(`utopia:shareBase:${id}`, { ...slice(edited ? stays(unseenKept(part, sent, mine), sent, back) : part.over ? part : now, id), members: part.members, head: part.head, ...sawBy(part), ...(part.doubt && { doubt: true }) }); // edited: what the space holds, so the next round sends what was edited meanwhile
  if (JSON.stringify([library.get(id), raw(id)]) !== before) brought(); // someone changed it
  tellUnsent(id, part.asked ? 0 : (part.dropped ?? 0), "read");
  nothingLeft();
}
const moving: Record<string, Promise<unknown>> = {}; // one move of a share at a time: a second one starts from what the first left
/** The note that asks for a choice goes once nothing in its app is left to choose, whoever answered. */
const ASKED = "conflicts:";
function nothingLeft() {
  const notes = library.inbox().filter((n) => n.key?.startsWith(ASKED));
  if (!notes.length) return;
  const open = new Set(library.conflicts().filter((c) => !c.done).map((c) => ASKED + c.app));
  for (const key of new Set(notes.map((n) => n.key!))) if (!open.has(key)) library.dropNotes(key);
}
/** The own store as it is written here: without a managed workspace's apps, noting whether another of the person's devices has them. */
function ownHere(c: crdt.Content, out: Theirs) {
  if (!out.ids.size) return c;
  const keeps = ownStore(c, opened().content, out, BY_APP, managedIds());
  managedIn().forEach((ws) => alsoOn(ws, keeps.on.has(ws)));
  return keeps.c;
}
/** What another round noted in the store while this one waited is this round's too (`late`: its own last edits). */
const takeNoted = (kept: typeof mine) => { made({ times: [...kept.made] }); kept.cells?.forEach((on, at) => { const had = mine.cells?.get(at); mine.cells?.set(at, on === "any" || had === "any" ? "any" : new Set([...(had ?? []), ...on])); }); Object.assign(mine.ws, kept.ws); };
/**
 * An app's newer version keeps its data in another shape, and one of two devices went on in the old one: here (`own`: not sent yet, or just now), or there before the update made here was sent.
 * What was typed in the old shape goes through the update's steps as well, on this device (`renamed` in crdt.ts does it for a renamed field, on any).
 */
function inNewShape(m: MergeableStore, s: MergeableStore, cells: crdt.Unsent[]): Snapshot {
  const now = crdt.snapshot(m) as Snapshot, was = ownBase<Partial<Snapshot>>({}).data ?? {}, own = [...cells, ...(noted.get(s)?.left ?? [])];
  const late = Object.entries(now.data ?? {}).flatMap(([id, d]) => {
    const pkg = now.apps?.[id] as UtopiaPackage | undefined, base = was[id];
    if (!pkg || !base || formOf(d) !== dataVersionOf(pkg) || formOf(base) >= formOf(d)) return [];
    const here = raw(id), last = formOf(here) < formOf(d) ? here : (crdt.formOf(s, id) ?? 0) < formOf(d) ? (crdt.theirsOf(m, id, own) as JsonObject | undefined) : undefined;
    if (!last || JSON.stringify(base) === JSON.stringify(last)) return [];
    const others = crdt.asides(m, id, base, last);
    return stepped(pkg, [base, last, ...others.map((x) => x.data as JsonObject)], ([from, to, ...more]) => crdt.reshaped(m, id, base, last, from!, to!, others.map((x, i) => ({ ...x, data: more[i]! }))));
  });
  if (!late.length) return now;
  late.forEach(made); // not listed as unsent (`typed`): after a power cut before the library has it, that would read as typed and taken back
  library.syncSoon();
  return crdt.snapshot(m) as Snapshot;
}
const formOf = (d: unknown) => (isObj(d) && !isSealed(d) ? Number(d.$version) || 0 : Infinity);
/**
 * `f` of data after the app's update steps. Without the entries a step gives a new id each time: the update made them once already. Not where they fail on it, nor where such an entry holds what the first of `data` has not
 * (typed text a step made an entry of): then all of it stays in its old place, where it is found, and isn't emptied.
 */
function stepped<T>(pkg: UtopiaPackage, data: JsonObject[], f: (to: JsonObject[]) => T): T[] {
  const up = (x: JsonObject) => confirmSynced(new AppRuntime(pkg, undefined, {}, true).migrate(x)) as Record<string, any>, text = JSON.stringify;
  try {
    const all = data.map((x) => {
      const y = up(x), z = up(x), again = text(z), anew: string[] = [];
      const known = (k: string, r: unknown, i: number) => !isObj(r) || typeof r.id !== "string" || again.includes(text(r.id)) || !anew.push(text(Object.entries(r).filter(([n, v]) => text(v) === text(z[k]?.[i]?.[n]))));
      const to = Object.fromEntries(Object.entries(y).map(([k, l]) => [k, Array.isArray(l) ? l.filter((r, i) => known(k, r, i)) : l])) as JsonObject;
      return { to, anew, ok: formOf(to) > formOf(x) && [...text(to).matchAll(/"id":("[^"]*")/g)].every(([, id]) => again.includes(id!)) };
    });
    return all.every(({ ok, anew }) => ok && anew.every((r) => all[0]!.anew.includes(r))) ? [f(all.map((x) => x.to))] : [];
  } catch (e) { log(pkg.utopia.id, "sync", `what was typed before the update stays in its old shape: ${String(e)}`); return []; } // an app that can't run here never stops the round
}
/**
 * What a removal left behind in the store, put where it belongs, as this device's edit. The entries made elsewhere in an app that another one took over here (`migrate`): into that one, once (crdt.under); where others are in it, who may never have seen the old one, each is asked about.
 * An app that is back since this device updated it while another removed it: with all its data. Not where the other put it in anew: there it is empty on purpose. Nothing under a lock is touched.
 */
function carriedOver(m: MergeableStore, before?: crdt.Content, was = crdt.snapshot(m) as Snapshot): Snapshot {
  const alias = read<Record<string, string>>("utopia:alias", {}), mine = ownSnapshot(), of = (id: string, l = mine.locks) => Object.entries(l ?? {}).filter(([k]) => k.split("#")[0] === id);
  const data = was.data ?? {} /* none at all: no app has any */, moves = Object.entries(data).flatMap(([old, late]): Parameters<typeof crdt.under>[1] => {
    let id = old;
    for (let n = 0; n < 9 && !was.apps?.[id] && alias[id]; n++) id = alias[id]!;
    return id === old || !was.apps?.[id] || [late, data[id]].some(isSealed) || [old, id].some((x) => isLocked(x) || of(x, was.locks).length) ? [] : [[old, id, !!(library.shareOf(id) || takeHome(id) || noteAt(`share/${id}`))]];
  }), to = moves.length ? (crdt.under(m, moves, before) as Snapshot).data : {};
  let now = { ...was, data: { ...data, ...Object.fromEntries(moves.map(([, id]) => [id, to[id]!])) } };
  for (const id of Object.keys(was.apps ?? {})) if (!now.data[id] && mine.data[id] && crdt.makerAt(m.getMergeableContent(), '["apps"]', id) === crdt.devId()) now = { ...now, data: { ...now.data, [id]: mine.data[id]! }, locks: { ...now.locks, ...Object.fromEntries(of(id)) } };
  if (JSON.stringify(now.data) === JSON.stringify(data)) return was;
  made(crdt.edit(m, was, now)); // not among the unsent (`typed`): cut off before the app has it, the next start would take it for typed and taken back, and delete it
  library.syncSoon();
  return now;
}
/** What the next round compares with: a lock's record or key that only this device has isn't sent yet, so it goes out then. */
const locksSent = (now: Snapshot, sent: Snapshot["locks"]): Snapshot => (now.locks ? { ...now, locks: Object.fromEntries(Object.entries(now.locks).filter(([r, l]) => (sent?.[r] && (sent[r].w || !l.w)) || asLast(r.split("#")[0]))) } : now);
const crdtCommit = (s: MergeableStore) => {
  startsBack(s);
  const late = mine, cells = identify(), more = noted.get(s); // `late`: with another round in between, this one's last edits were noted there
  new Set(more && [more.kept, late]).forEach(takeNoted);
  const before = waiting && waiting !== s ? ownSnapshot() : undefined;
  const out = notOwn(), { content, shut } = opened(), m = crdt.load(content, undefined, cells), had = new Set([...crdt.open(m).map((c) => c.id!), ...Object.keys(shut)]);
  crdt.take(m, crdt.own(s), undefined, { own: true });
  if (began.has(s)) typed(s, saved(m, withoutManaged(sinceNoted.get(s) ?? began.get(s)!, out))); // what was saved while the round was away goes in, so applying the merge can't undo it
  const merged = carriedOver(m, content, inNewShape(m, s, cells)), wat = read<Wat>("utopia:wat", {});
  crdt.record(m, backUnasked(content, ownBase<Partial<Snapshot>>({}), ownSnapshot(), merged, (id) => isLocked(id) || isSealed(merged.data?.[id]) || `+${id}` in wat || `-${id}` in wat));
  const known = heldShut(m.getMergeableContent(), shut), lost = crdt.open(m).filter((c) => !had.has(c.id!) && !known.has(c.id!) && !out.ids.has(c.app)); // clashes this round found (crdt.ts), and the ones other devices sent
  if (merged.data) merged.data = keepOpen(merged.data, library.snapshot().data); // the store keeps the newest, so the app takes it at the first merge after it is closed with nothing half typed
  crdt.compact(m);
  const left = [...new Map(more?.left.map((x) => [stampOf(x), x])).values()].filter((x) => !more!.gone.has(stampOf(x)));
  noteSent([...cells, ...left]);
  must("utopia:crdt", sealRows(ownHere(m.getMergeableContent() as crdt.Content, out), clashKeys(), shut)); // the store first: if applying stops half way, the next round finds the library behind the store, not the store behind the library
  const plain = library.ids().filter((id) => !isLocked(id)), free = plain.filter(hadLock);
  write("utopia:syncBase", locksSent(withoutManaged(library.apply(withManaged(merged, library.snapshot(), out), false, true), out), merged.locks));
  for (const id of free.filter(isLocked)) library.note({ app: id, title: w("{name} is locked again", { name: library.get(id)?.name ?? id }), body: w("Another of your devices has its lock on. To turn it off, unlock it and turn the lock off once more.") });
  plain.filter(isLocked).forEach(sealArrived);
  noteSent(left, more?.all); // the rest is carried
  sealClashes(); // a lock from another device is known only now
  if (before) sinceNoted.set(waiting!, ownSnapshot());
  if (before) began.set(waiting!, patched(began.get(waiting!), diff(before, ownSnapshot())) as object); // what arrived is not this device's edit: the waiting round must not stamp it as one
  library.lose(lost);
  for (const id of new Set(lost.filter(crdt.whole).map((c) => c.app))) joinShut(id); // open here: at once
  nothingLeft();
};
let lane: Promise<unknown> = Promise.resolve();
/** A round that hasn't ended by then is given up on: a network that never answers must not hold every later sync. */
export const laneLimit = { ms: 5 * 60_000 };
/** `o`, refusing every call once `dead()`: a round given up on that finishes late writes nothing, here or out there. */
const until = <T extends object>(o: T, dead: () => boolean): T => new Proxy(o, { get: (t, k) => {
  const v = Reflect.get(t, k);
  return typeof v !== "function" ? v : (...a: unknown[]) => { if (dead()) throw new UserError("This sync round was given up on"); return v.apply(t, a); };
} });
type Live = <T extends object>(o: T) => T;
const cutOff = (id: string) => unfinished(id) && !isSealed(ownBase<Partial<Snapshot>>({}).data?.[id]);
/** Locks that were cut off and can't be finished (no key, no room) whose app was last synced in the clear: what was typed since would go out readable, so a round leaves these apps out, and says so at its end. */
const waitsShut = () => { const cut = library.ids().filter(cutOff); return new Set(cut.length && allListed() ? cut : []); };
const leaving = () => { const s = crdtStore("goes"), out = waitsShut(); if (out.size) crdt.leaveOut(s, out); return s; };
/** What the round before the lock noted of these apps, and nobody was sent, is still to be noted: stamped when they go out, it is later than all this device has told of itself by then, so nobody counts as having seen it. */
function unnote(cut: Set<string>) {
  const cells = identify(), { content, shut } = opened(), its = (x: crdt.Unsent) => x[0] !== '["locks"]' && cut.has(crdt.cellOf(x[0], x[1])!), base = ownBase<Partial<Snapshot>>({});
  if (!content || !cells.some(its)) return;
  for (const id of cut) {
    const { was, back, edits } = crdt.unnoted(content, cells.filter((x) => its(x) && crdt.cellOf(x[0], x[1]) === id)), old = crdt.snapshot(crdt.load(was)) as Partial<Snapshot>, wat = read<Wat>("utopia:wat", {}), at = (k: string) => (typeof wat[k] === "number" ? { "": wat[k] } : wat[k]);
    write("utopia:wat", { ...wat, [id]: { ...at(id), ...edits }, ...(typeof wat[`~${id}`] !== "number" && { [`~${id}`]: { ...at(`~${id}`), ...back } }) });
    for (const k of ["apps", "data", "grants", "signers"] as const) { const { [id]: _, ...rest } = base[k] ?? {}, x = old[k]?.[id]; Object.assign(base, { [k]: x === undefined ? rest : { ...rest, [id]: x } }); }
  }
  must("utopia:syncBase", base);
  must("utopia:crdt", sealRows(crdt.unnoted(content, cells.filter(its)).was, clashKeys(), shut));
  noteSent(cells.filter((x) => !its(x)));
}
/** `end`: of the round. Before it, only where it isn't known what of such an app nobody was sent: then nothing goes at all. */
const allSealed = (end?: boolean) => {
  const id = library.ids().find(cutOff);
  if (id && (end || !allListed())) throw new UserError("{name} is locked: unlock it first", { name: library.get(id)?.name ?? id });
};
const crdtRound = (f: (s: MergeableStore, live: Live) => Promise<unknown>, solo?: boolean) =>
  (lane = lane.catch(() => undefined).then(async () => {
    const t0 = Date.now(), s = leaving(), cut = waitsShut();
    if (solo) noted.get(s)!.gone.clear(); else noted.get(s)!.all = true;
    waiting = s;
    let dead = false, limit: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([f(s, (o) => until(o, () => dead)), new Promise<never>((_, no) => { limit = setTimeout(() => { dead = true; no(new Error("The network took too long to answer")); }, laneLimit.ms); })]);
      clearTimeout(limit);
      await alone(() => {
        startsBack(s);
        typed(s, saved(s, withoutManaged(sinceNoted.get(s) ?? began.get(s) ?? {}, notOwn()))); // what changed on this device while the round waited on the network (an app installed, an item added) goes in too: applying the merge would drop it
        crdtCommit(s);
        const end = Date.now(), later = (at: number) => at > t0 && at <= end; // the rest is what this round took in
        ls().setItem("utopia:wat", JSON.stringify(Object.fromEntries(Object.entries(read<Wat>("utopia:wat", {})).flatMap(([id, w]): [string, Wat[string]][] => {
          if (cut.has(id.replace(/^[~+-]/, ""))) return [[id, w]];
          if (typeof w === "number") return later(w) || (id[0] === "-" && w > end - crdt.HORIZON) ? [[id, w]] : [];
          const left = Object.entries(w).filter(([, at]) => later(at));
          return left.length ? [[id, Object.fromEntries(left)]] : [];
        }))));
      });
      if (ls().getItem("utopia:heldChanges")) { const h = await import("@utopia/sync/hold"); h.tidyHeld(s); if (!h.heldApps(true).length && library.inbox().some((n) => n.key === "heldChanges")) library.dropNotes("heldChanges"); }
    } finally { clearTimeout(limit); waiting = undefined; }
  }));


/** The key to sign guests' passes with: this device's ring key once its public half is listed among the roots, else the share's own (its owner key is a root too). */
const ringSigner = () => { const k = passSigner(); return k && passRoots().includes(keyOf(k)) ? k : null; };
const pkgParsed = new Map<string, { raw: string; p: UtopiaPackage | null }>();
/** `to`, a copy edited from `from`, laid over what is stored `now`: only what it changed is written, so what changed meanwhile stays (crdt.ts's cell by cell). */
export function onto(now: JsonObject, from: JsonObject, to: JsonObject): JsonObject {
  const s = crdt.seed({ d: now });
  crdt.edit(s, { d: from }, { d: to });
  return (crdt.snapshot(s) as { d?: JsonObject }).d ?? {};
}
/** Two tabs' saves of a locked app as one, while it is open. */
const tabsShut = (id: string, a: Sealed, c: Sealed) => {
  const [x, y] = isShut(id) ? [] : [openVersion(id, a), openVersion(id, c)];
  if (!x || !y) return undefined;
  const { version, asks } = merged(id, y, x, Date.now());
  if (asks.length) { asked.push(...asks); queueMicrotask(() => joinShut(id)); }
  return JSON.stringify(sealVersion(id, version));
};
/** Two tabs saved the same key: an app's data keeps what each changed, the sync store everything both hold. A locked app's is opened for it: shut, the later save stands. */
setJoin((k, now, from, to) => {
  const [a, b, c] = [now, from ?? "{}", to].map((t) => tryParse<unknown>(t, null));
  if (k.startsWith("utopia:data:") && isSealed(a) && isSealed(c)) return tabsShut(k.slice(12), a, c);
  if (k.startsWith("utopia:data:")) return isObj(a) && isObj(b) && isObj(c) && !isSealed(a) && !isSealed(c) ? JSON.stringify(onto(a as JsonObject, b as JsonObject, c as JsonObject)) : undefined;
  if (!(k === "utopia:crdt" || k.startsWith(CLASH(""))) || !a || !c) return undefined;
  const keys = clashKeys(), one = openRows(a, keys), two = openRows(c, keys), m = crdt.load(one.content);
  crdt.take(m, { crdt: two.content });
  return JSON.stringify(sealRows(m.getMergeableContent() as crdt.Content, keys, bothShut(one.shut, two.shut)));
});
/** An open screen's saves. It holds the data as it last saw it: a save after something else changed the app adds its own changes, never its old copy. True when that brought in something the screen does not show: it should reload. (Only the order of the fields differed: no reload. Two open screens of one app made each other reload without end, and what was typed meanwhile was lost.) */
export function screenSave(id: string, write: (d: JsonObject) => boolean | void = (d) => library.save(id, d)) {
  let last = library.data(id);
  return (d: JsonObject) => {
    const now = library.data(id), stale = !!(last ?? now) && JSON.stringify(now ?? {}) !== JSON.stringify(last ?? {});
    const all = stale ? onto(now ?? {}, last ?? {}, d) : d, more = stale && canon(all) !== canon(d);
    if (write(more ? all : d) === false) return false; // refused: `last` stays, so the next save carries this change too
    last = d;
    return more;
  };
}
type Part<K extends FieldName> = {
  /** As it is here; `last` is what was last synced, for what can't be read. Undefined: none, so the field stays out. */
  get(ids: string[], last: () => Partial<Snapshot>): Snapshot[K];
  /** Takes in the merged one, once the apps and their data are in (`apply` does those together). A snapshot from an older Utopia may lack it: keep yours. */
  take?(s: Snapshot, here: string[]): void;
};
const some = <T extends object>(o: T | undefined) => (o && Object.keys(o).length ? o : undefined);
const each = <T,>(ids: string[], f: (id: string) => T | undefined | null | "" | false) => Object.fromEntries(ids.flatMap((id) => { const v = f(id); return v ? [[id, v] as const] : []; })) as Record<string, T>;
const asLast = (id: string) => unfinished(id) || isHeldBack(id); // sent as last synced
/** Apps whose data here stays as it is: a lock that can't be finished yet, or one that came in without a key (row 431), said once a day. `free`: held apps to let go after this round. */
function withoutCut(s: Snapshot, round: boolean): { s: Snapshot; free: string[] } {
  const cut = library.ids().filter(unfinished), held = new Map(library.ids().filter((id) => !cut.includes(id)).flatMap((id) => { const h = holdBack(id, s.data?.[id], s.locks, round); return h ? [[id, h] as const] : []; }));
  const free = [...held].filter(([, h]) => h !== "keep").map(([id]) => id), out = [...cut, ...held.keys()];
  for (const [id, h] of held) if (h === "keep" && round) saidHeld(id);
  for (const id of free) library.keep(id, "Before a sync");
  if (!out.length) return { s, free };
  const locks = Object.fromEntries(Object.entries(s.locks ?? {}).filter(([r]) => { const h = held.get(r.split("#")[0]); return !h || h === "lock"; }));
  return { s: { ...s, data: each(Object.keys(s.data ?? {}), (id) => !out.includes(id) && s.data[id]), locks: { ...locks, ...snapLocks(cut) } }, free };
}
function saidHeld(id: string) {
  const title = w("{name} isn't syncing here", { name: library.get(id)?.name ?? id }), body = w("Another device has it behind a lock that this device has no key for. Your entries here stay readable. To sync it again, join this device with that device's sync code, or turn the lock off there.");
  if (!library.inbox().some((n) => n.key === `held:${id}` && Date.now() - n.at < 864e5)) library.note({ app: id, key: `held:${id}`, title, body });
}
/** The snapshot, field by field (which file carries which: packages/util/snapshot.ts). Taken in this order. */
const PARTS: { [K in FieldName]: Part<K> } = {
  order: { get: (ids) => ids },
  apps: { get: (ids, last) => each(ids, (id) => { const p = library.get(id); return isObj(p) ? p : (lost(`utopia:pkg:${id}`), last().apps?.[id]); }) }, // listed without its file: never a removal, which takes it off the list first
  data: { get: (ids, last) => each(ids, (id) => { const cut = asLast(id), d = raw(id); return isObj(d) && !cut ? d : cut || lost(`utopia:data:${id}`) ? last().data?.[id] : undefined; }) }, // a locked app's sealed, as stored; not sealed yet: as last synced
  grants: { get: (ids) => each(ids, library.granted) },
  signers: { get: (ids) => each(ids, library.signer) },
  locks: { get: (ids, last) => (lost("utopia:locks") ? last().locks : some({ ...each(Object.keys(last().locks ?? {}), (r) => asLast(r.split("#")[0]) && last().locks![r]), ...snapLocks(ids.filter((id) => !asLast(id))) })), take: (s, here) => takeLocks(s.locks, (id) => s.data?.[id] ?? raw(id), here) },
  folders: { // home folders (home.ts), always present: [] says they were all deleted
    get: (_, last) => (lost("utopia:folders") ? (last().folders ?? []) : homeFolders(read("utopia:folders", []))),
    take: (s) => void (Array.isArray(s.folders) && ls().getItem("utopia:homeFrozen") !== "1" && write("utopia:folders", homeFolders(s.folders))), // a frozen Home (home.ts) keeps its layout
  },
  revoked: { get: (_, last) => some(tokens.revoked.broken() ? last().revoked : tokens.revoked.list()), take: (s) => tokens.revoked.take(s.revoked) }, // ADR 0047: withdrawn passes
  push: { get: (_, last) => some(lost("utopia:push") ? last().push : library.push.reg()), take: (s) => library.push.take(s.push) }, // N7: every device's push tokens (the stale pruned on the way out)
  workspaces: { get: (_, last) => some(workspaces.all(last().workspaces)), take: (s) => workspaces.take(s.workspaces) },
  notes: { get: (_, last) => some(lost("utopia:ownNotes") ? last().notes : myNotes()), take: (s) => takeNotes(s.notes) },
  prefs: { // always present: {} says "match the device" on every device
    get: () => Object.fromEntries(PREFS.flatMap((k) => { const v = ls().getItem(k); return v ? [[k, v]] : []; })),
    take: (s) => { if (s.prefs && typeof s.prefs === "object") for (const k of PREFS) { const v = s.prefs[k]; if (typeof v === "string" && v) ls().setItem(k, v); else ls().removeItem(k); } }, // the language you picked on another device (screens follow: library.onSynced)
  },
};
/** Where a question is kept: `at` and `theirs` for one of a managed workspace's app, in that app's own file; else the person's own store. */
const askedIn = (id: string) => {
  const theirs = library.ids().find((a) => ls().getItem(CLASH(a)) !== null && listIn(CLASH(a)).some((c) => c.id === id)), at = theirs ? clashStore(theirs) : undefined, s = at?.s ?? crdtStore();
  return { theirs, at, s, app: theirs ?? crdt.conflicts(s).find((c) => c.id === id)?.app };
};
/** The person's own save, by an app file older than the data: refused. */
const mustFit = (p: UtopiaPackage | null, data: JsonObject) => { if (p && olderThan(p, data)) throw new UserError(noFit(p.name)); };
/** What a shared app's round brought for an app: its file and data fit each other, and what is here (`had`, `d`). A member could shut it for everyone, by the data's number or by an older file. */
const mustFitShared = (pkg: UtopiaPackage, sent: JsonObject | undefined, had: UtopiaPackage | null, d: JsonObject | undefined) => { if (tooNew(pkg, sent, d) || (had && olderThan(pkg, sent ?? d) && !olderThan(had, d))) throw new UserError(noFit(pkg.name)); };
/** Whether the app file here stays while the data that came with `next` is taken: it is the same one, or the copy without a signature on another of the person's own devices (`had`: the one here), where what they typed is theirs all the same. */
function fileStays(next: Signed | undefined, pin: string, had: UtopiaPackage | null, came: JsonObject | undefined, tell: (e: unknown) => void): boolean {
  if (!next) return true;
  try { admit(next, pin); return false; } catch (e) {
    if (!had || next.signature || olderThan(had, came)) throw e;
    tell(e);
    return true;
  }
}
/** An app removed here and brought back on another device: what was switched off here stays off. */
const offAsBefore = (id: string) => { const was = library.trash().find((t) => t.id === id)?.keys; for (const k of appKeys("limits")) { const v = was?.[k]; if (typeof v === "string" && ls().getItem(`utopia:${k}:${id}`) == null) ls().setItem(`utopia:${k}:${id}`, v); } };
/** The app kept here is behind the file that was refused: noted for its screen. */
const noteAhead = (id: string, had: UtopiaPackage, pkg: UtopiaPackage | undefined, signer: boolean) => { const form = pkg?.utopia ? dataVersionOf(pkg) : 0; if (form > dataVersionOf(had)) write(`utopia:ahead:${id}`, { form, signer }); };
const noLongerAhead = (id: string) => { if (ls().getItem(`utopia:ahead:${id}`) != null) ls().removeItem(`utopia:ahead:${id}`); };
/** Whether another device changed this app: its data, or (`same` is false) its file. */
const changedThere = (d: unknown, sent: unknown, same: boolean) => (!!d && !!sent && !sameContent(d, sent)) || !same;
/** Its later requests are above its earlier ones, also when the clock was set back in between. */
function fromHere({ app, owner }: LiveShare) {
  const at = Math.max(Date.now(), read<number>("utopia:askedAt", 0) + 1);
  write("utopia:askedAt", at);
  return { dev: shaHex(`ask/${library.nearId()}/${app}/${owner}`, 32), at };
}
export const library = {
  ids: () => { const l = read<unknown>("utopia:apps", null); return Array.isArray(l) && l.every((i): i is string => typeof i === "string") ? l : lost("utopia:apps") ? installed() : []; }, // a damaged list is rebuilt
  /** An app saved before bundled spec 2 files were compiled on install is still the raw file (its computed values and functions never reach the runtime): compile it once from that same file, keeping its data. */
  get: (id: string): UtopiaPackage | null => {
    // Home's widgets ask for the same 180 KB package ~500 times while they link to each other (channel.ts): parse a stored string once, until the stored string changes (PERF1: 1.4 s of start-up)
    const key = `utopia:pkg:${id}`, raw = (() => { try { return ls().getItem(key); } catch { return null; } })(), hit = pkgParsed.get(key);
    if (raw != null && hit?.raw === raw) return hit.p;
    const p = read<UtopiaPackage | null>(key, null);
    if (!p || (p as { spec?: unknown }).spec !== "2") { if (raw != null) pkgParsed.set(key, { raw, p }); return p; }
    try { const { app, rev: hash } = catalogFile(p); app.utopia.rev = hash; write(key, app); return app; } catch { return p; } // a file that won't compile stays as it was
  },
  all: () => library.ids().map(library.get).filter((p): p is UtopiaPackage => !!p),
  /** Installs or updates. Refuses tampered packages, and updates not signed by the key this device first saw for the app. A changed file keeps the old one and its data in History first (`why` names it; "" when the caller kept already). `own`: it comes from the person's own backup, sync or trash, so an id 2.8.7 still allowed is let in. */
  install(pkg: UtopiaPackage, why = "Before an update", vouched = false, own?: boolean) {
    notOurs(pkg.utopia.id, pkg.name, own);
    if (!appAllowed(pkg.utopia.id) && !library.get(pkg.utopia.id)) throw new UserError("{name} can't be installed: this build allows only the apps it lists", { name: pkg.name });
    if (!library.get(pkg.utopia.id) && library.ids().length >= (limit("maxApps") ?? Infinity)) throw new UserError("This build holds at most {n} apps: remove one first", { n: limit("maxApps") });
    const had = library.get(pkg.utopia.id), signer = admit(pkg as Signed, library.signer(pkg.utopia.id));
    if (had && why && rev(had) !== rev(pkg)) library.keep(pkg.utopia.id, why);
    keepRowLock(pkg.utopia.id, had);
    if (had) pinCreds(pkg.utopia.id, had.utopia.connectors); // a stored sign-in stays bound to where it was made
    else if (!sameAsOneOf(library.trash().map((t) => t.pkg), pkg)) forgetAllowed(pkg.utopia.id); // a different file on a removed app's id (the same file coming back keeps them)
    keepWaiting(pkg, own); // first: with no room for it nothing is installed
    write(`utopia:pkg:${pkg.utopia.id}`, pkg);
    if (JSON.stringify(library.get(pkg.utopia.id)) !== JSON.stringify(pkg)) throw new UserError(had ? "{name} wasn't updated: this device couldn't save it, so the version you have is kept" : "{name} wasn't installed: this device couldn't save it", { name: pkg.name }); // atomic: the file is stored whole before anything else changes
    if (signer) ls().setItem(`utopia:signer:${pkg.utopia.id}`, signer);
    if (had) askAgain(had, pkg);
    (pkg.utopia.replaces ?? []).forEach((old) => migrate(old, pkg, vouched)); // ADR 0093: folded duplicates bring their data along
    if (!library.ids().includes(pkg.utopia.id)) write("utopia:apps", [pkg.utopia.id, ...library.ids()]); // an update keeps its place
    if (!had) tally("create.done");
    changed({ why: "list", id: pkg.utopia.id });
  },
  /** Where a replaced app's id now lives (deep links, widget ids and shares to an old id resolve through this). */
  alias: (id: string): string => read<Record<string, string>>("utopia:alias", {})[id] ?? id,
  signer: (id: string) => ls().getItem(`utopia:signer:${id}`) ?? "",
  /** Its publisher reported the key this app is pinned to stolen: the app stays, with a warning, until a re-signed copy arrives. */
  stolen: (id: string) => stolen(library.signer(id)),
  /** Apps removed lately (`daySeen` ends them), newest first (this device only): the file, its data as stored (a locked app's stays sealed), History and consent. A removal outlives its few seconds of Undo. */
  trash: () => read<Trashed[]>("utopia:trash", []),
  /** This device is on today. On a new day, what was removed goes for good once the device was on for 30 days since, and media files nothing names (mediaStore.ts) after two. */
  daySeen(now = Date.now()) {
    const was = days(), today = newDay(was, localDay(now));
    if (today.day === was?.day) return;
    write("utopia:days", today);
    void sweep(unnamed()).catch(() => undefined);
    const all = library.trash(), gone = all.filter((t) => over(t, 30, today));
    if (gone.length && write("utopia:trash", all.filter((t) => !gone.includes(t)))) letGo(gone);
  },
  /** Puts a removed app back with its data, History and place at the front of the home screen. */
  untrash(at: number) {
    const t = library.trash().find((x) => x.at === at);
    if (!t) throw new UserError("That app isn't kept any more");
    library.bringBack(t);
    write("utopia:trash", library.trash().filter((x) => x.at !== at));
    changed({ why: "sync" });
    library.syncSoon();
  },
  /** Everything `remove` took, as its entry holds it: the one way back, for Recently removed and for Undo. */
  bringBack(held: Trashed) {
    const t = library.trash().find((x) => x.at === held.at && x.id === held.id) ?? held; // the stored entry has the last word, not one an Undo still holds
    if (library.get(t.id)) throw new UserError("An app with that id is installed already");
    try { // stored and read back before the entry, the only other copy, is dropped; the data before the app is listed: cut off there, the app is still only in Recently removed
      waitAgain(t); // first: refused after the app is in, it would be left out, and a second try finds the app there
      if (t.data !== undefined) putData(t.id, t.data, true);
      library.install(t.pkg, "", false, true);
      if (t.history?.length) commit(`utopia:history:${t.id}`, t.history);
      for (const k of appKeys("kept")) { const v = t.keys?.[k]; if (typeof v === "string") ls().setItem(`utopia:${k}:${t.id}`, v); }
      if (!library.ids().includes(t.id)) commit("utopia:apps", [t.id, ...library.ids()]); // install's own write of the list was refused: unlisted, its data would be out of reach
      if (t.lock) unparkLock(t.id, `trash.${t.at}`, t.lock); // its key comes back with it: unlocking works again
    } catch (e) {
      ls().removeItem(`utopia:pkg:${t.id}`); // kept: its entry in Recently removed is still there
      dropData(t.id);
      forget(t.id);
      write("utopia:apps", library.ids().filter((i) => i !== t.id));
      throw e;
    }
    perms.putBack(t.uses ?? []);
    if (stillGranted(t)) grantBack(t); // an entry from before 2.8.8 has no `keys`, so what was switched off is unknown: ask again. Empty means nothing was
    if (t.flows) library.setFlows(t.id, true);
    noteMoved(t.id, true);
  },
  /** Deletes what was kept (the person chose to): it is gone for good. */
  emptyTrash() {
    const gone = library.trash();
    ls().removeItem("utopia:trash");
    letGo(gone);
  },
  /** Removes an app and returns what it took (its entry in Recently removed). */
  remove(id: string, synced?: unknown): Trashed | undefined {
    const was = library.get(id), keep = library.trash();
    if (was) pinCreds(id, was.utopia.connectors); // another file on this id must not inherit the sign-in
    let took: Trashed | undefined;
    if (was) { // the recovery copy first, with its key, stored and read back: if that fails nothing is removed
      let at = Date.now(); // names the entry, so never twice
      while (keep.some((t) => t.at === at)) at++;
      const lock = parkLock(id, `trash.${at}`);
      const keys = each(appKeys("kept"), (k) => ls().getItem(`utopia:${k}:${id}`)), uses = perms.uses().filter((u) => u.app === id);
      took = { id, at, n: days()?.n, pkg: was, data: raw(id), history: library.history(id), granted: library.granted(id), ...(library.flows(id) && { flows: true }), ...(lock && { lock }), keys, ...(uses.length && { uses }) };
      // error-ok: a write to this device fails for lack of room, which is what the person is told
      try { commit("utopia:trash", [took, ...keep.map((t) => narrowed(t, took!))]); } catch {
        dropParked(`trash.${at}`);
        throw new UserError("No room to keep a copy of {name}, so it wasn't removed. Free some space on this device, or delete what is under Settings › Backup › Recently removed apps, then try again", { name: was.name });
      }
    }
    commit("utopia:apps", library.ids().filter((i) => i !== id)); // it leaves the list first: a process that dies below leaves files nobody lists, never an app without its file
    ls().removeItem(`utopia:pkg:${id}`);
    dropData(id);
    forget(id); // its other keys and use log
    emitRemoved(id); // reminders end with their app (native/reminders.ts registers here)
    if (synced !== true) noteMoved(id); // (`forEach(library.remove)` gives a number)
    forgetLock(id); // its key, and its wrap in the next snapshot
    changed({ why: "list", id });
    return took;
  },
  /** Puts an installed app's place (and `data` as stored, `lock` with it) back through apply, as a sync does: no save listeners, so workflows don't take its items for new ones. */
  place(id: string, at: number, data?: JsonObject, lock?: unknown) {
    if (data && !lock) data = asLocked(id, data); // taken before the lock was turned on or off: as the lock is now
    if (data) dropData(id); // so apply doesn't keep what is there (a reset's {}) in History
    const s = library.snapshot(), order = s.order.filter((x) => x !== id);
    order.splice(Math.max(0, at), 0, id);
    library.apply({ ...s, order, data: data ? { ...s.data, [id]: data } : s.data, ...(lock ? { locks: { ...s.locks, [id]: lock as never } } : {}) });
  },
  /** Empties an app's data, kept in History first; returns it as it was stored (a locked app's sealed), for Undo. */
  reset(id: string): JsonObject | undefined {
    const data = raw(id);
    const no = stale(id);
    if (no) throw new UserError(no);
    library.keep(id, "Before Reset data");
    if (data && library.save(id, {}, true) === false) throw notStored(id); // stays stored as {} (read as no data): an absent entry would not reach the other devices
    return data;
  },
  /** A locked app's data while it's open; while it's shut, `{$locked: true}` (applock.ts), never its data. */
  data: (id: string): JsonObject | undefined => {
    const v = view(id, raw(id)) as JsonObject | undefined;
    return v && !Object.keys(v).length ? undefined : v; // {}: the data was reset
  },
  /** Why the app's data may only be read here: it, or a copy a sync brought and this Utopia refused, has a newer form than the app knows. Else undefined. */
  readOnly: (id: string): string | undefined => stale(id, library.data(id)),
  /** Refuses a locked app that isn't open (`… is locked`) and one older than its data (`whole`: a reset or a restore, which replaces all of it); seals a locked app's data. */
  save(id: string, data: JsonObject, whole = false): boolean | void {
    const before = library.data(id), given = data;
    data = distinctData(data, before, crdt.DEVICE_STATE); // the one door every save passes: no list that is merged is stored with an id twice
    if (data !== given) queueMicrotask(() => changed({ why: "sync" })); // open screens read the ids given
    const no = refusal(id, before, data); // only a reader of the share it is in
    if (no) throw no;
    if (before && sameContent(before, data)) return; // nothing changed: no write, no rules, no sync (a sync's reload saves the same data back, its fields in the order the open app has them)
    const only = stale(id, whole ? undefined : before);
    if (only) throw new UserError(only);
    mustFit(whole ? null : library.get(id), data);
    const stored = toStore(id, data, library.get(id)?.name);
    if (lost(`utopia:data:${id}`)) unbase(id);
    if (before && before.$version !== data.$version) library.keep(id, "Before a data update"); // its migrations (runtime.ts) reshaped it
    if (!noteShared(id, before, data) || !putData(id, stored)) return false; // the note first (ADR 0176); refused (the banner says so): nothing was saved, so nothing is told
    noteTyped(id, before, data);
    changed({ why: "save", id, before, after: data });
    tally("record.save");
    library.syncSoon();
  },
  /** The one write door: edits the data as it is now and says when the device refused it (util/libraryPort.ts). */
  change: (id: string, edit: (now: JsonObject) => Partial<JsonObject> | void, start?: () => JsonObject) => changeIn(library, id, edit, start),
  // --- history: the last 5 versions of each app and its data, on this device only (never in a snapshot) ---
  history: (id: string) => read<Kept[]>(`utopia:history:${id}`, []),
  /** Keeps the app file and its data as they are now, before something replaces them. */
  keep(id: string, why: string, data = raw(id)) {
    const pkg = library.get(id), list = library.history(id); // a locked app's data stays sealed here too
    if (!pkg || (list[0] && JSON.stringify([list[0].pkg, list[0].data]) === JSON.stringify([pkg, data]))) return; // nothing to keep, or kept just now
    commit(`utopia:history:${id}`, retain([{ at: Math.max(Date.now(), (list[0]?.at ?? 0) + 1), why, pkg, data }, ...list])); // stored and read back, else the change that follows doesn't happen. `at` names an entry, so never twice
  },
  /** Puts a kept version back: its data, or with `app` its file too (through install, so the publisher pin still applies). What it replaces is kept first, so a restore can be undone. With no pinned publisher another file may be another app: it asks again, like a Replace. */
  restore(id: string, at: number, app = false) {
    const k = library.history(id).find((h) => h.at === at);
    if (!k) throw new UserError("That version isn't kept any more");
    if (app) admit(k.pkg as Signed, library.signer(id)); // refused before anything changes
    const no = stale(id);
    if (no) throw new UserError(no);
    const data = unseal(id, k.data, library.get(id)?.name) as JsonObject | undefined; // kept sealed: opens only while the app is
    library.keep(id, "Before a restore");
    const p = library.get(id), up = !p || dataVersionOf(k.pkg) > dataVersionOf(p); // stopped in between, it is the newer app over the older data, which that one brings up; the other way round it could only be read
    if (app && maybeAnotherKept(id, k.pkg)) { library.revoke(id); forgetAllowed(id); } // before the file lands, so stopped in between it is off
    if (app && up) library.install(k.pkg, "");
    if (library.save(id, data ?? {}, true) === false) throw notStored(id);
    if (app && !up) library.install(k.pkg, "");
  },
  /** Told of every change (`Change`); returns what stops it. */
  onChange: (f: (c: Change) => void) => { const own = (c: Change) => f(c); watching.add(own); return () => void watching.delete(own); },
  /** Only the saves (the workflow engine). */
  onSave: (f: (id: string, before: JsonObject | undefined, after: JsonObject) => void) => library.onChange((c) => { if (c.why === "save") f(c.id, c.before, c.after); }),
  // --- home: what you use, what you pinned, and one inbox for every app's notifications ---
  usage: () => read<Record<string, { n: number; at: number }>>("utopia:usage", {}),
  opened(id: string, now = Date.now()) {
    tally("app.open");
    write("utopia:usage", { ...library.usage(), [id]: { n: (library.usage()[id]?.n ?? 0) + 1, at: now } });
    const day = localDay(now), keep = localDay(now - 90 * 864e5);
    write(`utopia:opens:${id}`, Object.fromEntries(Object.entries({ ...library.opens(id), [day]: (library.opens(id)[day] ?? 0) + 1 }).filter(([d]) => d >= keep)));
  },
  /** On-device usage (L8): how many times an app was opened each day, the last 90 days. Per device, never in a snapshot, a backup or sync; no telemetry, nothing leaves. */
  opens: (id: string) => read<Record<string, number>>(`utopia:opens:${id}`, {}),
  /** Opens and distinct days with an open, over the last `days` days. */
  opensIn(id: string, days: number, now = Date.now()) {
    const from = localDay(now - (days - 1) * 864e5), mine = Object.entries(library.opens(id)).filter(([d]) => d >= from);
    return { opens: mine.reduce((n, [, c]) => n + c, 0), days: mine.length };
  },
  pinned: () => read<string[]>("utopia:pinned", []),
  pin: (id: string) => write("utopia:pinned", library.pinned().includes(id) ? library.pinned().filter((x) => x !== id) : [id, ...library.pinned()]),
  inbox: () => read<Note[]>("utopia:inbox", []).filter((n) => alive(n)),
  /** Drops the notes about one thing (a reminder's key "app/id") that is done or gone. */
  dropNotes: (key: string) => write("utopia:inbox", library.inbox().filter((n) => n.key !== key)),
  /** `at`: when it happened (a reminder missed while Utopia was closed keeps its own time); newest first. */
  note: (n: Omit<Note, "at">, at = Date.now()) => write("utopia:inbox", [{ ...n, at }, ...library.inbox()].sort((x, y) => y.at - x.at).slice(0, 200)),
  clearInbox: () => write("utopia:inbox", []),
  /** Per-app opt-in: may workflows read this app's new items and add items to it? Off until you say so. */
  flows: (id: string) => read<boolean>(`utopia:flows:${id}`, false),
  setFlows: (id: string, on: boolean) => (on ? write(`utopia:flows:${id}`, true) : (unsay(id, ({ flows: _, ...t }) => t), ls().removeItem(`utopia:flows:${id}`))),
  granted: (id: string) => read<boolean>(`utopia:grant:${id}`, false),
  /** Allows all of it, what an update left open too. */
  grant: (id: string) => { settle(id); const kept = write(`utopia:grant:${id}`, true); accessChanged(); return kept; },
  revoke: (id: string) => (unsay(id, ({ keys: { had: _, notnow: __, ...keys } = {}, ...t }) => ({ ...t, keys, granted: false })), ls().removeItem(`utopia:grant:${id}`), settle(id), accessChanged(), release(id)),
  /** What an update asks for that has no answer yet, in an app that runs without it (openAsks.ts). None in an app that isn't allowed: it waits as a whole. */
  openAsks: (id: string) => { const p = library.get(id); return p ? stillOpen(p).things : []; },
  /** Allowed, with nothing open. */
  allowedWhole: (id: string) => library.granted(id) && !library.openAsks(id).length,
  /** `pkg` without what is still open: what it may use right now. Every reader of an app's rights asks here. Not the file: never store, sync, share or compare it. */
  narrow: (pkg: UtopiaPackage): UtopiaPackage => stillOpen(pkg).pkg,
  mayUse: (id: string): UtopiaPackage | null => { const p = library.get(id); return p && library.narrow(p); },
  /**
   * After an update that asks for more: gives the earlier yes back, so the app opens at once, and leaves what is new off until the person is asked.
   * `lost`: its yes went away without the person (startersKept.ts), so an app that was opened here opens with everything off.
   * Only for the very copy built into Utopia (`known`: the build's own files), by its whole content, never by the revision it claims.
   */
  hold: (id: string, known: readonly UtopiaPackage[], lost = false) => {
    const p = library.get(id), had = p && (yesFor(p) ?? (lost && library.usage()[id] && !putBack(id) ? {} : null));
    if (!p || !had || (library.granted(id) && !putBack(id)) || library.stolen(id) || !canWait(had, p.utopia) || !sameAsOneOf(known as Signed[], p as Signed)) return false;
    write(`utopia:had:${id}`, had);
    write(`utopia:grant:${id}`, true);
    accessChanged();
    return true;
  },
  /** A built-in app that a backup put back over the one allowed here: it opens with its data and everything off, whoever made the copy. The earlier yes waits for Utopia's own file (hold). */
  opensOff: (id: string) => {
    const p = library.get(id);
    if (!p || !yesOf(id) || library.granted(id) || library.stolen(id) || !canWait({}, p.utopia)) return;
    write(`utopia:grant:${id}`, true);
    accessChanged();
  },
  /** It was allowed, and waits for an answer about more. */
  waits: (id: string) => !library.granted(id) && read<unknown>(`utopia:had:${id}`, null) !== null,
  /** Whether the update to `next` may be put in by itself: it asks for nothing more, or the app goes on without it (`hold`), or it is waiting for the first yes anyway. */
  canUpdate: (now: UtopiaPackage, next: UtopiaPackage) => {
    const id = now.utopia.id, had = yesOf(id);
    return !asksMore(now.utopia, next.utopia) || (library.granted(id) || had ? canWait(had ?? { ...now.utopia, permissions: permsAsked(now.utopia) as never }, next.utopia) : permsAsked(now.utopia).length > 0 || asksAny(now.utopia));
  },
  /** The yes to one open thing; with the last one the app is allowed as a whole again. */
  allowOne: (id: string, thing: string) => {
    const p = library.get(id), had = read<Partial<UtopiaMeta> | null>(`utopia:had:${id}`, null);
    if (!p || !had || !library.openAsks(id).includes(thing)) return;
    const next = withYes(had, p.utopia, thing);
    if (thing.startsWith("permissions:") && perms.isDenied(id, thing.slice(12))) perms.allow(id, thing.slice(12), true); // the newest word wins over an older switch
    if (openThings(next, p.utopia).length) write(`utopia:had:${id}`, next);
    else settle(id);
    accessChanged();
  },
  /** Open things the person answered with "Not now": not asked again at each tap. */
  saidNo: (id: string) => read<string[]>(`utopia:notnow:${id}`, []),
  sayNo: (id: string, things: string[]) => void write(`utopia:notnow:${id}`, [...new Set([...library.saidNo(id), ...things])]),
  /** What the permission page is drawn from: the file and the question (`only`: about these things). A yes counts only for that. */
  asking: (id: string, only?: string[]) => contentOf(library.get(id) ?? {}) + JSON.stringify(library.addedAsks(id, only)),
  grantShown: (id: string, seen: string) => seen === library.asking(id) && library.grant(id),
  /** What an update asks for that you hadn't allowed (permissions, hosts, other apps' data), or null when it asks for everything anew. */
  addedAsks: (id: string, only?: string[]) => {
    const was = read<Partial<UtopiaMeta> | null>(`utopia:had:${id}`, null), now = library.get(id);
    const all = was && now && (library.granted(id) || !("earlier" in was)) ? extraAsks(was, now.utopia) : null, more = all && only ? onlyThese(all, only) : all;
    return more && Object.values(more).some((l) => l.length) ? more : null;
  },
  /**
   * Locks an app's data behind this device's own check (applock.ts): a new key seals its data and History. Off: after the check,
   * both are opened for good and the key goes. Lost keys can't be helped: say so before turning it on.
   */
  async setLock(id: string, on: boolean): Promise<boolean> {
    const name = library.get(id)?.name ?? id;
    if (on) {
      if (isLocked(id)) return true;
      const synced = !!ls().getItem("utopia:crdt"); // never synced: its fields have no times
      await soloRound(); // what was edited since the last round gets its times: they are sealed in
      const k = await newLock(id, name), hist = library.history(id), d = raw(id), once = (v: JsonObject) => (isSealed(v) ? v : sealWith(id, k, v)); // `once`: a round in between may have sealed it; read after the prompt: a save or a sync can come in while it is up
      try {
        if (d) putData(id, isSealed(d) || !synced ? once(d) : sealNow(id, crdt.known(crdt.load(opened().content), id), d), true);
        if (hist.length) commit(`utopia:history:${id}`, hist.map((h) => (h.data ? { ...h, data: once(h.data) } : h)));
      } catch (e) { // not sealed whole: put the plain copies back and drop the key; if even that fails, the key stays so what is sealed still opens
        try { if (d) putData(id, d, true); if (hist.length) commit(`utopia:history:${id}`, hist); forgetLock(id); } catch { /* keep the key */ }
        throw e;
      }
      sealCopies(id); // only now: the sealed data is written and read back
      await soloRound(); // the sync store still holds the plain rows: a round with no one else takes them out
    } else {
      if (!isLocked(id)) return true;
      if (!(await openToEnd(id, name))) return false;
      const hist = library.history(id), d = raw(id);
      const data = unseal(id, d, name), kept = hist.map((h) => ({ ...h, data: unseal(id, h.data, name) as JsonObject | undefined }));
      try { // plain data written and read back first: only then does the key go
        noteUnderLock(id, d);
        if (data) putData(id, data, true);
        if (hist.length) commit(`utopia:history:${id}`, kept);
      } catch {
        if (d) try { putData(id, d, true); } catch { /* still plain: nothing lost, the lock stays on */ }
        try { commit(`utopia:history:${id}`, hist); } catch { /* same */ }
        throw new UserError("{name} wasn't unlocked: this device couldn't save its data, so the lock stays on", { name });
      }
      forgetLock(id);
    }
    library.syncSoon();
    return true;
  },
  key: () => secret("key"),
  setKey: (k: string) => setSecret("key", k.trim()),
  model: () => ls().getItem("utopia:model") ?? "",
  setModel: (m: string) => ls().setItem("utopia:model", m.trim()),
  /** A server address for AI (OpenRouter, LiteLLM, Ollama…), or `device` for the browser's own model. */
  aiUrl: () => ls().getItem("utopia:ai-url") ?? "",
  setAiUrl: (u: string) => ls().setItem("utopia:ai-url", u.trim()),
  /** The assistant's "One tool" mode (freehand.ts): one sandboxed script tool instead of one per action. Off by default. */
  lean: () => ls().getItem("utopia:lean") === "1",
  setLean: (on: boolean) => ls().setItem("utopia:lean", on ? "1" : ""),
  /** Your AI as set in Settings, or null. */
  ai: () => client(library.key(), library.model(), library.aiUrl()),
  // --- sync: the whole library as one snapshot, merged with your other devices through an encrypted relay ---
  /** Never holds a secret (the secrets decision (ADR 0108)): keys and tokens stay on this device, in secret storage. */
  /** What can't be read goes out as last synced, so no round takes it for a delete and the merge puts it back here. */
  snapshot: (): Snapshot => {
    const ids = library.ids();
    let was: Partial<Snapshot> | undefined;
    const last = () => (was ??= lastSynced() ?? {});
    return Object.fromEntries((Object.keys(PARTS) as FieldName[]).flatMap((k) => { const v = PARTS[k].get(ids, last); return v === undefined ? [] : [[k, v]]; })) as Snapshot;
  },
  /**
   * Takes in a merged snapshot. A changed app passes the link gate (check, signature, the pin here, else the one that came with it);
   * a refused one is skipped and named in the inbox. Consent comes along only for apps that ask for nothing. Returns what this
   * device now holds, the next merge's base: what it declined is neither taken in nor deleted on the other devices. `shared`: it comes from other people. `round`: from the person's own devices.
   */
  apply(s: Snapshot, shared = false, round = false): Snapshot {
    const came = withoutCut(s, round);
    s = came.s;
    const ids = [...new Set([...(s.order ?? []), ...Object.keys(s.apps ?? {})])].filter((id) => s.apps?.[id]);
    const stay: string[] = [], tell = (app: string, title: string, e: unknown) => { // once, not every sync
      const body = (e as Error).message.split("\n")[0].slice(0, 300);
      if (!library.inbox().some((n) => n.app === app && n.title === title && n.body === body)) library.note({ app, title, body });
    };
    library.ids().filter((id) => !ids.includes(id)).forEach((id) => { // removed on another device: remove() keeps each in Recently removed
      if (lost(`utopia:pkg:${id}`)) return void stay.push(id); // its file can't be read and there is no copy to restore from: it stays, data too
      const name = library.get(id)?.name ?? id;
      try { library.remove(id, true); } catch (e) { // no room for the recovery copy: it stays and is tried again, the rest of the sync goes on // kept: remove() puts it in Recently removed first, or refuses (test/dataloss/fullstore.test.ts)
        stay.push(id);
        saveFailed(e);
        tell(id, w("{name} wasn't removed here", { name }), e);
      }
    });
    const took = ids.filter((id) => {
      const pkg = s.apps[id], had = library.get(id), d = raw(id), pinned = library.signer(id), came = landed(id, s.data?.[id]) as JsonObject | undefined;
      let same = false, signer = true; // `signer`: what is refused is where it comes from, not something this version doesn't know
      try {
        if (pkg?.utopia?.id !== id) throw new UserError("it came under another app's id");
        if (shared) mustFitShared(pkg, s.data?.[id], had, d);
        same = !!had && rev(had) === rev(pkg);
        signer = false;
        const next = same ? undefined : parsePackage(pkg, false, true) as Signed;
        signer = true;
        same = fileStays(next, pinned || s.signers?.[id] || "", round ? had : null, came, (e) => tell(id, `Sync skipped ${pkg.name}`, e)); // throws: broken, tampered, or another publisher
        if (had && changedThere(d, came, same)) library.keep(id, "Before a sync"); // another device changed it
        if (!same) library.install(pkg, "", false, !shared); // pins its signer; asks again if it asks for more
        if (!had) offAsBefore(id);
      } catch (e) {
        if (had && round) noteAhead(id, had, pkg, signer);
        tell(id, `Sync skipped ${typeof pkg?.name === "string" ? pkg.name : id}`, e);
        return !!had; // yours stays as it was, data too
      }
      if (round) noLongerAhead(id);
      if (had && !same && !pinned) maybeAnother(id, pkg);
      const now = library.get(id)!;
      if (came) putData(id, came);
      if (s.grants?.[id] && !now.utopia.permissions?.length && !asksAny(now.utopia)) library.grant(id); // an app that asks for something asks on each device
      return true;
    });
    const here = [...took, ...stay.filter((id) => !took.includes(id))];
    write("utopia:apps", here);
    for (const p of Object.values(PARTS) as Part<FieldName>[]) p.take?.(s, here);
    const after = library.snapshot(); // taken while a held app still counts as last synced
    for (const id of came.free) { letHeld(id); library.dropNotes(`held:${id}`); }
    return after;
  },
  // --- push from outside (N7): each device's Expo push token, kept in the synced snapshot so the always-on runner (packages/runner/*)
  //     learns every token and can reach a closed phone. End-to-end encrypted like the rest; the relay never sees a token. ---
  push: {
    /** The registry, stale tokens (90 days unseen) pruned, so an old phone's token stops being pushed to and eventually syncs away. */
    reg: (): Record<string, { platform: string; at: number }> => {
      const all = read<Record<string, { platform: string; at: number }>>("utopia:push", {}), cut = Date.now() - 90 * 864e5;
      return Object.fromEntries(Object.entries(all).filter(([, v]) => v && typeof v.at === "number" && v.at >= cut));
    },
    /** Every registered token (what the runner pushes to). */
    tokens: () => Object.keys(library.push.reg()),
    /** This device's Expo push token, registered or refreshed; `at` lets the oldest prune. Syncs to the other devices and the runner. */
    remember: (token: string, platform: string) => {
      if (!token) return;
      write("utopia:push", { ...library.push.reg(), [token]: { platform, at: Date.now() } });
      library.syncSoon();
    },
    /** Drops a token (Expo said it's gone, or this device turned push off): the next sync forgets it on the other devices too. */
    forget: (token: string) => {
      const reg = library.push.reg();
      if (!(token in reg)) return;
      delete reg[token];
      write("utopia:push", reg);
      library.syncSoon();
    },
    /** Takes in the merged registry from a sync (pruned); an older snapshot without one leaves ours untouched. */
    take: (reg: Record<string, { platform: string; at: number }> | undefined) => {
      if (!reg) return;
      const cut = Date.now() - 90 * 864e5;
      write("utopia:push", Object.fromEntries(Object.entries(reg).filter(([, v]) => v && typeof v.at === "number" && v.at >= cut)));
    },
  },
  /** Values that lost a sync clash (newest first), kept 90 days. */
  /** Sync on: where to (a relay URL, "nostr" for the public Nostr relays, "google" for your Google account) and your code. Null while off; the code stays (vaultCode). */
  syncConfig: (): { relay: string; code: string } | null => { const c = syncSecret(); return c?.relay && c.code ? c : null; },
  /** Off (null) keeps your code: it is who you are on every device (docs/design/everywhere.md). A new code starts a fresh merge. */
  setSync: (c: { relay: string; code: string } | null, keep = false) => { // `keep`: what is typed from here on counts as an edit (startOver.ts)
    if (c && c.code !== syncSecret()?.code) {
      mayTakeCode(c.code);
      if (ls().getItem("utopia:crdt")) crdtCommit(crdtStore()); // what was changed since the last round is noted as an edit first; without a base nothing counts as one
      if (keep) ls().setItem("utopia:syncBase", JSON.stringify(library.snapshot())); else ls().removeItem("utopia:syncBase"); // before the code: a stop in between leaves a base that is true under the old one too, and under the new one the locks, wrapped anew, still go out
    }
    setSecret("sync", JSON.stringify(c ?? { relay: "", code: library.vaultCode() }));
  },
  /** Your sync code, made on first use: the key your secrets travel under, whether sync is on or not. */
  vaultCode: (): string => { const c = syncSecret(); if (c?.code) return c.code; secret("sync", true); const code = newCode(); setSecret("sync", JSON.stringify({ relay: "", code })); return code; },
  syncedAt: () => read<number>("utopia:syncAt", 0),
  /**
   * Where this data is (syncStatus.ts): saved on this device, uploaded, waiting, or conflicted; for one app, or for all of them (the apps and their data:
   * settings and secrets travel too but aren't counted). `pending` is how many cells a sync would still send.
   */
  dataState(id?: string, at: { snap: Snapshot; base: Snapshot; found: Conflict[] } = { snap: library.snapshot(), base: read<Snapshot>("utopia:syncBase", {} as Snapshot), found: library.conflicts() }) {
    const part = (s: Snapshot) => (id ? status.only(s, id) : { apps: s.apps, data: s.data });
    const pending = status.changes(part(at.snap), part(at.base)), conflicts = at.found.filter((c) => !c.done && (!id || c.app === id)).length;
    return { ...status.stateOf({ on: !!library.syncConfig() || !!library.folderAt(), pending, conflicts, diag: status.diag() }), pending, conflicts };
  },
  /** `syncState` for every app and overall, reading the library once. */
  dataStates() {
    const at = { snap: library.snapshot(), base: read<Snapshot>("utopia:syncBase", {} as Snapshot), found: library.conflicts() };
    return { all: library.dataState(undefined, at), apps: Object.fromEntries(library.ids().map((id) => [id, library.dataState(id, at)])) };
  },
  /** Can the relay be reached at all (its /health), apart from whether a sync worked? Null when this sync has no relay address (Nostr, Google, a folder). */
  async probe(): Promise<{ up: boolean; ms: number } | null> {
    const c = library.syncConfig();
    if (!c || !/^https?:\/\//.test(c.relay)) return null;
    const t0 = Date.now(), up = await fetch(`${c.relay.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false), r = { up, ms: Date.now() - t0 };
    status.note({ probe: r });
    return r;
  },
  /** How much of the relay's per-write limit the synced data takes (set by the last relay round), if the relay said. */
  relayFill: () => read<{ used: number; limit: number } | null>("utopia:syncSize", null),
  folderAt: () => read<number>("utopia:folderAt", 0),
  /** The order sync tries its routes (routes.ts): nearby, a known address, your relay, Nostr, your folder. A setting; the first that works ends the round. */
  routes: (): Route[] => { const r = routeList(read<unknown>("utopia:syncRoutes", null)); return library.syncConfig()?.relay === "nostr" && !r.includes("nostr") ? [...r, "nostr"] : r; }, // chosen Nostr relay: its route is on
  /** Saves the order ("" back to the default). Nostr as a fallback to your own relay needs it named here: it is public. */
  setRoutes: (v: string) => (v.trim() ? write("utopia:syncRoutes", routeList(v)) : ls().removeItem("utopia:syncRoutes")),
  /** Which route last carried a sync, for Storage's status. */
  syncedVia: () => read<string>("utopia:syncVia", ""),
  /** The last address each of your devices was reached at (LAN or Tailscale), for the "peers" route; `manual` ones you typed. This device only: an address means nothing on another. */
  peers: {
    addrs: () => read<Record<string, { addr: string; at: number }>>("utopia:peerAddrs", {}),
    remember: (peer: string, addr: string) => {
      if (!addr || library.peers.addrs()[peer]?.addr === addr) return;
      const all = { ...library.peers.addrs(), [peer]: { addr, at: Date.now() } };
      write("utopia:peerAddrs", Object.fromEntries(Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, 20)));
    },
    manual: () => read<string[]>("utopia:peerManual", []),
    setManual: (list: string[]) => write("utopia:peerManual", list.map((x) => x.trim()).filter((x) => /^[\w.[\]:-]+$/.test(x)).slice(0, 10)),
    /** Every address to try: the ones you typed, then the last seen, newest first. */
    all: () => [...new Set([...library.peers.manual(), ...Object.values(library.peers.addrs()).sort((a, b) => b.at - a.at).map((x) => x.addr)])],
  },
  /** nearbyHere.ts says how to reach devices on this Wi-Fi, and at known addresses, while it runs. */
  setDials: (d: { near?: () => Promise<boolean>; peers?: (addrs: string[]) => Promise<boolean> }) => void ((dials.near = d.near), (dials.peers = d.peers)),
  /** Every route in the order you set, until one works (routes.ts); the three-way merge is the same on each. */
  async sync(ask = false): Promise<boolean> {
    try {
      const c = library.syncConfig(), explicit = ls().getItem("utopia:syncRoutes") !== null, lap = <T,>(f: () => Promise<T>) => Promise.race([f(), new Promise<T>((_, no) => setTimeout(() => no(new Error("took too long")), 20_000))]);
      const { via, error } = await climb(library.routes(), {
        nearby: () => (dials.near && c ? lap(dials.near) : undefined),
        peers: () => (dials.peers && c && library.peers.all().length ? lap(() => dials.peers!(library.peers.all())) : undefined),
        relay: () => (c && c.relay !== "nostr" ? library.syncRelay(ask) : undefined),
        nostr: () => (c && (c.relay === "nostr" || explicit) ? library.syncRelay(ask, "nostr") : undefined),
        folder: () => library.syncFolder(ask),
      }, (r, e) => log("", "sync", `${r}: ${e instanceof Error ? e.message : "failed"}`));
      if (!lockedByOwn()) await withOwners(() => everyShare(ask));
      if (via) { write("utopia:syncVia", via); status.note({ ok: { via } }); changed({ why: "sync" }); }
      if (!via && error) throw error;
      return !!via;
    } catch (e) {
      log("", "sync", e instanceof Error ? e.message : "sync failed");
      status.note({ err: e });
      throw e;
    }
  },
  /** The last folder round ended because somebody kept changing a file. */
  folderBusy: false,
  async syncFolder(ask = false): Promise<boolean> {
    library.folderBusy = false;
    notHeld();
    const s = await homeStore(await openFolder(ask), library.vaultCode());
    if (!s) return false;
    allSealed();
    // media files first, then the data naming them; never a download here (playable fetches on first use)
    const stuck = await putFiles(s, namedOwn(waitsShut()), kept.get);
    if (stuck.length) log("", "sync", `${stuck.length} media file(s) didn't reach the folder. Trying again next sync`);
    if (!(await crdtRound((store, live) => syncFolder(live(s), store, read("utopia:syncBase", null), (of) => ({ ...clashKeys(of), stays: saidHeld }))).then(() => true, (e) => { if (e instanceof Busy) return !(library.folderBusy = true); throw e; }))) return false; // nothing counts as synced: the next round goes on
    // a media file named at the last round and by no data now (its item or app removed, here or on another device) leaves the folder
    write("utopia:files", await tidy(read<string[]>("utopia:files", []), (n) => s.remove(n)));
    write("utopia:folderAt", Date.now());
    allSealed(true);
    return true;
  },
  /** `via`: another route's address for this round (the public Nostr relays as a fallback), with the same code. */
  async syncRelay(ask = false, via?: string): Promise<boolean> {
    const c0 = library.syncConfig(), c = c0 && via ? { ...c0, relay: via } : c0, io = c?.relay === "google" ? await googleIo(ask) : c?.relay;
    if (!c || !io) return false; // your Google account without a token yet: a tap signs in again
    allSealed();
    await ownOrders(c, () => follow(c, deviceName())); // orders between your own devices come before anything is sent or taken (ADR 0172). device keys (devicekeys.ts): a no-op until this group turns them on
    // media files first, sealed, to the storage you picked (blobs.ts); the relay carries only the data naming them
    const home = await blobHome(ask), bk = blobKey(library.nearSpace()!.key); // the content key with device keys on, else the code's (ADR 0123)
    if (home) {
      const { stuck, big } = await putBlobs(home, bk, namedOwn(waitsShut()), kept.get, library.mediaKeys());
      if (stuck.length) log("", "sync", `${stuck.length} file(s) didn't reach ${home.name}. Trying again next sync`);
      if (big.length) log("", "sync", `${big.length} file(s) are over 2 GB and stay on this device`);
    }
    const s2 = space2(c.code), seen = `utopia:syncRev:${s2.id}@${c.relay}`; // per relay: moving to a new relay starts its count afresh
    const at = isNostr(c.relay) ? nostrIo(c.relay, s2) : typeof io === "string" ? httpIo(io, s2.id) : io; // built after `follow`, so a Nostr address is the current key's; as an object, so the lane can cut it off
    await crdtRound((store, live) => syncCrdt(live(at), s2, store, live({
      get: () => read<number>(seen, 0), set: (n: number) => write(seen, Math.max(n, read<number>(seen, 0))), // highest revision seen: never accept lower
      had: () => read<number>("utopia:syncAt", 0) > 0, // a round has finished on this device: it may rebuild a space nobody can read (sync.ts)
      size: (used: number, limit: number) => write("utopia:syncSize", { used, limit }), // the relay's own count, for Settings › Storage's warning before a write would be refused
    }))).catch(async (e) => { // the list is asked for every ten minutes only: another device may have turned device keys on since, and left nothing readable under the code
      if (info(c).status === "off") { await askList(c, deviceName()); await follow(c, deviceName()); }
      throw e;
    });
    if (home) write("utopia:blobs", await tidy(read<string[]>("utopia:blobs", []), (n) => dropBlob(home, bk, library.mediaKeys(), n)));
    write("utopia:syncAt", Date.now());
    await retireOld(c);
    library.ids().forEach((id) => { const d = library.data(id); if (d && BACKUP_KEY in d && !library.readOnly(id)) library.save(id, confirmSynced(d as never) as JsonObject); }); // ADR 0066: a finished sync ends the kept copy of data from before a migration
    allSealed(true);
    return true;
  },
  // --- your devices nearby (nearbyHere.ts): straight to each other over the local network, no relay ---
  /** Find my devices nearby: on by default on phones, off elsewhere until switched on. */
  nearbyOn: () => read<boolean>("utopia:nearby", Platform.OS !== "web"),
  setNearby: (on: boolean) => write("utopia:nearby", on),
  /** This device's id for its nearby devices: random, only ever sent sealed. */
  nearId: () => read<string>("utopia:nearId", "") || (write("utopia:nearId", bytesToHex(randomBytes(8))), read<string>("utopia:nearId", "")),
  nearSpace: () => { // with device keys the nearby devices share the content space too
    const c = library.syncConfig();
    if (!c) return null;
    notHeld();
    stopped(c.code); // throws while this device may send nothing (ADR 0168)
    allSealed();
    return applyKeys(c.code) ? space2(c.code) : space(c.code);
  },
  /** The keys a media file may be sealed under, to try in turn: every content key this device knows, current first, then the code's. */
  mediaKeys: (): Uint8Array[] => { const c = library.syncConfig(); return c ? [...fileSpaces(c.code), space(c.code).key].map(blobKey) : []; },
  /** One round with another of your devices over the local network. Its own base per device, so the relay's base stays as it was. */
  async syncNear(io: Io, _peer: string): Promise<void> {
    const s = library.nearSpace(), c = library.syncConfig();
    if (!c || !s) return;
    const put: Io["put"] = async (...a) => (notHeld(), stopped(c.code), io.put(...a)); // a removal may be heard of while the other device answers
    await crdtRound((store, live) => syncCrdt(live({ ...io, put }), s, store));
    write("utopia:nearAt", Date.now());
    changed({ why: "sync" });
    allSealed(true);
  },
  /** This device's content for a device that connected to it, and what that device sent back (merged in, applied, kept). */
  nearWire: () => crdt.wire(leaving()),
  nearTake(theirs: unknown, live = false, onto?: crdt.Content) { // `live`: that device is on the line (one with an older Utopia is refused); without, content a person chose to take (hold.ts)
    if (live) crdt.late(theirs, true);
    const s = crdtStore("went");
    crdt.take(s, theirs, undefined, { onto, chosen: !live });
    crdtCommit(s);
    write("utopia:nearAt", Date.now());
    changed({ why: "sync" });
  },
  /** Changes two devices made to the same thing (the newer one stands, the other is kept here with it until someone settles it; a locked app's versions stay sealed). It lives in the synced store: every device lists the same. */
  conflicts: (): Conflict[] => shownClashes(library.allConflicts()),
  /** Every one as it is kept, for what must not miss any (the media files they name); a managed workspace's apps have theirs in files of their own. */
  allConflicts: (): Conflict[] => [...listIn("utopia:crdt"), ...library.ids().filter((id) => ls().getItem(CLASH(id)) !== null).flatMap((id) => listIn(CLASH(id)))],
  /** Versions that were set aside rather than merged (a backup's, at cells you also have): kept as open conflicts, like any other. */
  keepBoth(found: Conflict[]) {
    if (!found.length) return;
    const { ids } = notOwn(), own = found.filter((c) => !ids.has(c.app)), rest = found.filter((c) => ids.has(c.app));
    for (const app of new Set(rest.map((c) => c.app))) { const at = clashStore(app); crdt.record(at.s, rest.filter((c) => c.app === app)); at.keep(); joinShut(app); }
    if (own.length) { const s = crdtStore(); crdt.record(s, own); crdtCommit(s); }
    library.lose(rest); // (crdtCommit says the person's own in the inbox)
  },
  /** Before an app of a managed workspace is erased: its questions leave the person's own store, for the app's own file, which goes with it. */
  putAside: (app: string) => putAside(new Set([app])),
  /** An open question with the text that is in use now, which may be newer than the question. */
  asked: (c: Conflict): Conflict => (library.data(c.app) ? crdt.asNow(c, crdt.flatten({ data: { [c.app]: library.data(c.app) } })) : c),
  /** Settles a conflict (conflicts.ts says how a person picks), a synced edit like any other; `unresolve` takes it back. Several fields of one app without a lock: written at once, so History gets one entry, not one for each. */
  settle(one: string | string[], how: "keep" | "other" | "merge" | "undo", merged?: unknown) {
    const ids = [one].flat(), id = ids[0]!, { theirs, at, s, app } = askedIn(id);
    if (app && !mayOpen(app)) throw new UserError("{name} is closed on this device", { name: library.get(app)?.name ?? app }); // nobody here can see what they would choose
    const no = app && refusal(app, undefined, { answer: true }); // an answer changes the app: not for someone who only reads the share it is in
    if (no) throw no;
    if (crdt.conflicts(s).some((c) => ids.includes(c.id!) && noneHere(c))) throw new UserError("That conflict is gone");
    const over = how === "undo" ? undefined : crdt.conflicts(s).find((c) => c.id === id && overOff(c) && library.data(c.app));
    if (over) { settleOver(s, over, how as "keep", merged); if (at) at.keep(); else crdtCommit(s); } else if (app && isLocked(app)) settleShut(app, id, how, merged, !!at);
    else {
      const forms = ids.map((x) => answering(app, x, s)), shown = library.snapshot();
      ids.forEach(how === "undo" ? (x) => crdt.unresolve(s, x) : (x) => crdt.resolve(s, x, how, merged, undefined, shown));
      if (at) { library.apply(within(library.snapshot(), theirs!, crdt.snapshot(s) as Slice), true); at.keep(); } else crdtCommit(s); // the answer first: a stop in between asks again
      forms.forEach((f) => f());
    }
    changed({ why: "sync" });
    library.syncSoon();
  },
  /** Tells the inbox about changes two devices made to the same thing (`crdtCommit` has put both versions in the store): where, never what for a locked app. */
  lose(found: Conflict[]) {
    const fresh = found.filter((c) => !nobodyTyped(c));
    for (const app of new Set(fresh.map((c) => c.app))) {
      const these = fresh.filter((c) => c.app === app), name = library.get(app)?.name ?? app, waits = these.every(crdt.whole);
      if (waits && !isShut(app)) continue; // open here: put together already
      if (these.some((c) => c.keepBy === "else")) { library.note({ app, key: ASKED + app, title: w("Somebody else changed the same thing in {name}", { name }), body: w("Theirs is in the app now. Yours is kept: open Conflicts to see or copy it.") }); continue; }
      const where = [...new Set(these.map((c) => c.path.split("/").pop()))].slice(0, 5).join(", "); // field names: a path holds row ids
      const body = waits ? w("It's locked. What each device changed is put together when you unlock it.") : isLocked(app) ? w("Both versions are kept. Open Conflicts to choose.") : w("Both versions are kept. Open Conflicts to choose. Changed: {where}", { where });
      library.note({ app, key: ASKED + app, title: w("Two devices changed {name}", { name }), body: body.slice(0, 300) });
    }
  },
  nearAt: () => read<number>("utopia:nearAt", 0),
  // --- shared apps (shared.ts): one app's data on its own share code, merged with the people you share it with ---
  shares: (): Record<string, LiveShare> => { try { return JSON.parse(secret("share")) ?? {}; } catch { return {}; } },
  shareOf: (id: string): LiveShare | null => library.shares()[id] ?? null,
  setShare(id: string, c: LiveShare | null) {
    const { [id]: had, ...rest } = library.shares(), all = c ? { ...rest, [id]: c } : rest;
    setSecret("share", Object.keys(all).length ? JSON.stringify(all) : "");
    if (had && had.code !== c?.code) forgetSpaces();
    if (!c) ["shareBase", "shareOut", "shareAsks", "shareHeard", "shareWas", "shareSeen", "shareTold", "shareEdits"].forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
    if (isIndex(id) && (c?.no ?? 0) > (had?.no ?? 0)) spoke(id.slice(3)); // here, for an open app reads the owner's word too, every 20 seconds and mostly first
  },
  sharedBase: (id: string): Slice => {
    const base = read<Slice>(`utopia:shareBase:${id}`, {}), d = base.data?.[id];
    if (!isSealed(d)) return d ? { ...base, data: offScreen(base.data!, id, library.get(id)) } : base; // (a base from before kept the screen too: left out on both sides, it is no deletion) sealed: the app was locked (applock.ts sealCopies)
    try { return { ...base, data: offScreen({ [id]: unseal(id, d) as JsonObject }, id, library.get(id)) }; } catch { return base; }
  },
  /** The share has reached its relay at least once: before that its link opens nothing. */
  shareSent: (id: string) => !!read<Slice>(`utopia:shareBase:${id}`, {}).apps?.[id],
  /** Devices asking the owner to add them (owner's device only). */
  shareAsks: (id: string) => read<Asks>(`utopia:shareAsks:${id}`, {}),
  /** Starts sharing an app on a relay: you own it. Returns the share; its link goes to the people you choose. */
  async share(id: string, relay: string, name = whoAmI()): Promise<LiveShare> {
    mayGrow(id);
    staysIn(id, library.get(id)?.name);
    if (isLocked(id)) throw new UserError("A locked app's data is sealed to this device: unlock it to share it");
    const c = { ...newShare(relay, id), name: name.trim() || whoAmI() };
    library.setShare(id, c);
    didShare(id, c.owner);
    await library.syncShared(id);
    return c;
  },
  /** Joins from a share link; brings the app if this device hasn't got it. When it has, `mine` says what happens to yours: kept as a copy ("aside"), or merged into the share ("merge": the games' own score and room files). Without it, `SameApp`. */
  async join(text: string, name = whoAmI(), mine?: "aside" | "merge"): Promise<LiveShare> {
    const link = joinShare(text), c = { ...link, name: name.trim() || whoAmI() };
    mayGrow(c.app);
    const returns = backIn(text, c.app);
    if (!returns) staysIn(c.app, library.get(c.app)?.name); // yours merged into it, or kept as a copy, would leave the workspace
    if (library.shareOf(c.app)) throw new UserError("You already share this app: leave first to join another share of it");
    notOurs(c.app, c.app); // before the share is noted here
    const have = library.get(c.app);
    if (have && !mine && !returns) throw new SameApp(text, c.app, have.name);
    const back = have && mine === "aside" ? setAside(c.app) : undefined;
    library.setShare(c.app, Object.assign(c, { from: fromHere(link) })); // only now: a refused join writes nothing
    let asked = false; // the page was left, or the network went, as the ask was on its way: the relay may have it, so this device stays the one that asked
    await library.syncShared(c.app).catch((e) => { asked = unheard.has(c.me); if (!asked) throw e; })
      .then(() => { if (asked) return; if (!library.shareOf(c.app)) throw new UserError("This link has ended. Ask for a new one"); if (back && !c.ask && !library.get(c.app)) throw new UserError("That share has nothing in it yet: ask its owner to open the app, then try again"); })
      .catch((e) => { library.setShare(c.app, null); back?.(); throw e; });
    return c;
  },
  /**
   * One round for a shared app (on its own: an open shared app polls it); `leave` asks the owner to take you out. `members` (owner)
   * is the new roster to sign. A closed share (or your removal) ends it here, your copy stays; a move to a new code is followed.
   */
  async syncShared(id: string, leave = false, members?: Members): Promise<boolean> {
    const c = ownShare(id), home = c ? undefined : takeHome(id);
    notHeld();
    named();
    if (ending(id, home)) return false;
    if (home) return appRound(id, home);
    if (!c || takenOff(id)) return false; // had it and removed it here: sending its absence would delete it for everyone
    const rests = resting(id, library.get(id)?.name);
    if (rests) throw rests;
    if (waits(id, c, leave)) return true;
    const again = c.role === "owner" && tellAgain(id), s = c.code ? space(c.code) : undefined, seen = `utopia:syncRev:${s?.id}@${c.relay}`; // no code yet: it asked to join and waits for the owner
    let part: Slice;
    const began = rounds, code = c.code, had = { ...c }, so = reading(id, seen, () => c.role === "owner" && !!library.sharedBase(id).apps?.[id]); // only the owner's device puts back a copy the relays lost: it knows whether the share moved
    const sent = taking(id);
    try {
      part = await underWay(id, askShare(id, c, s, sent, so, { leave, members, again }));
    } catch (e) {
      const why = whyNot(id, c, e);
      if (why) throw why;
      if (library.shareOf(id)?.code !== code) return false; // moved or left here meanwhile: what closed is the old one
      if (await stillGoing(id)) return true;
      await endShare(id, (e as Closed).removed);
      return false;
    }
    if (library.shareOf(id)?.code !== code || (sent.apps?.[id] && !library.get(id))) return false; // left, moved or removed here meanwhile: this answer is for what was, and writing it down would read as "deleted" to everyone
    // Two rounds can overlap (the open app asks every 20 s, and each approval runs one). One that ends after a round which read a later copy brings nothing: its
    // list of people and of who is asking would replace what that one kept
    const at = so.at(), at0 = s?.id ?? "", last = ended[at0];
    if (c.code === code && last && last.n > began && at < last.at) return true;
    ended[at0] = { at, n: ++rounds };
    landRound(id, c, had, part, sent, so);
    if (again) toldNow(id);
    if (!leave) await hearOthers(id, part).catch((e) => log(id, "sync", (e as Error).message)); // the round itself is done
    return true;
  },
  /** A guest's way into `run`: who it is, the pass the owner made for it, and the session it is for (null until let in). */
  guest(id: string) {
    const c = library.shareOf(id), token = c && passOf(library.sharedBase(id), c);
    return c && token ? { caller: { kind: "guest" as const, id: keyOf(c.key) }, token, session: sessionId(c) } : null;
  },
  /** Leaves a shared app; its data stays here. The owner leaving closes the share for everyone. */
  async leave(id: string) {
    await heardFirst(id);
    const c = library.shareOf(id);
    if (!c) return;
    if (c.role === "owner") await close(c);
    else { await overtaken(() => library.syncShared(id, true)); leftHere(id, c); }
    library.setShare(id, null);
  },
  /** Owner: adds a device that asked (or changes a member's role); it can change the data once it's an editor. `kept`: its request as written down when the owner compared its number, for a newer one of the same device may have replaced it on the list. */
  admit: (id: string, who: string, role: Exclude<Role, "owner">, kept?: Asks[string]) => overtaken(async () => {
    const had = library.sharedBase(id).members?.[who], ask = library.shareAsks(id)[who] ?? kept, was = had ?? ask, key = was?.key, name = was?.name;
    if (!key) throw new UserError("That device hasn't asked to join");
    const already = !!had, inv = already ? undefined : ask?.inv;
    mayGrow(id, already);
    const back = inv ? spend(inv) : undefined; // an invite that was made for one person lets one person in
    await library.syncShared(id, false, { ...library.sharedBase(id).members, [who]: { ...had, role, key, ...(name && { name }) } }).catch((e) => { back?.(); throw e; }); // still the stand-in, and a lock that is on its way keeps its name on the list
    if (!already) didLetIn(id, who, name);
  }),
  /** Removes people by moving the share to a new code; the others follow on their own, the removed can't read or change it any more. */
  removeMember(id: string, members: string[]): Promise<LiveShare> {
    const go = async () => {
      if (!isIndex(id)) staysIn(id, library.get(id)?.name); // an older share of one's own: it ends in the next round (ownShare) and takes nothing along before
      const c = library.shareOf(id), base = library.sharedBase(id), sent = taking(id);
      if (!c) throw new UserError("This app isn't shared");
      const moved = await rotate(c, { ...sent, members: base.members, head: base.head }, members, base, isIndex(id) ? goingApps(id) : undefined);
      library.setShare(id, moved.share);
      if (library.get(id)) landShare(id, moved.base, sent);
      return moved.share;
    };
    const turn = (moving[id] ?? Promise.resolve()).then(go, go);
    moving[id] = turn;
    return turn;
  },
  /** Owner: gives an app's share to another member (by member id); this device stays on as an editor and the others follow to the new code. */
  async handOver(id: string, to: string): Promise<LiveShare> {
    need("workspaceShareAndHandOver");
    if (!isIndex(id)) staysIn(id, library.get(id)?.name); // as in removeMember
    const c = library.shareOf(id);
    if (!c) throw new UserError("This app isn't shared");
    if (isIndex(id)) await passOn(id.slice(3), to, true); // the devices it manages, before the owner's word changes hands
    const base = library.sharedBase(id), { members, head } = base, share = await handOver(c, { ...taking(id), members, head }, to, base, isIndex(id) ? goingApps(id) : undefined);
    library.setShare(id, share);
    newOwner(id, share, c, base);
    return share;
  },
  /** Sync soon after a change (debounced); quiet on failure: next change or focus tries again. */
  syncSoon: () => (clearTimeout(soon), (soon = setTimeout(() => void library.sync().catch(() => undefined), 1500))),
  /** Only what came from elsewhere: read again. */
  onSynced: (f: () => void) => library.onChange((c) => { if (c.why === "sync") f(); }),
  /** App sources: URLs of a JSON list of packages, or an index of listings ({name, description, utopia, url}) fetched on Get. Last fetch is kept for offline. */
  sources: () => read<string[]>("utopia:sources", []).filter(sourceAllowed), // a build or an administrator can pin catalogs (build.ts, policy.ts)
  setSources: (s: string[]) => write("utopia:sources", s),
  repo: () => read<Listing[]>("utopia:repo", []),
  /** What the last refresh refused: a source whose index changed its signature, lost it, or went back to an older one. */
  sourceWarnings: () => read<string[]>("utopia:sourceWarn", []),
  /**
   * A signed index pins its source to its key (or a key its publisher moved to) and its `at` (no going back to an older index).
   * A pinned source that fails that keeps its last listings. Unsigned sources never pinned work as before.
   */
  async refresh() {
    const before = library.repo(), warn: string[] = [], failed: string[] = [];
    const got = await Promise.all(library.sources().filter(sourceAllowed).map((u) => fetch(u).then((r) => r.json()).then(async (j) => {
      const by = sourceKey(u, j);
      if (by) { // a signed index with a transparency log beside it must be in that log, and the log unbroken (H088); no log: nothing to check
        const log = await fetch(new URL("transparency.log", u)).then((r) => (r.ok ? r.text() : "")).catch(() => "");
        const seen = log && inLog(log, j);
        if (seen && seen !== "ok") warn.push(seen === "broken" ? `App source ${u}'s transparency log was rewritten` : `App source ${u} gave an index its transparency log doesn't list`);
      }
      if (by === false) return warn.push(`App source ${u} changed its signature, so it wasn't updated`), before.filter((p) => p.url?.startsWith(new URL(".", u).href));
      return ((Array.isArray(j) ? j : j.apps) as Listing[]).map((p) => (typeof p?.url === "string" ? { ...p, url: new URL(p.url, u).href, by: by || undefined } : p));
    }).catch(() => (failed.push(new URL(".", u).href), warn.push(`App source ${u} couldn't be reached, so its last list is shown`), []))));
    const came = got.flat(), last = failed.length ? before.filter((p) => (p.url ? failed.some((u) => p.url!.startsWith(u)) : true) && !came.some((q) => (p.url ? q.url === p.url : q.utopia?.id === p.utopia.id))) : []; // offline: the last fetch is kept
    const ok: Listing[] = [...came, ...last].flatMap((p) => { if (p?.url) return LISTING.safeParse(p).success ? [p] : []; try { return [parsePackage(p)]; } catch { return []; } });
    for (const p of ok) { // the same app re-signed after its key was stolen: trust it again, no prompt
      const have = p.by && library.get(p.utopia.id);
      if (have && library.stolen(p.utopia.id) && p.utopia.rev === rev(have) && follows(library.signer(p.utopia.id), p.by!)) ls().setItem(`utopia:signer:${p.utopia.id}`, p.by!);
    }
    for (const id of library.ids().filter(library.stolen)) // warn only, once: the app and its data stay
      if (!library.inbox().some((n) => n.app === id && n.body === STOLEN)) library.note({ app: id, title: `${library.get(id)?.name ?? id}: publisher key stolen`, body: STOLEN });
    write("utopia:repo", ok);
    write("utopia:sourceWarn", warn);
    return ok;
  },
  /** The full package behind a listing: index entries are downloaded on demand. */
  fetchApp: async (p: Listing): Promise<UtopiaPackage> => {
    if (!p.url) { // a phone ships the spec 2 files in its binary: compile one the way a download is, or its computed values and functions never reach the runtime
      if ((p as { spec?: unknown }).spec !== "2") return p;
      const { app, rev: hash } = catalogFile(p);
      app.utopia.rev = hash;
      return app;
    }
    // the signature and rev are checked on the file exactly as published (spec 1 or 2), then it is compiled; revOf ignores a claimed rev,
    // so a swapped file can't just claim the listed one. The installed copy keeps that rev, so it matches its listing after a reload.
    const { app: got, signer, rev: hash } = catalogFile(parseText(await (await fetch(p.url, { cache: "no-cache" })).text()), p.by); // JSON or YAML
    if (got.utopia.id !== p.utopia.id || (p.utopia.rev && hash !== p.utopia.rev)) throw new UserError("This download doesn't match its listing");
    got.utopia.rev = hash;
    if (p.by && !(signer && (follows(p.by, signer) || follows(signer, p.by)))) throw new UserError("This download doesn't match its listing"); // a signed index's apps are its signer's
    return got;
  },
};
setLibrary(library); // the lower packages reach the library through the port (ADR 0097)
setLoads({ startOver: () => import("./startOver"), backup: () => import("./backup") }); // sync runs these without importing this package
setNostrIo(nostrIo); // so does the Nostr transport (runtime cannot import packages/sync)
declare module "@utopia/util/libraryPort" { interface LibraryPort extends Lib {} }
type Lib = typeof library;
/** Passes (ADR 0047) start from this person's devices (the ring) and from the shares this device owns; nothing else. */
tokens.trust.roots = () => [...passRoots(), ...Object.values(library.shares()).filter((c) => c.role === "owner").map((c) => c.owner)];

/** An app in Discover: a full package, or an index entry whose `url` holds it; `by` is the key that signed its index. */
export type { Listing };
/** A listing that points at its file (`url`) is shown before that file is checked: its card fields must at least be what they claim. */
export const LISTING = z.looseObject({
  url: z.string().url(), name: z.string().min(1).max(200), description: z.string().max(4000).optional(),
  utopia: z.looseObject({ id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/), icon: z.string().max(32).optional(), color: z.string().max(32).optional(), category: z.string().max(40).optional(), permissions: z.array(z.string()).optional() }),
});
export const STOLEN = "Its publisher reported the key that signed it stolen. It still works; update to the re-signed copy from its source.";
/** A source index's signer ("" unsigned and never pinned), or false: tampered, unsigned or re-signed after it was pinned, a stolen key, or older than the last. */
function sourceKey(u: string, j: { at?: unknown; signature?: Signature }): string | false {
  const pin = read<{ key: string; at: number } | null>(`utopia:source:${u}`, null), key = Array.isArray(j) ? null : verify(j), at = typeof j.at === "number" ? j.at : 0;
  if (key === false || (!key && pin)) return false;
  if (!key) return "";
  learn(j.signature?.keys);
  if (stolen(key) || (pin && (!follows(pin.key, key) || at < pin.at))) return false;
  write(`utopia:source:${u}`, { key, at });
  return key;
}

export * from "./nativeExports"; // the one device -> native edge, kept in its own file (scripts/pkg-graph.mjs BLOCKED)
export * from "./sharing"; // the sharing seam (links, files, incoming, receive) moved out; same names from here
