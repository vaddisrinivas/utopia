// A reminder follows its entry, in one place: an app says which date and title its rows are reminded by (`x-utopia-reminds`), and
// every change to its data sets them again from the rows. So an untick, a rename, a delete or a done mark ends the old one, undo
// and restore bring it back, and a device that only received the entry by sync sets its own.
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { nextStart, notifyRepeat } from "@utopia/blocks/calendar";
import { appOnScreen } from "@utopia/ai/here";
import { mayNow } from "@utopia/device/askFirst";
import { library } from "@utopia/device/device";
import { nameOf } from "@utopia/runtime/perms";
import { startData } from "@utopia/runtime/demoData";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { isLocked, mayShow, openRows } from "@utopia/runtime/shut";
import { isSealed } from "@utopia/sync/applock";
import { desktop } from "@utopia/sync/desktop";
import { remind, reminders, when } from "./reminders";

type Rule = { on: string; title: string; done?: string; time?: string; lead?: number };

/** When a row rings: the morning of its date; with a start time, `lead` seconds before each coming start of it. */
function rings(row: Row, rule: Rule, name: string) {
  const on = String(row[rule.on] ?? ""), time = String((rule.time && row[rule.time]) || "");
  if (!time) return { at: when(on).getTime(), body: `${name} reminder` };
  const e = { date: on, time, rule: row.rule }, lead = (rule.lead ?? 0) * 1000, start = nextStart(e, Date.now() + lead);
  return { at: start === null ? NaN : start - lead, body: `Starts at ${time}`, repeat: notifyRepeat(e) };
}
type Row = Record<string, unknown> & { id?: unknown };
const OWN = "row:"; // the ids set here; an app's own notify ids are left alone

type Due = { at: number; body: string; repeat?: ReturnType<typeof notifyRepeat> };
const ends = (row: Row, rule: Rule) => row.remind !== true || row.done === true || !!(rule.done && row[rule.done] === true);
/** While the app may not remind (an update brought reminders, or it opened with everything off): what is set and still rings when it should stays, the rest goes. Whether the row needs the yes. */
async function heldBack(app: string, ids: [id: string, old: string], due: Due, over: boolean, keep: Set<string>, saved: boolean) {
  const set = reminders().find((r) => r.app === app && ids.includes(r.id));
  if (set && !over && set.at === due.at) return void keep.add(set.id);
  if (set) await remind({ cancel: set.id }, app);
  return !over && due.at > Date.now() && (saved || !!set);
}
type Round = { pkg: UtopiaPackage; app: string; keep: Set<string>; off: boolean; saved: boolean; /** locked: said without its words */ shut: boolean };
/** One entry's reminder: set, changed or taken away. Whether it needs the person's yes first. */
async function followRow({ pkg, app, keep, off, saved, shut }: Round, list: string, rule: Rule, row: Row): Promise<boolean> {
  if (row?.id == null || row.remind === undefined) return false;
  const name = String(row[rule.title] ?? ""), id = `${OWN}${list}:${row.id}`, due = rings(row, rule, pkg.name);
  const old = `${app}-${name}`; // set by name before reminders followed their entry
  if (off) return !!(await heldBack(app, [id, old], due, ends(row, rule), keep, saved));
  if (reminders().some((r) => r.app === app && r.id === old)) await remind({ cancel: old }, app);
  if (ends(row, rule) || !(due.at > Date.now())) return false;
  keep.add(id);
  await ring(app, id, shut || !openRows([row], app).length ? { title: pkg.name, body: "Locked: open the app to see it" } : { title: `${pkg.name}: ${name}`, body: due.body }, due, { list, id: String(row.id) });
  return false;
}
const unsaid = (app: string) => isLocked(app) || !mayShow(app, "here");
const rowsIn = (v: unknown) => (Array.isArray(v) ? v : []) as Row[];
const rulesOf = (pkg: UtopiaPackage | null) => (pkg?.utopia as { "x-utopia-reminds"?: Record<string, Rule> } | undefined)?.["x-utopia-reminds"];
async function follow(app: string, saved: boolean) {
  const pkg = library.get(app), rules = rulesOf(pkg), data = library.data(app);
  if (!pkg || !rules || !library.granted(app) || (data && isSealed(data))) return; // removed (its reminders went with it) or not readable now
  const all = (data ?? startData(pkg)) as Record<string, unknown>, round: Round = { pkg, app, keep: new Set(), off: library.openAsks(app).includes("permissions:notify"), saved, shut: unsaid(app) };
  let ask = false;
  for (const [list, rule] of Object.entries(rules))
    for (const row of rowsIn(all[list])) ask = (await followRow(round, list, rule, row)) || ask;
  for (const r of reminders()) if (r.app === app && r.id.startsWith(OWN) && !round.keep.has(r.id)) await remind({ cancel: r.id }, app);
  if (ask) void askToRemind(app, pkg.name);
}
async function ring(app: string, id: string, shown: { title: string; body: string }, due: Due, item: { list: string; id: string }) {
  if (reminders().some((r) => r.app === app && r.id === id && r.title === shown.title && r.body === shown.body && r.at === due.at)) return;
  await remind({ id, ...shown, at: new Date(due.at).toISOString(), repeat: due.repeat, item }, app);
}
/** A reminder waits for the yes: asked on the app's screen, else (or after a no) said in the inbox. */
async function askToRemind(app: string, name: string) {
  const no = appOnScreen() === app ? await mayNow(app, ["permissions:notify"]) : `may not use ${nameOf("notify")}: turn it on in Settings`;
  if (no) library.note({ app, title: name, body: `${name} ${no}`, key: `${app}/reminder` });
  else soon(app, true);
}

/** Whether a reminder set here can ring, asking the first time, as reminders.ts does on each kind of device. */
export async function canRing(): Promise<boolean> {
  if (Platform.OS !== "web") return (await Notifications.requestPermissionsAsync()).granted;
  const m = await desktop();
  if (m?.has("notify")) return m.call<boolean>("notify", { ask: true });
  const N = globalThis.Notification;
  return (N?.permission === "default" ? await N.requestPermission() : N?.permission) === "granted";
}

let busy: Promise<unknown> = Promise.resolve();
/** Resolves once every change so far has been followed. */
export const followed = () => busy;
const soon = (app: string, saved = false) => void (busy = busy.then(() => follow(app, saved)).catch((e: Error) => { // notifications off: the entry is saved, and the person is told
  library.note({ app, title: library.get(app)?.name ?? "Reminder", body: e.message, key: `${app}/reminder` });
}));
/** Start-up: follows every save, install, removal and sync from here on. */
export const followEntries = () => library.onChange((c) => (c.why === "sync" ? library.ids().forEach((id) => soon(id)) : soon(c.id, c.why === "save")));
