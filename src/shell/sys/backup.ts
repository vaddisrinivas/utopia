import { router } from "expo-router";
import { isIOS } from "@utopia/util/platform";
import { toast } from "@utopia/core/ui";
import { BRAND } from "@utopia/util/brand";
import { changesTo, moments, pointAt, restoreAll } from "@utopia/device/restore";
import { comesShutText, makeBackup, needsKey, notIn, openWithKey, restoreApp, restoreBackup, shutText, type Backup } from "@utopia/device/backup";
import { accountName, accountOn, clientOf, connectAccount, forgetAccount, isAccount, listBackups, openTarget, plan, readBackup, setPlan, TARGETS, targetName, type Account, type Target } from "@utopia/device/backups";
import { asideList, asideText, bringBack } from "@utopia/device/aside";
import { backupProof, checkPicked, summaryText, zipSaved } from "../backupCheck";
import { kinds, pickEither, saveFiles } from "../backupFiles";
import { markIntro } from "../introState";
import { command } from "../commands";
import { sendFile } from "@utopia/sync/files";
import { library } from "@utopia/device/device";
import { loseAll } from "@utopia/sync/devicesync";
import { tell } from "@utopia/util/changes";
import { UserError } from "@utopia/util/say";
import { ops, provide, system } from "../capabilities";
import { said, w } from "../strings/localize";
import { locale, t } from "../strings";
import { one, lazyApp } from "./kit";
const app = lazyApp("backup");
let file: Backup | null = null, sure = false, found: string[] | null = null; // the picked backup, whether Replace was pressed once, the backups listed there
const first = (e: unknown) => { throw new Error(said(e, false)); }; // toasted: its first line, as before
const when = (at: number) => new Date(at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
const dateOf = (name: string) => { const [y, mo, d, h = "000000"] = name.replace(/^utopia-backup-|\.json$/g, "").split("-"); return when(new Date(+y, +mo - 1, +d, +h.slice(0, 2), +h.slice(2, 4)).getTime()); };
/** "Not in this backup: 2 pictures, 1 recording." and how to keep them; "" when nothing is left out. */
export function notInText(b: Pick<Backup, "data" | "workspace" | "unsealed">) {
  const shut = (b.unsealed ?? []).map((id) => w("{name} is locked: unlock it first", { name: library.get(id)?.name ?? id })).join(" ");
  const n = notIn(b), what = kinds(n);
  if (!what) return shut;
  return [t("backup.notIn", { what }), kinds({ ...n, workspace: 0 }) && t("backup.keepFiles"), n.workspace && t("backup.keepWorkspace"), shut].filter(Boolean).join(" ");
}
const on = (to: Target) => (to === "file" ? true : to === "folder" ? !!targetName("folder") : accountOn(to));
const sub = (to: Target) => (to === "file" ? t("backup.fileSub") : to === "folder" ? (on(to) ? t("backup.folderSub") : t("backup.noFolder")) : on(to) ? t("backup.cloudSub", { app: BRAND.name }) : t("backup.off"));
const run = async (id: string, value?: unknown) => {
  const r = await command(id, value === undefined ? {} : { value });
  if (!r.ok) first(new Error(r.text));
};
/** The chosen place, when it is an account with a sign-in of its own. */
const cloud = (): Account | null => { const { to } = plan(); return isAccount(to) ? to : null; };
/** The backups at the chosen place; with a name, that one, picked to restore. */
const there = async (name?: string) => {
  const { to } = plan(), s = to !== "file" && (await openTarget(to, true));
  if (!s) throw new Error(t("backup.off"));
  if (!name) return void (found = await listBackups(s));
  sure = false;
  file = await readBackup(s, name);
};

/** ": Milk, Bread": the entries by what they say. An app's own keys ("draft", "ui") and an entry with nothing but numbers are only counted. */
const named = (b: Backup, c: { id: string; added: string[]; removed: string[]; changed: string[] }) => {
  const keys = new Set([b.data[c.id], library.data(c.id)].flatMap((d) => Object.keys(d ?? {}))), names = [...c.added, ...c.removed, ...c.changed].filter((x) => !keys.has(x) && !/^[{[]/.test(x));
  return names.length ? `: ${names.slice(0, 5).join(", ")}` : "";
};

/** The last backup, how its check went, and why the last automatic one failed. */
export const lastText = () => {
  const p = plan(), proof = backupProof(), told = p.bad && new UserError(p.bad.msg, p.bad.values).message.split("\n")[0] === p.fail?.msg; // one reason, said once
  return (p.last ? t(p.last.verified && proof.state === "good" ? "backup.verified" : "backup.last", { when: when(p.last.at), to: p.last.to }) : t("backup.none")) + (p.fail && !told ? ` · ${t("backup.failed", { msg: p.fail.msg })}` : "") + (proof.said ? ` · ${proof.said}` : "");
};
/** What a backup made now would leave out, in words; "" when nothing. */
export const leftOut = (made = makeBackup()) => [notInText(made), shutText(made)].filter(Boolean).join(" ");
/** Settings › Backup: everything in one file, kept where you choose, by hand or daily or weekly; merged in or replacing what's here. Never keys, logins or the sync code. */
provide("backup", "The backup plan (where, how often, sealed), the backups found there and the picked one to restore", () => {
  const p = plan(), c = cloud(), name = c ? accountName(c) : "", made = makeBackup(), now = leftOut(made), gone = file && !file.past ? [comesShutText(file), notInText(file)].filter(Boolean).join(" ") : "";
  return {
    plan: one(!file, {}), // what a backup is made with; put away while one to restore is chosen, so the choice is what the screen shows
    targets: TARGETS.map((id) => ({
      id, on: p.to === id, icon: p.to === id ? "radio-button-checked" : "radio-button-unchecked", sub: sub(id),
      title: id === "folder" ? targetName("folder") || w("A folder") : id === "file" ? t("backup.file") : accountName(id),
      label: `${t("backup.to")} ${id === "file" ? t("backup.file") : targetName(id) || "a folder"}`,
    })),
    connect: one(c && !on(c), { label: t("backup.connect", { name }), ask: one(c && !clientOf(c), { hint: t("backup.clientId", { name }) }) }),
    disconnect: one(c && on(c), { label: t("backup.disconnect", { name }) }),
    every: (["off", "day", "week"] as const).map((id) => ({ id, label: t(id === "off" ? "backup.never" : id === "day" ? "backup.day" : "backup.week"), variant: p.every === id ? "primary" : "borderless", ok: true })),
    note: [p.to === "file" ? t("backup.autoSlot") : t("backup.autoAbout", { keep: p.keep }), isIOS() && p.every !== "off" && w("On iPhone and iPad, automatic backups run while Utopia is open or left open in the background. One that is overdue starts soon after you open Utopia.")].filter(Boolean).join(" "),
    seal: p.seal,
    last: lastText(),
    missing: one(now, { text: now }), files: one(kinds({ ...notIn(made), workspace: 0 }), {}),
    ready: on(p.to), needsKey: one(needsKey()), lose: one(loseAll(library.syncConfig()), { text: loseAll(library.syncConfig()) }),
    find: one(p.to !== "file", { ok: on(p.to) }),
    found: (found ?? []).map((n) => ({ name: n, title: dateOf(n), label: w("Restore the backup from {p1}", { p1: dateOf(n) }) })),
    nothing: one(found && !found.length, {}), aside: asideList().map((a) => ({ ...a, open: w("Open {what}", { what: a.title }), bring: one(a.back, { key: a.key, label: w("Bring back {what}", { what: a.title }) }) })),
    moments: [...new Map(moments().map((at) => [when(at), at]))].slice(0, 8).map(([time, at]) => ({ at, label: t("backup.moment", { when: time }) })), // one per shown minute: its oldest, from before all its changes
    file: file ? [{ apps: changesTo(file).map((c) => ({ id: c.id, label: t("backup.change", { name: c.name, added: c.added.length, removed: c.removed.length, changed: c.changed.length }) + named(file!, c) })), summary: summaryText(file) + (file.at ? t("backup.from", { date: new Date(file.at).toLocaleDateString(locale()) }) : ""), sure: one(sure, {}), unsure: one(!sure, {}), gone: one(gone, { text: gone }) }] : [],
  };
}, { reset: () => void ((file = null), (sure = false), (found = null)) });
ops("backup", {
  removed: ["Open the removed apps list", "", () => router.push("/removed")],
  to: ["Choose where backups go: file, folder, onedrive or dropbox", "v:string", async (a) => (await run("backup_to", a.v), void (found = null))],
  every: ["Choose how often to back up: off, day or week", "v:string", (a) => run("backup_every", a.v)],
  seal: ["Switch sealing keys with the sync code on or off", "", () => setPlan({ seal: !plan().seal })],
  connect: ["Sign in to the chosen cloud account; returns an empty string so the typed client id clears", "client?:string", async (a) => {
    const c = cloud()!;
    toast(w("{name} connected", { name: await connectAccount(c, clientOf(c) || String(a.client ?? "")).catch(first) }));
    return "";
  }, "string"],
  disconnect: ["Forget the chosen cloud account", "", () => (forgetAccount(cloud()!), void (found = null))],
  save: ["Back up now to the chosen place", "", async () => {
    await run("backup_now");
    found = null;
    toast(t("backup.exported", { to: targetName(plan().to) }));
  }],
  find: ["List the backups at the chosen place", "", () => there().catch(first)],
  read: ["Read one backup from the chosen place, to restore", "name:string", (a) => there(String(a.name)).catch(first)],
  pick: ["Pick a backup file from this device", "", () => ((sure = false), pickEither().then((b) => { if (b && "file" in b) file = b.file; else if (b) toast(b.said); }, first))],
  files: ["Save the photos, recordings and other files the backup leaves out, in a file of their own", "", async () => { const how = await saveFiles(plan().seal).catch(first); if (how) { zipSaved(); toast(how); } }],
  check: ["Check a backup file, or the file of photos and recordings beside one, without taking anything in", "", async () => { const how = await checkPicked().catch(first); if (how) toast(how); }],
  key: ["Open the backup that no key here opened with the recovery key; returns an empty string so the typed key clears", "key:string", async (a) => ((file = (await openWithKey(String(a.key)).catch(first)) ?? file), ""), "string"],
  restore: ["Bring the picked backup back by merging it in or replacing what is here", "how:string", (a) => {
    if (!file) return; // a second tap: the first one brought it back
    try { restoreBackup(file, a.how === "replace" ? "replace" : "merge"); } catch (e) { first(e); }
    toast(a.how === "replace" ? t("backup.replaced") : t("backup.merged"));
    markIntro(); // back in: the welcome has nothing left to ask
    file = null;
    sure = false;
    tell();
  }],
  moment: ["Pick a time to go back to (from History)", "at:number", (a) => void ((sure = false), (file = pointAt(Number(a.at))))],
  putback: ["Put every app back as it was in the picked backup or time; History keeps what it replaces", "", () => {
    if (!file) return;
    const n = restoreAll(file);
    file = null;
    toast(t("backup.backed", { n }));
    tell();
  }],
  show: ["Save or share the text of something set aside", "key:string", (a) => { try { return sendFile("utopia-set-aside.json", asideText(String(a.key)), "application/json"); } catch (e) { first(e); } }],
  bring: ["Bring back something set aside", "key:string", (a) => { try { file = bringBack(String(a.key)) ?? file; sure = false; } catch (e) { first(e); } tell(); }],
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
