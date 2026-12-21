// Backups somewhere you keep them: this device (a file), your Storage folder (a picked folder, WebDAV, Drime or Google
// Drive, whichever Storage uses), OneDrive or Dropbox (clouds.ts). By hand, or daily or weekly on their own: checked with
// the schedules (schedule.ts: at start, on return, every minute) and in phones' background runs (background.ts).
import { backupText, exportBackup, parseBackup } from "@utopia/device/backup";
import { appData, googleClientId, googleOn, signInGoogle } from "@utopia/runtime/session/drive";
import { bakedClient, CLOUDS, cloudOn, connectCloud, forgetCloud, openCloud, type Cloud } from "@utopia/sync/clouds";
import { library } from "@utopia/util/libraryPort";
import type { Store } from "@utopia/sync/folder";
import { log } from "@utopia/net/log";
import { homeStore } from "@utopia/sync/sealed";
import { openFolder } from "@utopia/sync/store";
import { UserError } from "@utopia/util/say";

export type Account = Cloud | "google";
export type Target = "file" | "folder" | Account;
export const TARGETS: Target[] = ["file", "folder", "onedrive", "dropbox", "google"];
/** This device's choice (never synced: each device backs up itself on its own schedule). `last` and `fail` are what happened. */
export type Plan = { to: Target; every: "off" | "day" | "week"; keep: number; seal: boolean; last?: { at: number; to: string; verified?: boolean }; fail?: { at: number; msg: string } };
const KEY = "utopia:autoBackup", HOUR = 3_600_000, PERIOD = { day: 24 * HOUR, week: 7 * 24 * HOUR };

const ls = () => globalThis.localStorage;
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
  ls().setItem(SLOT_KEY, text);
  if (readSlot() !== text) throw new UserError("Couldn't keep a copy on this device");
  parseBackup(text); // read back and opened, as for a store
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
const pad = (n: number) => String(n).padStart(2, "0");
/** One per run, to the second, in local time: utopia-backup-2026-12-09-071500.json. A day's file from Export sorts as that midnight. */
export const timedName = (d = new Date()) => `utopia-backup-${d.toLocaleDateString("en-CA")}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.json`;
const stamp = (n: string) => n.replace(/\D/g, "").padEnd(14, "0");
/** The backups in a store, newest first. Nothing else there (the library's own files, your files) counts. */
export const listBackups = async (s: Store) => (await s.list()).filter((n) => NAME.test(n)).sort((a, b) => stamp(b).localeCompare(stamp(a)));

/** Writes one, reads it back and opens it (a sealed one proves its key; every app is checked), then trims to the newest `keep` (to the service's trash where it has one: Drive, OneDrive, Dropbox). Its name. */
export async function backupTo(s: Store, text: string, keep = 10, now = new Date()) {
  const name = timedName(now);
  await s.write(name, text);
  if ((await s.read(name)) !== text) throw new UserError("Couldn't save {name} to {where}", { name, where: s.name });
  parseBackup(text); // what was just read back must open: a backup that won't restore is no backup, and the old ones stay
  for (const old of (await listBackups(s)).slice(Math.max(1, keep))) await s.remove(old);
  return name;
}
export const readBackup = async (s: Store, name: string) => {
  const t = await s.read(name);
  if (t == null) throw new UserError("{name} is still uploading. Try again in a minute.", { name });
  return parseBackup(t);
};

/** The target as a Store; `ask` may show a sign-in or a permission prompt (a tap). Null when it isn't connected. */
export const openTarget = async (t: Exclude<Target, "file">, ask = false): Promise<Store | null> => homeStore(t === "folder" ? await openFolder(ask) : t === "google" ? await appData(ask) : openCloud(t), library.vaultCode());

/** Backs up now to the chosen target, and remembers when and where. */
export async function backupNow(ask = false, auto = false) {
  const p = plan();
  if (p.to === "file" && auto) writeSlot(backupText(p.seal));
  else if (p.to === "file") await exportBackup(p.seal);
  else {
    const s = await openTarget(p.to, ask);
    if (!s) throw new UserError("Connect {target} first", { target: targetName(p.to) || "a folder" });
    await backupTo(s, backupText(p.seal), p.keep);
  }
  setPlan({ last: { at: Date.now(), to: targetName(p.to), verified: p.to !== "file" || auto }, fail: undefined }); // a store's backup was read back and opened; a file went out of reach
}

/** Due: on, not a file (that needs a tap), a period since the last (an hour's slack, so daily stays daily), not failed within the hour. */
export const due = (p: Plan, now = Date.now()) =>
  p.every !== "off" && p.to !== "file" && now - (p.last?.at ?? 0) >= PERIOD[p.every] - HOUR && !(p.fail && now - p.fail.at < HOUR);

/** Due for the local slot: the same schedule as `due`, for a plan whose place is "this device". */
export const dueSlot = (p: Plan, now = Date.now()) => p.to === "file" && due({ ...p, to: "folder" }, now);

let busy = false;
/** The automatic run: once when due. Never with an empty library (not loaded yet, or wiped), so it can't trim good backups away. */
export async function autoBackup(now = Date.now()) {
  const p = plan();
  if (busy || !(due(p, now) || dueSlot(p, now)) || !library.ids().length) return false;
  busy = true;
  try {
    await backupNow(false, true);
    return true;
  } catch (e) {
    const msg = (e as Error).message.split("\n")[0];
    setPlan({ fail: { at: now, msg } });
    log("", "sync", `automatic backup: ${msg}`);
    return false;
  } finally {
    busy = false;
  }
}
