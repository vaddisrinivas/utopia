// Backups somewhere you keep them: this device (a file), your Storage folder (a picked folder, WebDAV, Drime or Google
// Drive, whichever Storage uses), OneDrive or Dropbox (clouds.ts). By hand, or daily or weekly on their own: checked with
// the schedules (schedule.ts: at start, on return, every minute) and in phones' background runs (background.ts).
import { tryParse } from "@utopia/util/json";
import { backupText, exportBackup, makeBackup, parseBackup, shutIn, shutText, waitForKey, type Backup } from "@utopia/device/backup";
import { localDay, pad2 } from "@utopia/util/date";
import { HOUR, passed } from "@utopia/util/recur";
import { since } from "@utopia/util/time";
import { appData, googleClientId, googleOn, signInGoogle } from "@utopia/runtime/session/drive";
import { bakedClient, CLOUDS, cloudOn, connectCloud, forgetCloud, openCloud, type Cloud } from "@utopia/sync/clouds";
import { library } from "@utopia/util/libraryPort";
import type { Store } from "@utopia/sync/folder";
import { log } from "@utopia/net/log";
import { homeStore, storeNote, type HomeStore } from "@utopia/sync/sealed";
import { openFolder } from "@utopia/sync/store";
import { t, UserError, w } from "@utopia/util/say";
import { ls } from "@utopia/util/store";

export type Account = Cloud | "google";
export type Target = "file" | "folder" | Account;
export const TARGETS: Target[] = ["file", "folder", "onedrive", "dropbox", "google"];
/** This device's choice (never synced: each device backs up itself on its own schedule). `last` and `fail` are what happened. */
export type Plan = { to: Target; every: "off" | "day" | "week"; keep: number; seal: boolean; last?: { at: number; to: string; verified?: boolean }; fail?: { at: number; msg: string } };
const KEY = "utopia:autoBackup";

export function plan(): Plan {
  let p: Partial<Plan> = {};
  try { p = JSON.parse(ls().getItem(KEY) ?? "{}") ?? {}; } catch { /* a damaged one starts over */ }
  return { to: "file", every: "week", keep: 10, seal: false, ...p };
}
export const setPlan = (p: Partial<Plan>) => ls().setItem(KEY, JSON.stringify({ ...plan(), ...p }));

/** The local slot: the newest automatic backup kept on this device when no folder or account is chosen (a file export needs a tap, so it can't run by itself). One copy, replaced each run; skipped past SLOT_MAX so it can't fill the browser's storage. */
export const SLOT_KEY = "utopia:backupSlot", SLOT_MAX = 1_500_000;
export const readSlot = () => ls().getItem(SLOT_KEY);
export function writeSlot(text: string) {
  if (text.length > SLOT_MAX) throw new UserError("Too big to keep a copy on this device; pick a folder or account in Settings › Backup");
  parseBackup(text); // opened first, as a store's is: one that won't open never takes the good copy's place
  ls().setItem(SLOT_KEY, text);
  if (readSlot() !== text) throw new UserError("Couldn't keep a copy on this device");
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

/** Which backups go, by name: of those this device wrote (`mine`, in that order) and that are `there`, all but the last `keep`. Never by the date in the name: after a clock that was ahead the one just written would go. Every other one stays, with whatever it names. */
export const outOf = (mine: string[], there: string[], keep: number) => mine.filter((n) => there.includes(n)).slice(0, -Math.max(1, keep));

/** Writes one, reads it back and opens it (a sealed one proves its key; every app is checked), then trims this device's own to the last `keep` written (to the service's trash where it has one: Drive, OneDrive, Dropbox). Its name. */
export async function backupTo(s: HomeStore, text: string, keep = 10, now = new Date()) {
  const name = timedName(now), cut = made(PART).filter((n) => n !== name), left = (l: string[]) => ls().setItem(PART, JSON.stringify(l));
  left([...cut, name]);
  await s.write(name, text);
  if ((await s.read(name)) !== text) throw new UserError("Couldn't save {name} to {where}", { name, where: s.name });
  parseBackup(text); // what was just read back must open: a backup that won't restore is no backup, and the old ones stay
  left(cut);
  for (const n of cut) await s.remove(n).then(() => left(made(PART).filter((x) => x !== n)), () => undefined);
  const mine = new Set([...made().filter((n) => n !== name), name]), record = () => ls().setItem(MADE, JSON.stringify([...mine]));
  record();
  await s.renew?.(); // a storage may hold backups only: no folder round ever moves them there
  for (const old of outOf([...mine], await listBackups(s), keep)) {
    await s.remove(old);
    mine.delete(old);
    record();
  }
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

/** Backs up now to the chosen target, and remembers when and where. */
export async function backupNow(ask = false, auto = false, now = Date.now()) {
  const p = plan();
  if (p.to === "file" && auto) writeSlot(backupText(p.seal, 0));
  else if (p.to === "file") {
    if (!(await exportBackup(p.seal))) throw new UserError("Nothing was saved, so there is no new backup");
  } else {
    const s = await openTarget(p.to, ask);
    if (!s) throw new UserError("Connect {target} first", { target: targetName(p.to) || "a folder" });
    await backupTo(s, backupText(p.seal), p.keep);
  }
  setPlan({ last: { at: now, to: targetName(p.to), verified: p.to !== "file" || auto }, fail: undefined }); // a store's backup was read back and opened; a file went out of reach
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

let busy = false;
/** The automatic run: once when due. Never with an empty library (not loaded yet, or wiped), so it can't trim good backups away. */
export async function autoBackup(now = Date.now()) {
  const p = plan();
  if (busy || !(due(p, now) || dueSlot(p, now)) || !library.ids().length) return false;
  busy = true;
  try {
    sayShut();
    await backupNow(false, true, now);
    return true;
  } catch (e) {
    const msg = (e as Error).message.split("\n")[0];
    setPlan({ fail: { at: now, msg } });
    log("", "sync", `automatic backup: ${msg}`);
    if (p.fail?.msg !== msg) library.note({ app: "utopia", title: w("Backup"), body: t("backup.failed").replace("{msg}", w(msg)) }); // said once per problem, not on every retry
    return false;
  } finally {
    busy = false;
  }
}
