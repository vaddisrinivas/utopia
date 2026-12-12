import { router } from "expo-router";
import { toast } from "../../renderer/ui";
import { BRAND } from "../../brand";
import { counts } from "../../utopia/device";
import { pickBackup, preview, restoreApp, restoreBackup, type Backup } from "../../utopia/backup";
import { listBackups, openTarget, plan, readBackup, setPlan, TARGETS, targetName, type Target } from "../../utopia/backups";
import { bakedClient, cloudOn, CLOUDS, connectCloud, forgetCloud, type Cloud } from "../../utopia/clouds";
import { command } from "../commands";
import { tell } from "../undo";
import { t } from "../strings";
import app from "../../../apps/system/backup.utopia.json";
import { seeded, type Sys } from "./kit";

import { w } from "../strings/localize";
import { locale } from "../strings";
let file: Backup | null = null, sure = false, found: string[] | null = null; // the picked backup, whether Replace was pressed once, the backups listed there
const first = (e: unknown) => { throw new Error((e as Error).message.split("\n")[0]); }; // toasted: its first line, as before
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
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
export const backup: Sys = {
  get app() { return seeded(app, { more: plan().seal }); },
  reset: () => void ((file = null), (sure = false), (found = null)),
  state: () => {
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
      file: file ? [{ apps: Object.entries(file.apps).map(([id, a]) => ({ id, label: t("backup.appRow", { name: a.name, items: counts(file!.data[id]).reduce((n, [, k]) => n + k, 0) }) })), summary: t("backup.summary", preview(file)) + (file.at ? t("backup.from", { date: new Date(file.at).toLocaleDateString(locale()) }) : ""), sure: one(sure, {}), unsure: one(!sure, {}) }] : [],
    };
  },
  ops: {
    removed: () => router.push("/removed"),
    to: async (a) => (await run("backup_to", a.v), void (found = null)),
    every: (a) => run("backup_every", a.v),
    seal: () => setPlan({ seal: !plan().seal }),
    connect: async (a) => { // returns "" so the typed client id is cleared only once it worked
      const c = cloud()!;
      toast(w("{name} connected", { name: await connectCloud(c, bakedClient(c) || String(a.client ?? "")).catch(first) }));
      return "";
    },
    disconnect: () => (forgetCloud(cloud()!), void (found = null)),
    save: async () => {
      await run("backup_now");
      found = null;
      toast(t("backup.exported", { to: targetName(plan().to) }));
    },
    find: () => there().catch(first),
    read: (a) => there(String(a.name)).catch(first),
    pick: () => ((sure = false), pickBackup().then((b) => void (b && (file = b)), first)),
    restore: (a) => {
      let shut = 0;
      try { shut = restoreBackup(file!, a.how === "replace" ? "replace" : "merge"); } catch (e) { first(e); }
      toast(shut ? t("backup.shut", { n: shut }) : a.how === "replace" ? t("backup.replaced") : t("backup.merged"));
      file = null;
      sure = false;
      tell();
    },
    sure: (a) => void (sure = !!a.on),
    drop: () => void (file = null),
    /** One app as it was when this backup was made (a point in time); History keeps what it replaces. */
    app: (a) => {
      const id = String(a.id);
      try { restoreApp(file!, id); } catch (e) { first(e); }
      toast(t("backup.appRestored", { name: file!.apps[id].name }));
      tell();
    },
  },
};
