import { secret, setSecret } from "@utopia/net/secrets";
import { addOrders, alongWith, answer, answerFor, approve, confirm, current, enable, matchFor, ownCheck, pendMatch, refuse, requests, retire, revoke, round, addRecovery, recover, devices as listed, descriptors, isRecovery, joinAgain, listOf, publish, roots as ringRoots, signer as ringSigner, hasRecovery, status, stillRemove, tooMany, typedBack, typedIn, waiting, type Keep, type Rooms, type State, contentKeys, Doubt, openNote, ordersAt, recoveryNote, recoveryStale, type Signed } from "./devicekeys";
import { recoveryOf, type Question } from "./members";
import { thisDevice } from "@utopia/runtime/descriptor";
import { isWeb } from "@utopia/util/platform";
import { isNostr, nostrIo } from "./nostrRoute";
import { codeMaster, codeSpace, httpIo, keySpace, setRoot, space, space2 } from "@utopia/runtime/session/sync";
import { UserError, w, moment } from "@utopia/util/say";
import { ls } from "@utopia/util/store";
import { keyTraces } from "@utopia/util/keys";
import { tryParse } from "@utopia/util/json";
import { shaHex } from "@utopia/util/hash";
import { since } from "@utopia/util/time";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

/** Device keys wired to this device's secrets and the relay in use (devicekeys.ts has the rules). Nothing here runs for a device that never turned them on. */
export const keep: Keep = {
  get: () => { try { return current(JSON.parse(secret("devices")) as State | null); } catch { return null; } },
  set: (s) => { remember(keep.get()); remember(s); const v = s ? JSON.stringify(s) : ""; setSecret("devices", v); if (secret("devices") !== v) throw notKept(); }, // a key that didn't stay is not put to work
};
/**
 * Every content key this device has held, with its code (ADR 0168). It only grows and is stored before a key is replaced or dropped, so what this device
 * sealed opens for good: after any number of removals, after it was removed itself, under another sync code. Never sent anywhere.
 */
/** `v1`: the key itself, from before key derivation v2; the others are masters. */
const kept = () => tryParse<{ code: string; key: string; v1?: true }[]>(secret("fileKeys") || null, []);
const remember = (st: State | null) => learn(st?.code ?? "", contentKeys(st, st?.code ?? "").map(bytesToHex));
/** The keys of a code that is left: files and pictures sealed under it still open here. */
export const learnCode = (code: string) => { learn(code, [bytesToHex(codeMaster(code))]); learn(code, [bytesToHex(space(code).key)], { v1: true }); };
function learn(code: string, keys: string[], as: { v1?: true } = {}) {
  const had = kept(), more = keys.filter((k) => !had.some((h) => h.key === k)).map((key) => ({ code, key, ...as }));
  if (!more.length) return;
  const all = JSON.stringify([...more, ...had]);
  setSecret("fileKeys", all);
  if (secret("fileKeys") !== all) throw notKept();
}
const notKept = () => new UserError("Couldn't keep a copy on this device");
/** For a device that is erased: its place in the device list and every key it held go. What is sealed under them opens only on your other devices or with the recovery key. */
export function eraseKeys() {
  const st = keep.get();
  if (st) setRoot(st.code);
  setSecret("devices", "");
  setSecret("fileKeys", "");
  const s = ls();
  keyTraces(Array.from({ length: s?.length ?? 0 }, (_, i) => s.key(i) ?? "")).forEach((k) => s.removeItem(k)); // what stays behind them (packages/util/keys.ts)
}
/** Two browsers on one kind of computer read alike, so a browser's device name says which browser it is. */
const named = (name: string) => {
  const ua = isWeb() ? (globalThis.navigator?.userAgent ?? "") : "", browser = [["Edg/", "Edge"], ["Firefox/", "Firefox"], ["Chrome/", "Chrome"], ["Safari/", "Safari"]].find(([k]) => ua.includes(k!))?.[1];
  return browser ? `${name} · ${browser}` : name;
};
type Cfg = { relay: string; code: string };
/** Where the device list lives: the relay or Nostr. Your Google account and folders carry one blob each, so they stay on the code alone. */
export const rooms = (relay: string, log = false): Rooms | null => (relay === "google" || !relay ? null : (s) => (isNostr(relay) ? nostrIo(relay, s) : httpIo(relay, s.id, log))); // the device list is plain blobs; the library's own spaces keep their delta log
const need = (c: Cfg | null) => { const r = c && rooms(c.relay); if (!c || !r) throw new UserError("Device keys need sync through a relay or Nostr"); return r; };
/** A copy of this device's library store before any key change: nothing below touches it, but a key change never goes ahead without one. */
function snapshot() {
  try { const v = ls()?.getItem("utopia:crdt"); if (v) ls().setItem("utopia:crdt:beforeKeys", v); } catch { /* a full disk: the store itself is untouched */ }
}
const ASKED = "utopia:deviceKeysAt";
/** Whether the group behind `c` has a device list, asked now and not only every ten minutes; throws when nobody answered. */
export async function askList(c: Cfg, name: string) {
  if (keep.get()?.code === c.code || !rooms(c.relay)) return follow(c, name).catch(() => undefined); // what it says comes from the sync after it
  ls()?.removeItem(ASKED);
  await follow(c, name).catch((e) => { if (status(keep.get()) === "off" && !ls()?.getItem(ASKED)) throw e; });
}

/** Puts this device's content key to work for `code` (sync.ts setRoot), or takes it away if the state is for another code or the device was removed. */
export function apply(code: string): boolean {
  const st = keep.get(), on = !!st && st.code === code && !!st.key && !st.revoked;
  setRoot(code, on ? Uint8Array.from(st!.key!.match(/../g)!.map((x) => parseInt(x, 16))) : undefined);
  return on;
}
/**
 * The keys your own files (folder, cloud, encrypted backups) may be sealed under, the one to write with first. Turning device keys on or
 * removing a device changes the key; what was sealed before stays openable. New writes go under the current one.
 * `only`: none held under another sync code.
 */
export function fileSpaces(code: string, only = false): Uint8Array[] {
  apply(code); // after a restart, before any relay round, the content key still applies
  const st = keep.get();
  const mine = contentKeys(st, code).map(bytesToHex), rest = kept().filter((k) => (!only || k.code === code) && !mine.includes(k.key)), of = (l: string[]) => l.map((k) => keySpace(hexToBytes(k)));
  return [space2(code).key, ...of(mine), codeSpace(code), ...rest.map((k) => (k.v1 ? hexToBytes(k.key) : keySpace(hexToBytes(k.key))))];
}
const lockKey = (key: Uint8Array) => hkdf(sha256, key, undefined, utf8ToBytes("utopia/lock/v2"), 32);
let lockMemo: { of: string; now?: Uint8Array; all: Uint8Array[] } | undefined;
/** The keys that wrap app locks with device keys on (ADR 0168): `now` for the current content key, `all` with every earlier one. */
export function lockKeys(code: string) {
  const of = `${code}\n${secret("devices")}\n${secret("fileKeys")}`; // asked at every read of a locked app
  if (lockMemo?.of === of) return lockMemo;
  const st = keep.get(), mine = contentKeys(st, code), all = [...mine, ...kept().map((k) => hexToBytes(k.key))].map(lockKey).concat(kept().flatMap((k) => (k.v1 ? [hexToBytes(k.key)] : []))); // (without device keys a lock is wrapped by the code's key as it is)
  return (lockMemo = { of, now: mine.length ? all[0] : undefined, all });
}
/** Whether a device was ever removed from this library's list: the keys before that are ended. */
export const removedAny = (code: string) => { const st = keep.get(); return st?.code === code && (!!st.ended || st.f.length > 0); };
/** This device and every device on this library's list, for the copies made while a file moves (reseal.ts); null while no key ever ended, or on a removed device. */
export const movers = (code: string) => { const st = keep.get(); return st?.key && removedAny(code) ? { me: st.id, devices: [...listOf(st).keys()] } : null; };
/** The recovery note to keep beside sealed files, and a mark that changes when it has something new to say. */
export function noteFor(code: string) {
  const st = keep.get(), note = st?.code === code ? recoveryNote(st) : undefined;
  return note ? { note, mark: shaHex(utf8ToBytes(JSON.stringify([contentKeys(st, code).map(bytesToHex), recoveryOf(listOf(st!))!.pub])), 16) } : null;
}
/** Takes the keys out of a note with the printed recovery key: from then on what they sealed opens here. Returns the sync code in it, or "" when the key doesn't fit. */
export function takeNote(text: string, note: string): string {
  const got = openNote(text, note);
  if (got) learn(got.code, got.keys);
  return got?.code ?? "";
}
/** Before a relay round: follow the device list. A device that never turned the keys on asks the relay at most every 10 minutes whether the group did. */
export async function follow(c: Cfg, name: string, alone = false): Promise<void> {
  const r = rooms(c.relay);
  if (!r) return;
  const st = keep.get(), at = Number(ls()?.getItem(ASKED) ?? 0);
  if (!st && since(at, Date.now()) < 6e5) return stopped(c.code);
  const s = await round(keep, c.code, r, named(name), Date.now(), alone);
  if (!st) ls()?.setItem(ASKED, String(Date.now()));
  apply(c.code);
  if (s === "on") await publish(keep, r, thisDevice()).catch(() => false); // say what this device is (a no-op unless its facts changed)
  stopped(c.code);
  if (s === "waiting") throw new UserError(outside(keep.get()));
  if (s === "revoked") throw new UserError(REMOVED);
}
/** Why a device that has no key yet doesn't sync. */
const outside = (st: State | null) => (st?.refused ? "This device did not join: open Settings › Devices" : st?.pend ? "Approved. Open Settings › Devices here and compare the number" : "Waiting for one of your devices to approve this one: open Settings › Devices there");
/** Names a sync code without telling it. Under `SORT` lies the one this device came over to and hasn't sorted its library for yet (packages/device/startOver.ts): until then it sends nothing. */
export const codeMark = (code: string) => shaHex(codeMaster(code), 16), SORT = "utopia:overSort";
const REMOVED = "This device was removed from your devices. Your data stays here; to sync again, join with the recovery key or ask for a new approval";
/** This device came over to `code` and hasn't sorted its library for it yet. */
const unsorted = (code: string, st: State | null) => { if (ls()?.getItem(SORT) === codeMark(code)) throw new UserError(status(st) === "waiting" ? outside(st) : "This device has a new sync code and hasn't started from the new place yet. Your changes stay here. Tap Sync now"); };
/** Throws while this device may send nothing, neither to the relay nor to storage nor to a device nearby: a removal waits for its person's answer, or the current key hasn't reached it (ADR 0168). */
export function stopped(code: string) {
  const st = keep.get();
  unsorted(code, st);
  if (st?.code !== code || !(st.ask || st.lacks || st.late) || st.revoked) return;
  if (status(st) === "revoked") throw new UserError(REMOVED);
  if (st.ask) throw new UserError("Sync has stopped on this device: one of your devices removed another. Your changes stay here. Open Settings › Devices and answer");
  if (st.lacks === "join") throw new UserError("Your other devices don't have this one on their list. Your changes stay here. Open Settings › Devices and join again");
  if (st.lacks) throw new UserError("This device is waiting for the new key from one of your other devices. Your changes stay here until then");
  if (!st.late!.ok && Date.now() - st.late!.since > 864e5) throw new UserError("A removal you made more than a day ago hasn't gone out yet. Open Settings › Devices and confirm it");
}
/** Turns device keys on: sync once (so nothing is behind), make the ring, sync into the new space, then overwrite the old code-derived copy. */
export async function turnOn(c: Cfg | null, name: string, sync: () => Promise<unknown>) {
  const r = need(c);
  snapshot();
  await sync();
  ls()?.setItem(OLD, oldAt(c!)); // before the keys: from here on that copy has to go, whatever stops this
  tried = 0;
  await enable(keep, c!.code, r, named(name));
  apply(c!.code);
  await sync();
  await retireOld(c!);
}
const OLD = "utopia:oldCopy", oldAt = (c: Cfg) => `${codeMark(c.code)}@${c.relay}`;
let tried = 0;
/** After a good round: the relay's copy from before device keys, which the code alone opens, is overwritten. Only when the new space provably holds all of it, so what a device without the key still puts there keeps it; then again an hour later, until it is done. The note of it stays on this device. */
export async function retireOld(c: Cfg) {
  const st = keep.get(), lr = rooms(c.relay, true);
  if (!lr || !ls()?.getItem(OLD) || st?.code !== c.code || status(st) !== "on" || since(tried, Date.now()) < 36e5 || ls().getItem(OLD) !== oldAt(c)) return;
  tried = Date.now();
  setRoot(c.code);
  const old = space2(c.code);
  apply(c.code);
  const now = space2(c.code);
  if (await retire(lr(old), old, lr(now), now)) ls().removeItem(OLD);
}
export const info = (c: Cfg | null) => { const st = keep.get(), mine = st && c && st.code === c.code ? st : null; return { status: status(mine), devices: listed(mine), recovery: hasRecovery(mine), stale: recoveryStale(mine), all: !!mine?.all, late: !!mine?.late, waiting: waiting(mine), tooMany: tooMany(mine), me: mine?.id ?? "", check: mine ? ownCheck(mine) : "" }; };
/** Said until a recovery key exists: with device keys on the code alone opens only what is still under it (ADR 0168). */
export const loseAll = (c: Cfg | null) => { const i = info(c); return i.status === "on" && !i.recovery ? w("If you lose all your devices, the sync code alone doesn't bring everything back. Make a recovery key.") : ""; };
export const asks = (c: Cfg | null) => { const st = keep.get(); return st && c && st.code === c.code && st.key ? requests(st, need(c)) : Promise.resolve([]); };
export const approveDevice = async (c: Cfg | null, id: string) =>
  w("✓ Approved. That device now shows a number: check it is {number}, then tap They match", { number: matchFor(await approve(keep, need(c), id), id) });
/** The number the screen last showed on this device. A round behind it can bring another, from somebody who has the sync code: a yes is about the one that was compared. */
let shown = { id: "", number: "" };
/** The joining device's answer to the second number (ADR 0124): `yes` they match, `no` they differ, else look again. */
export async function answerMatch(c: Cfg | null, said: string, sync: () => Promise<unknown>) {
  const st = keep.get();
  if (said === "no") return refuse(keep), "";
  if (said === "check" && st?.refused) (ls()?.removeItem(ASKED), joinAgain(keep)); // "Check for approval" after a refusal asks afresh
  if (said === "yes") confirm(keep, shown.id === st!.id ? shown.number : pendMatch(st!));
  apply(c!.code);
  // while this device waits, a round ends in "approve this one": the screen already says so, and more
  await sync().catch((e) => { if (keep.get()?.key) throw e; });
  return said === "yes" ? w("✓ This device is on your devices now") : "";
}
/** The answer about a removal made elsewhere, after this device's own unlock: `shown` is the question's `outs`. After a yes a sync follows it; after a no this device keeps everything and sends nothing. */
export async function answerRemoval(c: Cfg | null, by: string, yes: boolean, shown: string[], sync: () => Promise<unknown>) {
  snapshot();
  answer(keep, by, yes, shown);
  apply(c!.code);
  if (yes && status(keep.get()) !== "revoked") await sync();
}
/** A yes for a device nobody sits at, about what this one follows itself. */
export const answerInstead = (c: Cfg | null, id: string) => answerFor(keep, need(c), id);
/** Asks for a new place on the list, under a new key. Data and unsent changes stay; so does the old place, until another device has let this one in. */
export const comeBack = () => (snapshot(), ls()?.removeItem(ASKED), joinAgain(keep));
/** "Yes, these are all mine", after the update from 2.8.7. */
export const allMine = () => { const st = keep.get(); if (st) keep.set({ ...st, all: undefined }); };
export const removeAfterAll = () => stillRemove(keep);
const one = (when: unknown, o: Record<string, unknown> = {}) => (when ? [o] : []);
/** What a recovery says afterwards; plain when nothing could check the note it came from. */
export const recovered = () => (keep.get()?.unchecked ? w("Recovered, but this recovery could not be checked. If your data looks wrong or is missing, don't remove anything: check your sync code and relay") + ` ${w("Now make a new sync code, then a new recovery key. Until then, somebody who has your old sync code could read and change what this device syncs.")}` : w("✓ Recovered. This device is on your devices again: remove the lost ones."));
const waits = (st: State) => (st.refused ? w("This device did not join. On your other device, remove it in Settings › Devices. The numbers differed, so someone else may have your sync code: change it, then tap Check for approval") : w("Waiting for approval. On one of your other devices, open Settings › Devices and approve code {check}.", { check: ownCheck(st) }));
/** A removal made elsewhere, as the question to its person. */
function asked(q: Question) {
  const name = q.name || w("One of your devices"), when = moment(q.at), gone = q.gone.map((g) => g.name).join(", ");
  return { id: q.by, outs: q.outs, me: q.me, no: !!q.no, name: q.name, at: q.at, gone: q.gone, line: q.me ? w("{name} removed this device on {when}. Was that you?", { name, when }) : w("{name} removed {gone} on {when}. Was that you?", { name, gone, when }) };
}
/** What the Devices screen shows around joining: waiting for approval, the number to compare (on both devices) and a removal to answer. */
export function joining(c: Cfg | null) {
  const all = keep.get(), st = all && c && all.code === c.code ? all : null, wait = st && (!st.key || st.next) && !st.revoked ? st : null, match = wait ? pendMatch(wait) : "";
  const added = listed(st).filter((d) => d.match && d.fresh).pop(); // whatever the other device says, it stays: a stranger's can report before anybody compared
  return {
    waiting: wait && !match ? [{ text: waits(wait) }] : [],
    get compare() { if (match) shown = { id: wait!.id, number: match }; return one(match, { number: match }); }, // read by the screen that shows it, and nobody else
    approved: added ? [{ number: added.match, label: w("{name} should now show this number", { name: added.name }) }] : [],
    held: (st?.ask ?? []).map(asked),
  };
}
/** What a device says it is, in words: its roles and the surfaces it shows (blank for one that has not said, or whose descriptor failed its signature). */
export const what = (d?: { roles?: string[]; surfaces?: string[] }) => (d ? `${w("Does: {roles}", { roles: (d.roles ?? []).map((x) => w(x)).join(", ") })} · ${w("Shows on: {surfaces}", { surfaces: (d.surfaces ?? []).map((x) => w(x)).join(", ") })}${d.roles?.includes("node") ? ` · ${w("Takes jobs")}` : ""}` : "");
/** Whom the devices `ids` let in, with who should be ticked beside their removal. */
export const along = (ids: string[]) => alongWith(keep.get(), ids);
/** Said before a removal while the recovery key is one 2.8.7 made: the first removal ends it. "" when there is nothing to say. */
export const oldRecovery = (c: Cfg | null) => { const st = keep.get(), rec = st && c && st.code === c.code && st.key ? recoveryOf(listOf(st)) : undefined; return rec && !rec.sign ? w("Your recovery key was made with an earlier version. Once you remove a device, that printout stops working. Make a new one in the same step.") : ""; };
/**
 * Removes devices. `stay`: the orders that go along. `shown`: every id that was on the screen; whoever the removed ones let in beyond that goes too. Returns the names of
 * those, whether it is through, and `ended`, the sentence for a recovery key 2.8.7 made. `newKey`: with a new recovery key in the same step (`recovery`, to be typed back;
 * "" when it couldn't be made: the removal counts all the same).
 */
export async function removeDevice(c: Cfg | null, id: string | string[], stay?: (all: Signed[]) => Signed[], shown?: string[], newKey = false) {
  snapshot();
  const old = !!oldRecovery(c);
  const was = new Map(listed(keep.get()).map((d) => [d.id, d.name])), st = await revoke(keep, need(c), id, Date.now(), stay, shown), on = listOf(st);
  apply(c!.code);
  const recovery = newKey && !st.late ? await addRecovery(keep, need(c)).catch(() => "") : "";
  apply(c!.code);
  return { recovery, ended: old ? w("Your earlier recovery key has ended: it no longer lets a device in.") : "", also: [...was].filter(([k]) => ![id].flat().includes(k) && !on.has(k)).map(([, name]) => name), sent: !st.late };
}
/** The orders between your own devices (ADR 0172), as the relay has them now; and adding to them. `keepIt`: which of those already there may stay. */
export const orders = (c: Cfg | null) => ordersAt(keep.get(), need(c));
export const giveOrders = (c: Cfg | null, more: (now: Signed[]) => Signed[], keepIt?: (o: Signed) => boolean) => addOrders(keep, need(c), more, keepIt);
export const recovery = (c: Cfg | null) => addRecovery(keep, need(c));
/** The recovery key typed back on the device that made it; from then on it counts. */
export const recoveryBack = (c: Cfg | null, text: string) => typedBack(keep, need(c), text);
/** The valid recovery key typed in instead of an unlock. */
export const recoveryTyped = (c: Cfg | null, text: string) => typedIn(keep, need(c), text);
export const validRecovery = (text?: string) => (text === undefined ? hasRecovery(keep.get()) : isRecovery(keep.get(), text));
let doubted = "";
/** Whether the last recovery stopped at something only the person can answer. */
export const doubt = () => !!doubted;
export const recoverWith = async (relay: string, text: string, name: string, anyway = false) => {
  const r = need({ relay, code: "" });
  snapshot();
  const what = `${relay}\n${text}`, go = anyway && doubted === what; // the word given counts for the key it was asked about
  doubted = "";
  const code = await recover(keep, text, r, name, Date.now(), go).catch((e) => { if (e instanceof Doubt) doubted = what; throw e; });
  apply(code);
  return code;
};
/** My devices' descriptors, verified by signature (an unsigned or foreign one is left out), by device id. */
export const devices = (c: Cfg | null) => { const st = keep.get(); return descriptors(st && c && st.code === c.code ? st : null); };
/** ADR 0047: the keys whose passes this person's devices accept, and the one this device signs with (null until device keys are on). */
export const passRoots = () => ringRoots(keep.get());
export const passSigner = () => ringSigner(keep.get());
