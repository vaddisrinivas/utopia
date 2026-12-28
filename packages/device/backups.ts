// Backups somewhere you keep them: this device (a file), your Storage folder (a picked folder, WebDAV, Drime or Google
// Drive, whichever Storage uses), OneDrive or Dropbox (clouds.ts). By hand, or daily or weekly on their own: checked with
// the schedules (schedule.ts: at start, on return, every minute) and in phones' background runs (background.ts).
import { tryParse } from "@utopia/util/json";
import { backupName, backupText, exportBackup, look, makeBackup, parseBackup, shutIn, shutText, waitForKey, type Backup } from "@utopia/device/backup";
import { NotWhole, prove, wanted, type Want } from "./backupProve";
import { localDay, pad2 } from "@utopia/util/date";
import { HOUR, passed } from "@utopia/util/recur";
import { since } from "@utopia/util/time";
import { appData, googleClientId, googleOn, signInGoogle } from "@utopia/runtime/session/drive";
import { bakedClient, CLOUDS, cloudOn, connectCloud, forgetCloud, openCloud, type Cloud } from "@utopia/sync/clouds";
import { library } from "@utopia/util/libraryPort";
import { filesIn, Unopened, type Store } from "@utopia/sync/folder"; import { slowLink } from "@utopia/util/lazyLib";
import { asFull } from "@utopia/net/failed"; import { log } from "@utopia/net/log";
import { homeStore, storeNote, type HomeStore } from "@utopia/sync/sealed";
import { openFolder } from "@utopia/sync/store";
import { t, UserError, w } from "@utopia/util/say";
import { isWeb } from "@utopia/util/platform";
import { ls } from "@utopia/util/store";

export type Account = Cloud | "google";
export type Target = "file" | "folder" | Account;
export const TARGETS: Target[] = ["file", "folder", "onedrive", "dropbox", "google"];
/** This device's choice (never synced: each device backs up itself on its own schedule). `last` and `fail` are what happened; the rest is what a check found or waits for (ADR 0186): `need` the files the newest backup names, `zip` the ZIP of files saved last (no `names`: not checked yet; `left`: what it left out, and why; `saved`: a newer one than the one that passed), `out` the locked apps it can't give back (`shut`) and those left out because their lock is half done (`half`), `trying` the one whose check began and has not ended. */
export type Plan = { to: Target; every: "off" | "day" | "week"; keep: number; seal: boolean; last?: Kept & { verified?: boolean }; fail?: { at: number; msg: string }; good?: Kept; bad?: Kept & { msg: string; values?: Record<string, string>; shut?: boolean }; want?: Want & Kept & { place: Target }; trying?: Kept; need?: string[]; zip?: { at: number; names?: string[]; left?: Record<string, string>; wrong?: string; saved?: number }; out?: { shut: string[]; half: string[] } };
type Kept = { at: number; to: string; file?: string };
const KEY = "utopia:autoBackup";

export function plan(): Plan {
  let p: Partial<Plan> = {};
  try { p = JSON.parse(ls().getItem(KEY) ?? "{}") ?? {}; } catch { /* a damaged one starts over */ }
  return { to: "file", every: "week", keep: 10, seal: false, ...(p.last?.verified && !p.need && { good: { at: p.last.at, to: p.last.to, file: p.to === "file" ? undefined : made().at(-1) } }), ...p };
}
/** How the newest backup is. `part`: what is in it is right, but files it names are in no ZIP, or it can't give back a locked app. */
export const stateOf = (p: Plan) => {
  const { last, bad } = p;
  if (bad) return bad.shut ? "shut" : "failed";
  return last?.verified ? filesState(p) : last ? "later" : "none";
};
const filesState = ({ need = [], zip, out }: Plan) => {
  const had = new Set(zip?.names), lacks = need.some((n) => !had.has(n)), waits = zip && (!zip.names || zip.saved);
  if (need.length && zip?.wrong) return "failed";
  return lacks && waits ? "later" : lacks || out ? "part" : "good";
};
/** After a check: a backup that is good with all its files is the last good one, also when a later one failed (`k`: the one checked, when it isn't the newest). */
export const conclude = (p: Partial<Plan>, k?: Kept) => { setPlan(p); const last = k ? { ...k, verified: true } : plan().last; if (last && stateOf({ ...plan(), bad: undefined, last }) === "good") setPlan({ good: { at: last.at, to: last.to, file: last.file } }); };
export const setPlan = (p: Partial<Plan>) => ls().setItem(KEY, JSON.stringify({ ...plan(), ...p }));

/** The local slot: the newest automatic backup kept on this device when no folder or account is chosen (a file export needs a tap, so it can't run by itself). One copy, replaced each run. A browser keeps it in its 5 MB beside the settings, so there it is skipped past SLOT_MAX; a phone has a database, and the packages of a dozen apps alone pass that. */
export const SLOT_KEY = "utopia:backupSlot", SLOT_MAX = 1_500_000, PHONE_MAX = 20_000_000;
export const readSlot = () => ls().getItem(SLOT_KEY);
export async function writeSlot(text: string, want?: () => Promise<Want>) {
  if (text.length > (isWeb() ? SLOT_MAX : PHONE_MAX)) throw new UserError("Too big to keep a copy on this device; pick a folder or account in Settings › Backup");
  const b = await prove(text, await want?.()), had = readSlot(), lost = notBack(b); // first, as a store's is: one that isn't whole never takes the good copy's place
  if (lost && had && (await look(had).then((x) => !notBack(x), (e) => e instanceof Unopened))) throw lost.half[0] ? new UserError("{name} is locked: unlock it first", { name: library.get(lost.half[0])?.name ?? lost.half[0] }) : new UserError(shutText(b));
  ls().setItem(SLOT_KEY, text);
  if (readSlot() !== text) { if (had) ls().setItem(SLOT_KEY, had); throw new UserError("Couldn't keep a copy on this device"); }
}

/** A target's name in words: the Storage folder's own name ("Google Drive", "Drime", a host, a folder). */
export const targetName = (t: Target) => (t === "file" ? "this device" : t === "folder" ? (ls().getItem("utopia:folderName") ?? "") : accountName(t));

/** The accounts a backup can go to: OneDrive, Dropbox (their own sign-in, clouds.ts) and Google Drive's hidden app folder (the sign-in Sync uses, so one Google sign-in serves both). The client id is a paste field (`clientOf`) unless this build or the person already has one. */
export const isAccount = (t: Target): t is Account => t !== "file" && t !== "folder";
export const accountName = (t: Account) => (t === "google" ? "Google Drive" : CLOUDS[t].name);
export const accountOn = (t: Account) => (t === "google" ? googleOn() : cloudOn(t));
export const clientOf = (t: Account) => (t === "google" ? googleClientId() : bakedClient(t));
export async function connectAccount(t: Account, client: string) {
  if (t !== "google") return connectCloud(t, client || bakedClient(t));
  const id = client.trim() || googleClientId();
  if (!id) throw new UserError("Enter your Google Drive app's client id");
  await signInGoogle(id);
  return accountName(t);
}
/** Stop backing up to the account. Google stays signed in (Sync may use it): only the plan moves back to this device. */
export const forgetAccount = (t: Account) => (t === "google" ? setPlan({ to: "file" }) : forgetCloud(t));

const NAME = /^utopia-backup-\d{4}-\d\d-\d\d(?:-\d{6})?\.json$/;
/** One per run, to the second, in local time: utopia-backup-2026-12-09-071500.json. A day's file from Export sorts as that midnight. */
export const timedName = (d = new Date()) => `utopia-backup-${localDay(d.getTime())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}.json`;
const stamp = (n: string) => n.replace(/\D/g, "").padEnd(14, "0");
/** The backups in a store, newest first. Nothing else there (the library's own files, your files) counts. */
export const listBackups = async (s: Store) => (await s.list()).filter((n) => NAME.test(n) && !made(PART).includes(n)).sort((a, b) => stamp(b).localeCompare(stamp(a)));

/** The names this device wrote: the only ones it trims, since a folder or account is often shared by several devices. */
const MADE = "utopia:backupsMade";
const PART = "utopia:backupPart"; // the ones begun and not proven whole: one the system cut off halfway is no backup, and goes once the next is whole
const made = (key = MADE): string[] => { const v = tryParse<unknown>(ls().getItem(key), []); return Array.isArray(v) ? v : []; };
const mark = (key: string, n: string, on: boolean) => ls().setItem(key, JSON.stringify([...made(key).filter((x) => x !== n), ...(on ? [n] : [])]));

/** Which backups go, by name: of those this device wrote (`mine`, in that order) and that are `there`, all but the last `keep`. Never by the date in the name: after a clock that was ahead the one just written would go. Every other one stays, with whatever it names. */
export const outOf = (mine: string[], there: string[], keep: number) => mine.filter((n) => there.includes(n)).slice(0, -Math.max(1, keep));

/** Writes one, reads it back, opens it and compares it with `want` (backupProve.ts), then trims this device's own to the last `keep` written (to the service's trash where it has one: Drive, OneDrive, Dropbox). Its name. `later`: it is only written, and nothing goes until it was checked. */
export async function backupTo(s: HomeStore, text: string, keep = 10, now = new Date(), want?: () => Promise<Want>, later = false) {
  const name = timedName(now), cut = made(PART).filter((n) => n !== name);
  mark(PART, name, true);
  await s.write(name, text); // before anything that waits for a timer
  if (!later) {
    const must = await want?.();
    if ((await s.read(name)) !== text) throw new UserError("Couldn't save {name} to {where}", { name, where: s.name });
    await prove(text, must); // a backup that won't restore is no backup, and the old ones stay
  }
  mark(PART, name, false); if (later) return mark(MADE, name, true), name;
  const there = cut.length ? await s.list().catch(() => []) : []; // one begun in another place stays noted until that place is used again: it is no backup there
  for (const n of cut) if (there.includes(n)) await s.remove(n).then(() => mark(PART, n, false), () => undefined);
  return trim(s, name, keep);
}
async function trim(s: HomeStore, name: string, keep: number) {
  mark(MADE, name, true); await s.renew?.(); // a storage may hold backups only: no folder round ever moves them there
  for (const old of outOf(made(), await listBackups(s), keep).filter((n) => n !== plan().good?.file)) { await s.remove(old); mark(MADE, old, false); }
  return name;
}
export const readBackup = async (s: Store, name: string): Promise<Backup> => {
  const to = plan().to, t = await s.read(name).catch(async (e) => {
    const note = await storeNote(s).catch(() => "");
    waitForKey(note, async () => readBackup((to !== "file" && (await openTarget(to))) || s, name)); // opened anew: with the keys the note brings
    throw e;
  });
  if (t == null) throw new UserError("{n} is in the folder's list but couldn't be read. Try again in a minute; if it stays, it was moved or deleted.", { n: name });
  return parseBackup(t);
};

/** The target as a Store; `ask` may show a sign-in or a permission prompt (a tap). Null when it isn't connected. */
export const openTarget = async (t: Exclude<Target, "file">, ask = false): Promise<HomeStore | null> => homeStore(t === "folder" ? await openFolder(ask) : t === "google" ? await appData(ask) : openCloud(t), library.vaultCode());

/** Battery saver, mobile data or a link that saves data: a backup in a folder or an account isn't read back now. */
const saving = async () => slowLink() || (await Promise.all([import("expo-battery").then((b) => b.isLowPowerModeEnabledAsync()), import("expo-network").then(async (n) => (await n.getNetworkStateAsync()).type === n.NetworkStateType.CELLULAR)].map((p) => p.catch(() => false)))).some(Boolean);
const failed = (k: Kept, e: unknown): Partial<Plan> => ({ ...(e instanceof NotWhole && { last: { ...k, verified: false } }), bad: { at: k.at, to: k.to, file: k.file, ...(e instanceof UserError ? { msg: e.template, values: e.values as Record<string, string> } : { msg: (e as Error).message.split("\n")[0] }), ...(e instanceof Unopened && { shut: true }) } });

/** Lets a full device's error through, in words: it says nothing about a backup, neither that it is bad nor that it is good. */
export const passFull = (raw: unknown) => { const e = asFull(raw); if (e !== raw || (e as Error)?.message?.startsWith("Storage is full")) throw e; };
const placeOf = async (to: Target, ask: boolean) => {
  const s = to === "file" ? null : await openTarget(to, ask);
  if (to !== "file" && !s) throw new UserError("Connect {target} first", { target: targetName(to) || "a folder" });
  return s;
};
const give = async (seal: boolean, text: string) => { if (await exportBackup(seal, text)) return backupName(); throw new UserError("Nothing was saved, so there is no new backup"); };
/** The locked apps it can't give back, and those left out half locked. */
const notBack = (b: Backup) => { const shut = shutIn(b), half = b.unsealed ?? []; return shut.length + half.length ? { shut, half } : undefined; };
/** The last good one, unless it was the copy on this device that `k` replaced. */
const elsewhere = (good: Kept | undefined, k: Kept) => (good?.file || good?.to !== k.to ? good : undefined);
let turn: Promise<unknown> | undefined;
/** By hand or automatic, one after the other: both write the same plan and the same files. */
const inTurn = <T,>(f: () => Promise<T>): Promise<T> => {
  const mine = (turn ?? Promise.resolve()).then(f, f), end = () => { if (turn === mine) turn = undefined; };
  turn = mine; mine.then(end, end);
  return mine;
};
export const backupNow = (ask = false, auto = false, now = Date.now()) => inTurn(() => backUp(ask, auto, now));
/** Backs up now to the chosen target, checks it, and remembers when, where and how that went. One that isn't whole (`failed`) waits for the next period, not for the next hour: each try leaves a file. */
async function backUp(ask: boolean, auto: boolean, now: number) {
  const p = plan(), s = await placeOf(p.to, ask), slot = !s && auto, later = s ? await saving() : !auto;
  const day = new Date(), b = makeBackup(), text = backupText(p.seal, slot ? 0 : 1, b), k: Kept = { at: now, to: targetName(p.to), file: s ? timedName(day) : undefined }, hold = wanted(b); // read before the share sheet opens: what is typed while it is up is not in the file
  const want = () => (setPlan({ trying: k }), hold());
  setPlan({ good: p.good }); // as an update found it, before this one's name is noted
  if (!s && !slot) k.file = await give(p.seal, text);
  await (s ? backupTo(s, text, p.keep, day, want, later) : slot ? writeSlot(text, want) : prove(text)).catch((e) => { passFull(e); setPlan(failed(k, e)); throw e; }).finally(() => setPlan({ trying: undefined })); // a file that went out at least left whole
  const must = later ? await want() : undefined;
  conclude({ last: { ...k, verified: !later }, need: [...filesIn(b.data)], out: notBack(b), fail: undefined, bad: undefined, trying: undefined, want: must && { ...must, ...k, at: b.at, place: p.to }, ...(slot && { good: elsewhere(p.good, k) }) });
}
/** The next is due as if it had not been. A picked file that didn't open may be a cut copy: the whole one can still be picked. */
const settledBad = (want: Kept & { place: Target }, e: unknown) => { const { good } = plan(); conclude({ ...failed(want, e), ...((want.place !== "file" || e instanceof NotWhole) && { want: undefined, last: good && { ...good, verified: true } }) }); };
function settledGood(want: Kept) {
  const { last, bad } = plan(), newer = bad && bad.at > want.at; // one that failed after it: it stays the newest
  conclude({ want: undefined, bad: newer ? bad : undefined, last: newer ? last : last && { ...last, verified: true } }, want);
}
/** Checks the backup that waits for it, from what was read where it lies, and remembers how that went; throws when it isn't good. */
export async function settle(got: string | Error | null) {
  const { want } = plan(); let e: unknown; if (!want) return;
  try {
    if (typeof got !== "string") throw got ?? new UserError("Couldn't save {name} to {where}", { name: want.file ?? "", where: want.to });
    await prove(got, want);
  } catch (x) { passFull(x); e = x; } // it still waits
  if (plan().want?.at === want.at) if (e) settledBad(want, e); else settledGood(want);
  if (e) throw e;
}
let again = 0;
/** The backup in a folder or an account that was written while saving battery or data: read back once that ended. */
async function checkLater(now: number) {
  const { want, keep } = plan(), name = want?.file;
  if (!name || want.place === "file" || now < again || (await saving())) return;
  again = now + HOUR; // out of reach: not again at every tick
  setPlan({ trying: { at: want.at, to: want.to, file: name } });
  try {
    const s = await openTarget(want.place).catch(() => null), got = await s?.read(name).catch((e: Error) => (e instanceof Unopened ? e : undefined));
    if (!s || got === undefined) return;
    again = 0; await settle(got).catch((e) => { passFull(e); if (!(e instanceof Unopened)) { mark(MADE, name, false); mark(PART, name, true); } throw e; });
    await trim(s, name, keep).catch(() => undefined); // it is good; what is too many goes with the next one
  } finally { setPlan({ trying: undefined }); }
}
/** Due: on, not a file (that needs a tap), a period since the last (an hour's slack, so daily stays daily), not failed within the hour. */
export const due = (p: Plan, now = Date.now()) =>
  p.every !== "off" && p.to !== "file" && passed(p.last?.at ?? 0, p.every, now, HOUR) && !(p.fail && since(p.fail.at, now) < HOUR);

/** Due for the local slot: the same schedule as `due`, for a plan whose place is "this device". */
export const dueSlot = (p: Plan, now = Date.now()) => p.to === "file" && due({ ...p, to: "folder" }, now);

const SAID = "utopia:backupShutSaid"; // the locked apps already named
/** Before an automatic backup: the locked apps it can't give back, and those left out because their lock is half done. Once for each app, not at every run (row 431). */
function sayShut() {
  const b = makeBackup(), half = b.unsealed ?? [], ids = [...shutIn(b), ...half], said = tryParse(ls().getItem(SAID) ?? "[]", [] as string[]);
  if (!ids.some((id) => !said.includes(id))) return;
  const lines = [shutText(b), ...half.map((id) => w("{name} is locked: unlock it first", { name: library.get(id)?.name ?? id }))];
  library.note({ app: "utopia", title: w("Backup"), body: lines.filter(Boolean).join(" ") });
  ls().setItem(SAID, JSON.stringify(ids));
}

/** The check that never ended, because Utopia was closed or ran out of memory: its backup isn't good, and the next one waits for its day. */
function cutShort() {
  const { trying: k, want } = plan();
  if (k) setPlan({ ...failed(k, new NotWhole("Utopia was closed while it checked this backup, so it isn't known to be whole.")), trying: undefined, want: want?.file === k.file ? undefined : want });
}
/** The automatic run: once when due. Never with an empty library (not loaded yet, or wiped), so it can't trim good backups away. */
export const autoBackup = async (now = Date.now()) => (turn ? turn.then(() => false, () => false) : inTurn(() => autoRun(now))); // one that is going is waited for: a background run that ended before it would cut it off
async function autoRun(now: number) {
  const p = plan();
  try {
    cutShort();
    await checkLater(now);
    if (!(due(plan(), now) || dueSlot(plan(), now)) || !library.ids().length) return false;
    sayShut();
    await backUp(false, true, now);
    return true;
  } catch (e) {
    const msg = (e as Error).message.split("\n")[0];
    setPlan({ fail: { at: now, msg } });
    log("", "sync", `automatic backup: ${msg}`);
    if (p.fail?.msg !== msg) library.note({ app: "utopia", title: w("Backup"), body: t("backup.failed").replace("{msg}", w(msg)) }); // said once per problem, not on every retry
    return false;
  }
}
