import { router } from "expo-router";
import { toast } from "../../renderer/ui";
import { BRAND } from "../../brand";
import { changesTo, moments, pointAt, restoreAll } from "../../../packages/device/restore";
import { pickBackup, preview, restoreApp, restoreBackup, type Backup } from "../../../packages/sync/backup";
import { listBackups, openTarget, plan, readBackup, setPlan, TARGETS, targetName, type Target } from "../../../packages/sync/backups";
import { bakedClient, cloudOn, CLOUDS, connectCloud, forgetCloud, type Cloud } from "../../../packages/sync/clouds";
import { command } from "../commands";
import { tell } from "../undo";
import { t } from "../strings";
import app from "../../../apps/system/backup.utopia.json";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
import { locale } from "../strings";
import { one } from "./kit";
let file: Backup | null = null, sure = false, found: string[] | null = null; // the picked backup, whether Replace was pressed once, the backups listed there
const first = (e: unknown) => { throw new Error((e as Error).message.split("\n")[0]); }; // toasted: its first line, as before
const when = (at: number) => new Date(at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
const dateOf = (name: string) => { const [y, mo, d, h = "000000"] = name.replace(/^utopia-backup-|\.json$/g, "").split("-"); return when(new Date(+y, +mo - 1, +d, +h.slice(0, 2), +h.slice(2, 4)).getTime()); };
const on = (to: Target) => (to === "file" ? true : to === "folder" ? !!targetName("folder") : cloudOn(to));
const sub = (to: Target) => (to === "file" ? t("backup.fileSub") : to === "folder" ? (on(to) ? t("backup.folderSub") : t("backup.noFolder")) : on(to) ? t("backup.cloudSub", { app: BRAND.name }) : t("backup.off"));
const run = async (id: string, value?: unknown) => {
  const r = await command(id, value === undefined ? {} : { value });
  if (!r.ok) first(new Error(r.text));
};
/** The chosen place, when it is an account with a sign-in of its own. */
const cloud = (): Cloud | null => { const { to } = plan(); return to === "onedrive" || to === "dropbox" ? to : null; };
/** The backups at the chosen place; with a name, that one, picked to restore. */
const there = async (name?: string) => {
  const { to } = plan(), s = to !== "file" && (await openTarget(to, true));
  if (!s) throw new Error(t("backup.off"));
  if (!name) return void (found = await listBackups(s));
  sure = false;
  file = await readBackup(s, name);
};

/**
 * Settings › Backup: everything in one file, kept where you choose (a file here, your Storage folder, OneDrive or Dropbox), by hand or
 * daily or weekly. Bring one back from that place or any file, by merging it in or replacing what's here. Keys go in sealed with the sync code, never the code.
 */
provide("backup", "The backup plan (where, how often, sealed), the backups found there and the picked one to restore", () => {
  const p = plan(), c = cloud(), name = c ? CLOUDS[c].name : "";
  return {
    targets: TARGETS.map((id) => ({
      id, on: p.to === id, icon: p.to === id ? "radio-button-checked" : "radio-button-unchecked", sub: sub(id),
      title: id === "folder" ? targetName("folder") || w("A folder") : id === "file" ? t("backup.file") : CLOUDS[id].name,
      label: `${t("backup.to")} ${id === "file" ? t("backup.file") : targetName(id) || "a folder"}`,
    })),
    connect: one(c && !on(c), { label: t("backup.connect", { name }), ask: one(c && !bakedClient(c), { hint: t("backup.clientId", { name }) }) }),
    disconnect: one(c && on(c), { label: t("backup.disconnect", { name }) }),
    every: (["off", "day", "week"] as const).map((id) => ({ id, label: t(id === "off" ? "backup.never" : id === "day" ? "backup.day" : "backup.week"), variant: p.every === id ? "primary" : "borderless", ok: p.to !== "file" || id === "off" })),
    note: p.to === "file" ? t("backup.autoFile") : t("backup.autoAbout", { keep: p.keep }),
    seal: p.seal,
    last: (p.last ? t(p.last.verified ? "backup.verified" : "backup.last", { when: when(p.last.at), to: p.last.to }) : t("backup.none")) + (p.fail ? ` · ${t("backup.failed", { msg: p.fail.msg })}` : ""),
    ready: on(p.to),
    find: one(p.to !== "file", { ok: on(p.to) }),
    found: (found ?? []).map((n) => ({ name: n, title: dateOf(n), label: w("Restore the backup from {p1}", { p1: dateOf(n) }) })),
    nothing: one(found && !found.length, {}),
    moments: moments().slice(0, 8).map((at) => ({ at, label: t("backup.moment", { when: when(at) }) })),
    file: file ? [{ apps: changesTo(file).map((c) => ({ id: c.id, label: t("backup.change", { name: c.name, added: c.added.length, removed: c.removed.length, changed: c.changed.length }) + ": " + [...c.added, ...c.removed, ...c.changed].slice(0, 5).join(", ") })), summary: t("backup.summary", preview(file)) + (file.at ? t("backup.from", { date: new Date(file.at).toLocaleDateString(locale()) }) : ""), sure: one(sure, {}), unsure: one(!sure, {}) }] : [],
  };
}, { reset: () => void ((file = null), (sure = false), (found = null)) });
ops("backup", {
  removed: ["Open the removed apps list", "", () => router.push("/removed")],
  to: ["Choose where backups go: file, folder, onedrive or dropbox", "v:string", async (a) => (await run("backup_to", a.v), void (found = null))],
  every: ["Choose how often to back up: off, day or week", "v:string", (a) => run("backup_every", a.v)],
  seal: ["Switch sealing keys with the sync code on or off", "", () => setPlan({ seal: !plan().seal })],
  connect: ["Sign in to the chosen cloud account; returns an empty string so the typed client id clears", "client?:string", async (a) => {
    const c = cloud()!;
    toast(w("{name} connected", { name: await connectCloud(c, bakedClient(c) || String(a.client ?? "")).catch(first) }));
    return "";
  }, "string"],
  disconnect: ["Forget the chosen cloud account", "", () => (forgetCloud(cloud()!), void (found = null))],
  save: ["Back up now to the chosen place", "", async () => {
    await run("backup_now");
    found = null;
    toast(t("backup.exported", { to: targetName(plan().to) }));
  }],
  find: ["List the backups at the chosen place", "", () => there().catch(first)],
  read: ["Read one backup from the chosen place, to restore", "name:string", (a) => there(String(a.name)).catch(first)],
  pick: ["Pick a backup file from this device", "", () => ((sure = false), pickBackup().then((b) => void (b && (file = b)), first))],
  restore: ["Bring the picked backup back by merging it in or replacing what is here", "how:string", (a) => {
    let shut = 0;
    try { shut = restoreBackup(file!, a.how === "replace" ? "replace" : "merge"); } catch (e) { first(e); }
    toast(shut ? t("backup.shut", { n: shut }) : a.how === "replace" ? t("backup.replaced") : t("backup.merged"));
    file = null;
    sure = false;
    tell();
  }],
  moment: ["Pick a time to go back to (from History)", "at:number", (a) => void ((sure = false), (file = pointAt(Number(a.at))))],
  putback: ["Put every app back as it was in the picked backup or time; History keeps what it replaces", "", () => {
    const n = restoreAll(file!);
    file = null;
    toast(t("backup.backed", { n }));
    tell();
  }],
  sure: ["Mark Replace as pressed once", "on?:boolean", (a) => void (sure = !!a.on)],
  drop: ["Forget the picked backup", "", () => void (file = null)],
  app: ["Restore one app as it was in the picked backup (History keeps what it replaces)", "id:string", (a) => {
    const id = String(a.id);
    try { restoreApp(file!, id); } catch (e) { first(e); }
    toast(t("backup.appRestored", { name: file!.apps[id].name }));
    tell();
  }],
});
export const backup = system("backup", app, () => ({ more: plan().seal }));
