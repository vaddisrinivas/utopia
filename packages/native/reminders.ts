import { shortId } from "@utopia/util/id";
import { firstTime } from "./pushTaps";
import * as Notifications from "expo-notifications";
import { Alert, AppState, Linking, Platform } from "react-native";
import { onRemoved } from "@utopia/util/removed";
import { onWake } from "@utopia/util/wake";
import type { Note } from "@utopia/device/device";
import { desktop, type Desktop } from "@utopia/sync/desktop";
import { repeatOf, type Repeat } from "@utopia/runtime/package";
import { digestAt, digestOf, NOTICE_DAYS, overCap, urgencyOf, whyNot, type Urgency } from "@utopia/device/attention";
import { log } from "@utopia/net/log";
import { UserError, w } from "@utopia/util/say";
import { isLocked, mayShow } from "@utopia/runtime/shut";
import { workOf } from "@utopia/net/manage";
import { heardHere, heldBy, mayOpen, onRules, unasked } from "@utopia/net/rules";
import { library } from "@utopia/util/libraryPort";
import { BRAND } from "@utopia/util/brand";
import { saveFailed } from "@utopia/sync/storage";
import type { VoiceAsk, VoiceDone } from "@utopia/device/voice";
import { ls } from "@utopia/util/store";
import { clockOf, DAY, momentOf, nextAfter, step, type Unit } from "@utopia/util/recur";

/**
 * Reminders apps set with {"native": "notify"}. The whole list lives per device in `utopia:reminders` (small, so the web keeps
 * it in real localStorage; never in a sync snapshot or backup). Phones: the OS holds the soonest 64 (iOS keeps no more), a running
 * repeat as one daily, weekly, monthly or yearly trigger, topped up each time Utopia opens. Web: a timer while a tab is open,
 * shown through the service worker. The Mac app (desktop/mac) holds them as a phone does, so they come with its window closed.
 * Whatever comes due lands in the inbox at its own time, on every platform.
 */
export type Reminder = { app: string; id: string; title: string; body: string; start: number; at: number; repeat?: Repeat; before?: number; v: string; image?: string; urgency?: Urgency; item?: { list: string; id: string }; wall?: Wall; /** when the last one of a locked app or a managed workspace rang: kept a day for its words and its task, which the notification doesn't have, and no reminder any more */ rang?: number } & Buttons;
/** A repeat's clock times (ADR 0133): no zone = wherever the device is; `in`: the zone the OS triggers were last set in. */
type Wall = { start: string; next: string; zone?: string; in: string };
/** A stored wall time that could not be converted here rides along untouched and is written back. */
type Stored = Reminder & { unread?: Wall };
/** What its buttons do (see `act`): `run` a request (notify_me), else the app's `done` / `log` action; Log and Reply add to its list without one. */
type Buttons = { run?: VoiceAsk; done?: string; log?: string };
type Inbox = (n: Omit<Note, "at">, at: number) => void;
type Slot = { id: string; at: number; trigger: Notifications.SchedulableNotificationTriggerInput; r: Reminder };
/** What `settle` ended since the start: Undo brings an item back without its app's actions, so its reminder comes back with it. */
const ended = new Map<string, Reminder>();
const KEY = "utopia:reminders", SAID = "utopia:exactAlarmsSaid", CAP = 64;
const web = () => Platform.OS === "web";
/** A wall-clock reminder read in the zone the device is in now. One that cannot be converted keeps its stored instants, never costing the others. */
function inZone(r: Reminder): Stored {
  const { wall, ...rest } = r ?? {};
  if (!wall) return r;
  try {
    const start = instant(Date.parse(`${wall.start}Z`), wall.zone), at = instant(Date.parse(`${wall.next}Z`), wall.zone);
    if (Number.isFinite(start) && Number.isFinite(at)) return { ...r, start, at };
  } catch { /* a zone this device does not know: read as stored, below */ }
  return { ...(rest as Reminder), unread: wall };
}
const stored = (): Stored[] => {
  try {
    const l = JSON.parse(ls().getItem(KEY) ?? "[]");
    return Array.isArray(l) ? l.map(inZone) : [];
  } catch {
    return [];
  }
};
export const reminders = (): Reminder[] => stored().filter((r) => !r.rang);
const rung = () => stored().filter((r) => r.rang && r.rang > Date.now() - DAY);
const save = (now: Reminder[], was: Reminder[] = rung()) => {
  const l = [...now, ...was];
  try {
    if (l.length) ls().setItem(KEY, JSON.stringify(l.map(({ unread, ...r }: Stored) => (unread ? { ...r, wall: unread }
      : r.wall && Number.isFinite(new Date(r.at).getTime()) ? { ...r, wall: { ...r.wall, next: wallOf(r.at, r.wall.zone) } } : r))));
    else ls().removeItem(KEY);
  } catch (e) {
    saveFailed(e);
  }
};

/** "2026-12-24" → 9am that day; full ISO times as given. */
export const when = (at: unknown) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(at)) ? `${at}T09:00` : String(at));
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** How far `zone`'s clock is ahead of UTC at `t`. */
function ahead(zone: string, t: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
/** A clock time, written as if it were UTC, as the moment it is in `zone` (else here). A skipped time moves on by the gap; a repeated one is the first. */
function instant(wall: number, zone?: string) {
  if (!zone) return momentOf(wall);
  const early = ahead(zone, wall - DAY), late = ahead(zone, wall + DAY), fit = [early, late].map((o) => wall - o).filter((t) => t + ahead(zone, t) === wall);
  return fit.length ? Math.min(...fit) : wall - early;
}
/** The clock time `t` shows in `zone` (else here), written as if it were UTC. */
const clock = (t: number, zone?: string) => (zone ? t + ahead(zone, t) : clockOf(t));
const wallOf = (t: number, zone?: string) => new Date(clock(t, zone)).toISOString().slice(0, -1);
type Series = Pick<Reminder, "start" | "repeat" | "before" | "wall">;
const firstOf = ({ start, wall }: Series) => (wall ? Date.parse(`${wall.start}Z`) : clock(start));
/** `n` units on from the first: its clock time and the moment that is. */
const occurrence = (r: Series, unit: Unit, n: number) => { const on = step(firstOf(r), unit, n); return { on, event: instant(on, r.wall?.zone) }; };
/** `seconds` ahead of a clock time: whole days on the calendar (the clock time holds across a daylight-saving change), the rest on the clock. */
const lead = (on: number, seconds: number, zone?: string) => instant(on - Math.trunc(seconds / 86400) * DAY, zone) - (seconds % 86400) * 1000;
/** The first time after `t` it comes due; undefined when never again. With `before` (ADR 0127), `start` is the event and each time is that far ahead of one. */
export function after(r: Series, t: number): number | undefined {
  const { start, repeat, before = 0 } = r;
  if (!repeat || !Number.isFinite(start)) return start > t ? start : undefined;
  return nextAfter({ start: firstOf(r), every: repeat }, t, (on) => (before ? lead(on, before, r.wall?.zone) : instant(on, r.wall?.zone)));
}
/** A repeating trigger fires at its next match after now: right only once nothing it matches comes before the start. */
function begun(r: Reminder, now: number) {
  const { start, repeat, before, wall } = r;
  if (!repeat || before || wall?.zone) return false; // no trigger can name "a day before the 1st", or another zone's clock
  if (!Array.isArray(repeat)) return (repeat === "day" || repeat === "week" || new Date(start).getDate() <= 28) && occurrence(r, repeat, -1).event <= now; // the 29th–31st: not in every month
  for (let k = 1; k <= 7; k++) {
    const { on, event } = occurrence(r, "day", -k);
    if (repeat.includes(new Date(on).getUTCDay())) return event <= now;
  }
  return false;
}
/** It is of an app a managed workspace brought: what the OS keeps goes into the phone's backup, out of an erase's reach. */
const work = (r: Pick<Reminder, "app" | "run">) => workOf(r.app) || workOf(r.run?.app ?? "");
/** Its button runs something in an app with a lock: what it asks for may hold that app's words, so outside Utopia it is only looked up (`act`). */
const asks = (r: Pick<Reminder, "app" | "run">) => !!r.run && !work(r) && (isLocked(r.app) || isLocked(r.run.app ?? ""));
/** The names the OS may hold one by: its `v`, with letters for what is kept back. */
const named = (r: Reminder) => ["", "k", "r", "kr"].map((x) => r.v + x);
/** What is said of a reminder: of a locked app, or outside Utopia of a managed workspace's, only that there is one. Its own `v`, so what the OS already holds is set again when a lock goes on or off. */
export const veiled = (r: Reminder, inside = false): Reminder => (isLocked(r.app) || (!inside && work(r)) ? { ...r, title: library.get(r.app)?.name ?? w("Reminder"), body: w("Open it to see"), image: undefined, ...(work(r) && { run: undefined }), v: `${r.v}k${asks(r) ? "r" : ""}` } : asks(r) ? { ...r, v: `${r.v}r` } : r);
/** Whether the OS may hold it: not of an app this device's manager closed, and nothing on a device locked as lost. */
const may = (r: Reminder) => (r.app === "utopia" ? !heldBy() : mayOpen(r.app));
/** A phone not unlocked since it started can't say yet whether it asked a workspace's group: what the OS holds of those apps stays until it can, or an alarm is lost. */
function waiting(list: Reminder[]) {
  const of = heardHere.unsure() && !heldBy() ? list.filter((r) => unasked(r.app)) : [];
  return (id: string) => of.some((r) => named(r).includes(id.split(":")[1]!));
}
/** What the OS should hold for one reminder: a repeating trigger (one per weekday), else each coming time. */
function slots(r0: Reminder, now: number): Slot[] {
  const r = veiled(r0);
  const T = Notifications.SchedulableTriggerInputTypes, first = after(r, now), id = `utopia:${r.v}:`, rep = r.repeat;
  if (first === undefined) return [];
  const d = new Date(first), hour = d.getHours(), minute = d.getMinutes();
  if (rep && begun(r, now) && first - (first % 6e4) > now) { // a trigger has whole minutes: one due within this minute waits for a plain date first
    if (Array.isArray(rep)) return rep.map((w) => ({ id: id + w, at: after({ ...r, repeat: [w], before: 0 }, now)!, trigger: { type: T.WEEKLY, weekday: w + 1, hour, minute }, r }));
    const trigger = rep === "day" ? { type: T.DAILY, hour, minute } as const : rep === "week" ? { type: T.WEEKLY, weekday: d.getDay() + 1, hour, minute } as const
      : rep === "month" ? { type: T.MONTHLY, day: d.getDate(), hour, minute } as const : { type: T.YEARLY, month: d.getMonth(), day: d.getDate(), hour, minute } as const;
    return [{ id: id + rep, at: first, trigger, r }];
  }
  const out: Slot[] = [];
  for (let t: number | undefined = first; t !== undefined && out.length < CAP; t = after(r, t)) out.push({ id: id + t, at: t, trigger: { type: T.DATE, date: t }, r });
  return out;
}

/** What the OS is handed (attention.ts): urgent ones and the day's first few normal ones, one at their time; the low ones and the overflow wait in the inbox, and one digest a day names them. */
function handed(all: Slot[], now: number): Slot[] {
  const items = all.map((s) => ({ s, at: s.at, urgency: s.r.urgency })), over = overCap(items), days = new Map<string, Slot[]>();
  for (const i of items) if (over.has(i)) { const d = new Date(i.at).toDateString(); days.set(d, [...(days.get(d) ?? []), i.s]); }
  const digests = [...days].flatMap(([, held]) => {
    const dg = digestOf(held.map((s) => ({ app: s.r.app })), (a) => a), at = digestAt(held[0].at, now);
    if (!dg || held.every((s) => s.at < now)) return [];
    const r: Reminder = { app: "utopia", id: "digest", title: BRAND.name, body: w("{n} quieter reminders today: {apps}", { n: dg.count, apps: dg.apps }), start: at, at, v: `digest${new Date(at).toDateString()}` };
    // its words are in its id: a new one when they change
    return [{ id: `utopia:digest:${new Date(at).toDateString()}:${dg.apps}`, at, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at }, r } satisfies Slot];
  });
  return [...items.filter((i) => !over.has(i)).map((i) => i.s), ...digests].sort((x, y) => x.at - y.at);
}

/** The 64 the OS holds: every reminder's next time before any reminder's second, then the soonest, so a repeat can't crowd the others out. */
function fair(all: Slot[]): Slot[] {
  const count = new Map<string, number>();
  const ranked = all.map((s) => { const k = `${s.r.app}\n${s.r.id}`, n = count.get(k) ?? 0; count.set(k, n + 1); return { s, n }; });
  return ranked.sort((x, y) => x.n - y.n || x.s.at - y.s.at).slice(0, CAP).map((x) => x.s).sort((x, y) => x.at - y.at);
}

/** Where the OS holds them: a phone's scheduler, or the Mac app's notification centre (same ids and triggers); none in a browser. */
type Holder = { allow(): Promise<boolean>; ids(): Promise<string[]>; cancel(id: string): Promise<unknown>; add(s: Slot): Promise<unknown> };
const phone: Holder = {
  allow: async () => (await Notifications.requestPermissionsAsync()).granted,
  ids: async () => (await Notifications.getAllScheduledNotificationsAsync()).map((n) => n.identifier),
  cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
  add: async (s) => Notifications.scheduleNotificationAsync({ identifier: s.id, trigger: s.trigger,
    content: { title: s.r.title, body: s.r.body, ...(s.r.image?.startsWith("file:") && { attachments: [{ identifier: "picture", url: s.r.image, type: "public.png" }] }), categoryIdentifier: await category(s.r), data: { app: s.r.app, remind: { app: s.r.app, id: work(s.r) || isLocked(s.r.app) ? s.r.v : s.r.id, title: s.r.title, body: s.r.body, ...(asks(s.r) ? { asks: true } : { run: s.r.run }), done: s.r.done, log: s.r.log, urgency: s.r.urgency, ...(!work(s.r) && { item: s.r.item }) } } } }),
};
const shellHolder = (m: Desktop): Holder => ({
  allow: () => m.call("notify", { ask: true }),
  ids: () => m.call("notify", { pending: true }),
  cancel: (id) => m.call("notify", { cancel: id }),
  add: (s) => m.call("notify", { id: s.id, title: s.r.title, body: s.r.body, trigger: s.trigger }),
});
const holder = async () => (!web() ? phone : await desktop().then((m) => (m?.has("notify") ? shellHolder(m) : null)));

/** A step the person counts on failed where nobody waits for it: the log says so. */
const lost = (what: string) => () => log("utopia", "action", what);
let inbox: Inbox = () => undefined, timer: ReturnType<typeof setTimeout> | undefined, busy: Promise<unknown> = Promise.resolve();
/** Phones and the Mac app: makes the OS hold the soonest 64, cancelling only our own. Web: a timer for the next one (the inbox's, on the Mac). One run at a time: OS calls are slow. */
export function plan(): Promise<void> {
  const run = busy.then(async () => {
    const now = Date.now(), list = reminders(), os = await holder();
    if (web()) {
      clearTimeout(timer);
      const next = Math.min(...list.map((r) => r.at).filter(Number.isFinite));
      if (next < Infinity) timer = setTimeout(() => void tick(true), Math.max(0, Math.min(next - now, 2 ** 31 - 1)));
    }
    if (!os) return;
    const want = fair(handed(list.filter(may).flatMap((r) => slots(r, now)).sort((x, y) => x.at - y.at), now)), ids = new Set(want.map((s) => s.id));
    const stays = waiting(list), have = new Set((await os.ids()).filter((i) => i.startsWith("utopia:") && !stays(i)));
    // after a flight a trigger the OS already holds is set again: it may still count in the old zone
    const zone = here(), moved = list.filter((r) => r.wall && r.wall.in !== zone);
    // and so is everything once Android's exact alarms are switched on: what it already holds would stay inexact
    const late = Platform.OS === "android" && ls().getItem(SAID) === "1" && (await Notifications.getExactAlarmPermissionsAsync().catch(() => ({ granted: false }))).granted;
    for (const i of have) if (late || moved.some((r) => named(r).includes(i.split(":")[1]!))) { await os.cancel(i); have.delete(i); }
    if (late) ls().setItem(SAID, "on");
    for (const i of have) if (!ids.has(i)) await os.cancel(i);
    for (const s of want) if (!have.has(s.id)) await os.add(s);
    if (moved.length) save(reminders().map((r) => (r.wall ? { ...r, wall: { ...r.wall, in: zone } } : r)));
  });
  busy = run.catch(() => undefined);
  return run;
}

/** Everything due by now goes to the inbox at its own time (a repeat missed for long: its last 10); repeats move on, one-offs go. */
export function due(now = Date.now()): Reminder[] {
  const hit: Reminder[] = [], rang = rung();
  const keep = reminders().flatMap((r) => {
    if (!(r.at <= now)) return [r];
    const times: number[] = [];
    for (let t: number | undefined = r.at; t !== undefined && t <= now; t = after(r, t)) times.push(t);
    const say = veiled(r, true);
    times.slice(-10).forEach((t) => inbox({ app: r.app, title: say.title, body: say.body, key: `${r.app}/${r.id}`, src: { kind: "reminder", id: r.id, due: t, ...(r.repeat && { repeat: Array.isArray(r.repeat) ? "weekdays" : r.repeat }) }, expires: t + NOTICE_DAYS * DAY, ...(r.urgency === "low" && { info: true }) }, t));
    hit.push(veiled(r));
    const next = after(r, now);
    if (next === undefined && (isLocked(r.app) || work(r) || asks(r))) rang.push({ ...r, rang: now });
    return next === undefined ? [] : [{ ...r, at: next }];
  });
  if (hit.length || stored().some((r) => r.rang && r.rang <= now - DAY)) save(keep, rang); // also when only a kept word's day is over
  return hit;
}

/** Web: through the service worker (Android Chrome refuses `new Notification`); with notifications off or missing (a Safari tab, an older Mac app) the inbox only: a blocking browser alert stopped the page (owner, 2026-12-15). */
async function show(r: Reminder) {
  const N = globalThis.Notification, base = process.env.EXPO_BASE_URL ?? "";
  const opts = { body: r.body, tag: `${r.app}/${r.id}`, icon: `${base}/icon-192.png`, data: { url: `${base}/inbox` } };
  if (N?.permission !== "granted") return; // it is already in the inbox (the bell shows a count)
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (reg) return reg.showNotification(r.title, opts);
  new N(r.title, opts); // no service worker (a dev server)
}
/** What came due: the inbox, and on the web a notification when a tab was open for it (missed while closed: the inbox only; the Mac app shows its own). */
async function tick(shown: boolean) {
  const hit = due();
  if (shown && web() && !(await holder())) hit.forEach((r) => void show(r).catch(() => undefined));
  return plan().catch(lost("reminders not set"));
}

/** Android 14+ starts new installs without exact alarms: reminders still come, perhaps late. Said once, with the switch a tap away. */
async function exact() {
  if (Platform.OS !== "android" || ls().getItem(SAID) || (await Notifications.getExactAlarmPermissionsAsync().catch(() => ({ granted: true }))).granted) return;
  ls().setItem(SAID, "1");
  Alert.alert(w("Reminders may come late"), w("Android rings at the exact minute only when Alarms & reminders is on for Utopia. Until then reminders still come, perhaps a few minutes late."), [
    { text: w("Not now"), style: "cancel" },
    { text: w("Open settings"), onPress: () => void Notifications.requestExactAlarmPermissionsAsync().catch(() => Linking.openSettings()) },
  ]);
}

/** {"native": "notify"} for `app`: sets a reminder (the same `id` replaces it) or, with `cancel`, removes one (or a list of ids). Returns the id, or "past". */
export async function remind(a: Record<string, unknown>, app: string): Promise<string> {
  const now = Date.now(), list = reminders(), other = (id: string) => (r: Reminder) => r.app !== app || r.id !== id;
  if (a.cancel != null) {
    const gone = [a.cancel].flat().map(String);
    gone.forEach((id) => ended.delete(`${app}/${id}`));
    save(list.filter((r) => r.app !== app || !gone.includes(r.id)));
    await plan();
    return String(a.cancel);
  }
  const id = a.id != null && a.id !== "" ? String(a.id) : `r${now.toString(36)}${shortId(4)}`, repeat = repeatOf(a.repeat);
  ended.delete(`${app}/${id}`);
  const zone = a.zone != null && a.zone !== "" ? String(a.zone) : undefined; // the app ties it to one zone (ADR 0133)
  if (zone) try { ahead(zone, now); } catch { throw new UserError("\"{zone}\" is not a time zone: use a name like \"Asia/Kolkata\"", { zone }); } // error-ok: ahead() throws only for a zone name the system does not know, which the sentence says
  const bare = zone && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(String(a.at)) ? String(a.at) : undefined;
  const given = bare ? instant(Date.parse(`${bare.length > 10 ? bare : `${bare}T09:00`}Z`), zone) : (a.at ? when(a.at) : new Date(now + Math.max(1, Number(a.inSeconds) || 1) * 1000)).getTime();
  // `at` is the early time itself (all an older Utopia reads); a month, year or weekday repeat counts from the event it is `before`
  const before = repeat && repeat !== "day" && repeat !== "week" && Number(a.before) > 0 ? Number(a.before) : 0, start = given + before * 1000; // the app took `before` off on the clock, so put it back the same way
  const r: Reminder = { app, id, title: String(a.title ?? w("Reminder")), body: String(a.body ?? ""), start, at: 0, v: shortId(8), ...(repeat && { repeat }), ...(before && { before }), ...(typeof a.image === "string" && { image: a.image }),
    ...(a.urgency != null && { urgency: urgencyOf(a.urgency) }), ...(!!a.item && typeof a.item === "object" && typeof (a.item as { list?: unknown }).list === "string" && { item: { list: String((a.item as { list: string }).list), id: String((a.item as { id?: unknown }).id ?? "") } }),
    ...(!!a.run && typeof a.run === "object" && { run: a.run as VoiceAsk }), ...(typeof a.done === "string" && { done: a.done }), ...(typeof a.log === "string" && { log: a.log }) };
  if (repeat && Number.isFinite(start)) r.wall = { start: wallOf(start, zone), next: "", ...(zone && { zone }), in: here() };
  const at = after(r, now);
  if (at === undefined) {
    if (!list.every(other(id))) {
      save(list.filter(other(id))); // replaced by nothing
      await plan();
    }
    return "past";
  }
  const os = await holder();
  if (!os) {
    if (globalThis.Notification?.permission === "default") await Notification.requestPermission();
  } else if (!(await os.allow())) throw new Error("Notifications are turned off"); // Android 13+ and the Mac app ask here, the first time
  save([...reminders().filter(other(id)), { ...r, at }]);
  await plan();
  void exact().catch(() => undefined);
  return id;
}

/** Removing an app ends its reminders. */
export function forgetReminders(app: string) {
  for (const [k, r] of ended) if (r.app === app) ended.delete(k);
  const list = stored(), others = (l: Reminder[]) => l.filter((r) => r.app !== app);
  if (!list.some((r) => r.app === app)) return;
  save(others(reminders()), others(rung()));
  void plan().catch(lost("reminders not set"));
}
onRemoved(forgetReminders);
onWake(plan); // the background run tops the OS up

/** An item's reminder is over when its row is gone or marked done (`done` true, or a `due`/`at` in the past is not enough: only the app's own word counts). */
const over = (r: Pick<Reminder, "app" | "id" | "item">, data: Record<string, unknown>, pages: () => string) => {
  const ids = r.app === "notes" ? r.id.split(":") : []; // a database row's in Notes is `block:row:property` (notionLink.ts)
  if (ids.length > 2) return Array.isArray(data.pages) && !pages().includes(ids[1]!);
  if (!r.item) return false;
  const rows = data[r.item.list];
  if (!Array.isArray(rows)) return false;
  const row = rows.find((x) => x && typeof x === "object" && String((x as { id?: unknown }).id) === r.item!.id) as { done?: unknown } | undefined;
  return !row || row.done === true;
};
/** Saved data changed: reminders about an item that is now done or deleted go, and their notices with them (they would be stale news); one whose item is there again comes back. Returns the ids ended. */
export function settle(app: string, data: Record<string, unknown>, drop: (key: string) => void = () => undefined): string[] {
  let text: string | undefined;
  const pages = () => (text ??= JSON.stringify(data.pages)), now = Date.now(); // written out once, however many rows have a reminder
  const list = reminders(), gone = list.filter((r) => r.app === app && over(r, data, pages)), again: Reminder[] = [];
  for (const [k, r] of ended) if (r.app === app && Array.isArray(data[r.item?.list ?? "pages"]) && !over(r, data, pages)) { ended.delete(k); const at = after(r, now); if (at !== undefined) again.push({ ...r, at }); }
  if (!gone.length && !again.length) return [];
  gone.forEach((r) => ended.set(`${app}/${r.id}`, r));
  save([...list.filter((r) => !gone.includes(r)), ...again]);
  gone.forEach((r) => drop(`${app}/${r.id}`));
  void plan().catch(lost("reminders not set"));
  return gone.map((r) => r.id);
}

/** Why a reminder did or will not come, in codes the inbox puts in words (attention.ts `whyNot`): the OS's permission, a quiet mode, the platform, the day's limit, never planned. */
export async function diagnose(r: Reminder, hushedNow: boolean, now = Date.now()) {
  const os = await holder(), granted = web() ? (globalThis.Notification?.permission === "granted" ? true : globalThis.Notification?.permission === "denied" ? false : null) : await Notifications.getPermissionsAsync().then((p) => p.granted).catch(() => null);
  const slot = slots(r, now), all = reminders().flatMap((x) => slots(x, now)), items = all.map((s) => ({ s, at: s.at, urgency: s.r.urgency })), capped = overCap(items);
  const mine = items.filter((i) => i.s.r === r || (i.s.r.app === r.app && i.s.r.id === r.id));
  const held = os ? new Set(await os.ids()) : new Set<string>();
  return whyNot({ granted, platform: web() && !os ? "web" : "phone", hushed: hushedNow && r.urgency !== "urgent", scheduled: slot.some((x) => held.has(x.id)), over: mine.length > 0 && mine.every((i) => capped.has(i)) && r.urgency !== "low", low: r.urgency === "low", past: after(r, now) === undefined });
}

/** Start-up, once saved data is readable: what came due while Utopia was closed goes to the inbox, and the OS is topped up. Again on each return. */
export function startReminders(note: Inbox, hooks?: { onSave(f: (app: string, before: unknown, after: Record<string, unknown>) => void): () => void; drop(key: string): void }) {
  inbox = note;
  void tick(false);
  const lock = (d: unknown) => (d as { settings?: { lock?: unknown } } | undefined)?.settings?.lock === true;
  const unsave = hooks?.onSave((app, was, after) => { settle(app, after, hooks.drop); if (lock(was) !== lock(after)) void plan().catch(lost("reminders not set")); }); // its own lock went on or off: what the OS holds says less or more
  const subs = [AppState.addEventListener("change", (s) => void (s === "active" && tick(true))), ...(web() ? [] : [Notifications.addNotificationReceivedListener(() => void due())])];
  const heard = (e: StorageEvent) => void (e.key === KEY && plan().catch(lost("reminders not set"))); // another tab changed the list
  globalThis.addEventListener?.("storage", heard);
  const unrule = onRules(() => void plan().catch(() => undefined));
  return () => (subs.forEach((s) => s.remove()), unrule(), unsave?.(), globalThis.removeEventListener?.("storage", heard), clearTimeout(timer));
}

// --- buttons on a notification: they run without opening Utopia (docs/guide/voice.md) ---
/** REMIND: an app's reminder, schedule or workflow note; RUN: notify_me with a harmless action; SURE: one that changes much, so its button opens Utopia to confirm. */
const REMIND = "utopia.remind", RUN = "utopia.run", SURE = "utopia.sure", SNOOZE_MIN = 10;
const bg = { opensAppToForeground: false };
const snooze = () => ({ identifier: "snooze", buttonTitle: w("Snooze {n} min", { n: SNOOZE_MIN }), options: bg });
const reply = () => ({ identifier: "reply", buttonTitle: w("Reply"), textInput: { submitButtonTitle: w("Send"), placeholder: w("Add or say…") }, options: bg });
let ready: Promise<unknown> | undefined, lang = "";
/** The three button sets, made once per language (the OS keeps them; setting again is cheap but async). */
const categories = () => (lang !== (lang = w("Reply")) && (ready = undefined), ready ??= Promise.resolve().then(() => Promise.all([
  Notifications.setNotificationCategoryAsync(REMIND, [{ identifier: "done", buttonTitle: w("Done"), options: bg }, snooze(), { identifier: "log", buttonTitle: w("Log"), options: bg }, reply()]),
  Notifications.setNotificationCategoryAsync(RUN, [{ identifier: "run", buttonTitle: w("Run it"), options: bg }, snooze(), reply()]),
  Notifications.setNotificationCategoryAsync(SURE, [{ identifier: "run", buttonTitle: w("Open to confirm"), options: { opensAppToForeground: true } }, snooze()]),
])).catch(lost("notification buttons not set")));
/** Which buttons one gets. */
export async function category(r: Buttons): Promise<string> {
  await categories();
  return !r.run ? REMIND : (await import("@utopia/device/voice")).names(r.run).destructive ? SURE : RUN;
}

type Remind = Pick<Reminder, "app" | "id" | "title" | "body" | "item"> & Buttons & { /** its request is kept here, not in the notification */ asks?: true };
/** What a button asks for, as a voice request run as a tap here; null when there is nothing to run (Done on a plain reminder). */
export function askFor(button: string, r: Remind, said = ""): VoiceAsk | null {
  if (button === "run") return r.run ?? null;
  if (button === "done") return r.run ?? (r.done ? { do: "run", app: r.app, action: r.done } : null);
  if (button === "log") return r.log ? { do: "run", app: r.app, action: r.log, text: r.title } : { do: "add", app: r.app, text: r.title };
  if (button === "reply") return said.trim() ? (r.run ? { ...r.run, text: said } : { do: "add", app: r.app, text: said }) : null;
  return null;
}

/** Sets it again in 10 minutes; whether it stands. With its own words where they are still here: a locked app's notification says only that there is one. */
/** The reminder itself, as Utopia keeps it: a workspace's and a locked app's is named by its `v` outside Utopia, since an app may put words in an id. */
const kept = (r: Remind) => { const its = (x: Reminder) => x.app === r.app && (x.id === r.id || named(x).includes(r.id)); return reminders().find(its) ?? rung().findLast(its); };
const whole = (r?: Remind) => (r?.asks ? { ...r, run: kept(r)?.run } : r);
/** Nothing to run: the app is offered instead. Log of a workspace's (its title is the app's name here), or a request not kept any more (it rang a day ago, or was taken back). */
const saidInstead = (r: Remind, b: string) => (b === "log" ? !!workOf(r.app) : !!r.asks && !r.run) && (tell(b === "log" ? "" : w("Open it to see"), library.get(r.app) ? `app/${r.app}` : "", r.app), true);
async function snoozed(r: Remind): Promise<boolean> {
  const was = kept(r), id = `${r.id}~snooze`;
  const full = { ...r, ...(was && { title: was.title, body: was.body }), ...(was?.item && { item: was.item }) };
  const data = library.data(r.app) ?? {};
  if (over({ ...full, id: was?.id ?? r.id }, data, () => JSON.stringify(data.pages))) return true; // its task is done, or its row gone, meanwhile
  return remind({ ...full, id, inSeconds: SNOOZE_MIN * 60 }, r.app).then(() => reminders().some((x) => x.app === r.app && x.id === id), () => false); // a full storage refuses it without an error
}

type To = { path?: string; app?: string } | null;
/** The notification itself tapped: its `path`, else the app the reminder is of, at its entry (useApp finds it, once the app is unlocked). `date` makes the same entry's next one a new address. */
function at(to: To, r: Remind | undefined, date: number, show: (path: string) => void) {
  if (to?.path) return show(to.path);
  if (!to?.app || !library.get(to.app)) return;
  const was = r && kept(r), item = r?.item ?? was?.item;
  show(`app/${to.app}?entry=${encodeURIComponent(`${date}:${item ? `${item.list}:${item.id}` : (was?.id ?? r?.id ?? "").replace(/(~snooze)+$/, "")}`)}`);
}

/**
 * A button pressed: Snooze sets it again in 10 minutes (when that fails it is shown again at once); the rest run their request (voice.ts) as a tap here. A screen in the answer (a
 * confirm screen) opens through `show`; a failure is said in a new notification, since Utopia may be in the background. Phones only.
 */
async function act(res: Notifications.NotificationResponse, show: (path: string) => void, said: (d: VoiceDone) => void) {
  const c = res.notification.request.content, r = whole((c.data as { remind?: Remind } | null)?.remind), b = res.actionIdentifier;
  if (b === Notifications.DEFAULT_ACTION_IDENTIFIER) return at(c.data as To, r, res.notification.date, show);
  void Notifications.dismissNotificationAsync(res.notification.request.identifier).catch(() => undefined);
  if (!r) return;
  if (b === "snooze") {
    if (await snoozed(r)) return;
    inbox({ app: r.app, title: r.title, body: r.body, key: `${r.app}/${r.id}`, expires: Date.now() + NOTICE_DAYS * DAY }, Date.now()); // not set: the reminder itself comes back now, never nothing
    return void Notifications.scheduleNotificationAsync({ content: { title: r.title, body: r.body, categoryIdentifier: await category(r), data: c.data ?? {} }, trigger: null }).catch(lost("notification not shown"));
  }
  if (saidInstead(r, b)) return;
  const ask = askFor(b, r, res.userText);
  if (!ask) return;
  const d: VoiceDone = await (await import("@utopia/device/voice")).voice(ask, true).catch((e: Error) => ({ ok: false, text: e.message }));
  if (d.open != null) return void (AppState.currentState === "active" ? show(d.open) : tell(d.text, d.open, ask.app));
  said(d);
  if (!d.ok) tell(d.text, undefined, ask.app);
}
/** Says something now, as a notification; a tap opens `path`. */
export const tell = (body: string, path?: string, app = "") => void Notifications.scheduleNotificationAsync({ content: { title: BRAND.name, body: library.get(app) && !mayShow(app, "kept") ? w("Open it to see") : body, data: path != null ? { path } : {} }, trigger: null }).catch(lost("notification not shown"));

/** Start-up: answers notification buttons (and the one pressed while Utopia was closed). Off-phone it does nothing. */
export function startButtons(show: (path: string) => void, said: (d: VoiceDone) => void) {
  if (web()) return () => undefined;
  void categories();
  const once = (r: Notifications.NotificationResponse) => void (firstTime("button", r) && act(r, show, said));
  void Notifications.getLastNotificationResponseAsync().then((r) => r && once(r)).catch(lost("notification button pressed, not run"));
  const sub = Notifications.addNotificationResponseReceivedListener(once);
  return () => sub.remove();
}
