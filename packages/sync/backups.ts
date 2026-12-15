// Backups somewhere you keep them: this device (a file), your Storage folder (a picked folder, WebDAV, Drime or Google
// Drive, whichever Storage uses), OneDrive or Dropbox (clouds.ts). By hand, or daily or weekly on their own: checked with
// the schedules (schedule.ts: at start, on return, every minute) and in phones' background runs (background.ts).
import { backupText, exportBackup, parseBackup } from "./backup";
import { CLOUDS, openCloud, type Cloud } from "./clouds";
import { library } from "../device/device";
import type { Store } from "./folder";
import { log } from "../device/log";
import { homeStore } from "./sealed";
import { openFolder } from "../../packages/native/store";

export type Target = "file" | "folder" | Cloud;
export const TARGETS: Target[] = ["file", "folder", "onedrive", "dropbox"];
/** This device's choice (never synced: each device backs up itself on its own schedule). `last` and `fail` are what happened. */
export type Plan = { to: Target; every: "off" | "day" | "week"; keep: number; seal: boolean; last?: { at: number; to: string; verified?: boolean }; fail?: { at: number; msg: string } };
const KEY = "utopia:autoBackup", HOUR = 3_600_000, PERIOD = { day: 24 * HOUR, week: 7 * 24 * HOUR };

export function plan(): Plan {
  let p: Partial<Plan> = {};
  try { p = JSON.parse(globalThis.localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* a damaged one starts over */ }
  return { to: "file", every: "off", keep: 10, seal: false, ...p };
}
export const setPlan = (p: Partial<Plan>) => globalThis.localStorage.setItem(KEY, JSON.stringify({ ...plan(), ...p }));

/** A target's name in words: the Storage folder's own name ("Google Drive", "Drime", a host, a folder). */
export const targetName = (t: Target) => (t === "file" ? "this device" : t === "folder" ? (globalThis.localStorage.getItem("utopia:folderName") ?? "") : CLOUDS[t].name);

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
  if ((await s.read(name)) !== text) throw new Error(`Couldn't save ${name} to ${s.name}`);
  parseBackup(text); // what was just read back must open: a backup that won't restore is no backup, and the old ones stay
  for (const old of (await listBackups(s)).slice(Math.max(1, keep))) await s.remove(old);
  return name;
}
export const readBackup = async (s: Store, name: string) => {
  const t = await s.read(name);
  if (t == null) throw new Error(`${name} is still uploading. Try again in a minute.`);
  return parseBackup(t);
};

/** The target as a Store; `ask` may show a sign-in or a permission prompt (a tap). Null when it isn't connected. */
export const openTarget = async (t: Exclude<Target, "file">, ask = false): Promise<Store | null> => homeStore(t === "folder" ? await openFolder(ask) : openCloud(t), library.vaultCode());

/** Backs up now to the chosen target, and remembers when and where. */
export async function backupNow(ask = false) {
  const p = plan();
  if (p.to === "file") await exportBackup(p.seal);
  else {
    const s = await openTarget(p.to, ask);
    if (!s) throw new Error(`Connect ${targetName(p.to) || "a folder"} first`);
    await backupTo(s, backupText(p.seal), p.keep);
  }
  setPlan({ last: { at: Date.now(), to: targetName(p.to), verified: p.to !== "file" }, fail: undefined }); // a store's backup was read back and opened; a file went out of reach
}

/** Due: on, not a file (that needs a tap), a period since the last (an hour's slack, so daily stays daily), not failed within the hour. */
export const due = (p: Plan, now = Date.now()) =>
  p.every !== "off" && p.to !== "file" && now - (p.last?.at ?? 0) >= PERIOD[p.every] - HOUR && !(p.fail && now - p.fail.at < HOUR);

let busy = false;
/** The automatic run: once when due. Never with an empty library (not loaded yet, or wiped), so it can't trim good backups away. */
export async function autoBackup(now = Date.now()) {
  const p = plan();
  if (busy || !due(p, now) || !library.ids().length) return false;
  busy = true;
  try {
    await backupNow();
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
