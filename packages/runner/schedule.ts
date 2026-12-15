import { AppState, Platform } from "react-native";
import { library } from "../device/device";
import { run as runCap } from "../runtime/capabilities";
import { allowed } from "./headless";
import { installed } from "../device/home";
import { locale, w } from "../runtime/say";
import { scheduleOf, schedules, type UtopiaPackage } from "../runtime/package";

/**
 * App schedules (`utopia.schedule`): while Utopia is open, each entry due since it last ran runs once through the headless runner, never a backlog
 * after days away. Checked at start, on each return to the foreground and every minute, the same on every platform; while Utopia is closed, only phones
 * run them, when the system wakes Utopia (background.ts).
 * When each entry last ran is kept on this device only.
 */
export type Entry = NonNullable<ReturnType<typeof scheduleOf>>;
type Recorder = (r: { flow: string; item: string; ok: boolean; text: string }, app: string) => void;
const KEY = "utopia:scheduled", MINUTE = 60_000, DAY = { at: (d: number) => new Date(2000, 0, 2 + d).toLocaleDateString(locale(), { weekday: "short" }) }; // the weekday in the person's language (2 Jan 2000 was a Sunday)
let record: Recorder = () => undefined, busy = false;

/** Said wherever schedules and timed rules are listed, and in Settings: when they run on this device. */
export const whileOpen = () => `${w("These run while Utopia is open, and once when you come back to it, never piling up.")} ${
  Platform.OS === "android" ? w("While it's closed, Android runs them about every 15 minutes, sometimes later.")
  : Platform.OS === "ios" ? w("While it's closed, iPhone and iPad run them when the system chooses, often hours apart, and never after you swipe Utopia away.")
  : w("While Utopia is closed, nothing runs here.")} ${w("For an exact time, use a reminder.")}`;

const ASKED = "utopia:asked-schedules", MAX_ASKED = 5;
const readAsked = (): Record<string, unknown[]> => {
  try {
    return JSON.parse(globalThis.localStorage.getItem(ASKED) ?? "{}") ?? {};
  } catch {
    return {};
  }
};
/** The runs an app asked for while running (the `background` native), that this Utopia can read; on this device only, run like its `schedule` entries. */
export const asked = (id: string) => (readAsked()[id] ?? []).flatMap((s) => scheduleOf(s) ?? []);
/** Records (or with `off`, drops) an app's request to run `run`; returns what it has asked for now. The caller has checked the action exists. */
export function ask(id: string, s: { run: string; every?: unknown; at?: unknown; days?: unknown }, off = false) {
  const all = readAsked(), entry = scheduleOf(s);
  if (!off && !entry) throw new Error("Say when: every hour, day, week or month, at HH:MM");
  const rest = (all[id] ?? []).filter((x) => (x as { run?: string })?.run !== s.run), next = off ? rest : [...rest, { run: s.run, every: s.every, at: s.at, days: s.days }];
  if (next.length > MAX_ASKED) throw new Error(`An app can ask for ${MAX_ASKED} background runs at most`);
  globalThis.localStorage.setItem(ASKED, JSON.stringify({ ...all, [id]: next }));
  return asked(id);
}

/** The latest time at or before `now` the entry was due, in local time (so 00:00 stays 00:00 across daylight saving); -Infinity if none in the last month. */
export function lastDue(s: Entry, now: number): number {
  const d = new Date(now);
  for (let back = 0; back < 32; back++) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
    if (s.days ? !s.days.includes(day.getDay()) : s.every === "month" && day.getDate() !== 1) continue;
    const h = s.every !== "hour" ? s.h : back ? 23 : d.getHours();
    for (const hh of s.every === "hour" && h > 0 ? [h, h - 1] : [h]) {
      const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, s.m).getTime();
      if (t <= now) return t;
    }
  }
  return -Infinity;
}

const read = (): Record<string, number> => {
  try {
    return JSON.parse(globalThis.localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
};

/**
 * Runs each entry due since it last ran, once, and returns how many ran. An entry seen for the first time (a new app, a changed entry) only starts
 * counting, so installing runs nothing; an app you haven't allowed yet is skipped, and what came due meanwhile doesn't run later.
 */
export async function runDue(now = Date.now(), rec?: Recorder): Promise<number> {
  if (rec) record = rec; // a background run lists its runs too
  if (busy) return 0;
  busy = true;
  try {
    const last = read(), next: Record<string, number> = {}, due: [UtopiaPackage, Entry][] = [];
    for (const pkg of installed()) for (const s of [...schedules(pkg), ...asked(pkg.utopia.id)]) {
      const k = `${pkg.utopia.id}\n${JSON.stringify(s)}`, was = last[k], ok = allowed(pkg), run = was !== undefined && ok && lastDue(s, now) > was;
      if (k in next) continue; // the same entry twice runs once
      if (run) due.push([pkg, s]);
      next[k] = was === undefined || run ? now : ok ? was : Math.max(was, lastDue(s, now)); // not allowed: what comes due meanwhile is passed over
    }
    if (JSON.stringify(next) !== JSON.stringify(last)) globalThis.localStorage.setItem(KEY, JSON.stringify(next)); // claimed before running, so another tab doesn't run it too
    for (const [pkg, s] of due) {
      const id = pkg.utopia.id, r = await runCap({ cap: `${id}.${s.run}`, caller: { kind: "job", id } }), title = `${pkg.name} schedule`;
      record({ flow: title, item: actionName(s.run), ok: r.ok, text: r.text }, id);
      if (!r.ok && !library.inbox().some((n) => n.app === id && n.title === `${title} failed` && n.body === r.text)) library.note({ app: id, title: `${title} failed`, body: r.text }); // once, not every hour
    }
    return due.length;
  } finally {
    busy = false;
  }
}

/** Starts checking (at once, on each return to the foreground, every minute) schedules and the automatic backup (backups.ts); `rec` lists each run (the workflow run list), `also` checks too (workflows' time rules). Returns what stops it. */
export function startSchedules(rec: Recorder, also?: () => void) {
  record = rec;
  const tick = () => (void runDue().catch(() => undefined), also?.(), void import("../sync/backups").then((b) => b.autoBackup()).catch(() => undefined)); // an automatic backup when one is due
  tick();
  const every = setInterval(tick, MINUTE), sub = AppState.addEventListener("change", (s) => s === "active" && tick());
  const sw = globalThis.navigator?.serviceWorker, nudge = (e: MessageEvent) => e.data === "utopia-tick" && tick(); // the web app's service worker wakes (Periodic Background Sync)
  sw?.addEventListener("message", nudge);
  return () => (clearInterval(every), sub.remove(), sw?.removeEventListener("message", nudge));
}

/** An action's name in words: "resetDay" and "reset_day" are "Reset day". */
export const actionName = (run: string) => {
  const w = run.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[\s_-]+/g, " ").trim().toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const pad = (n: number) => String(n).padStart(2, "0");
const and = (l: string[]) => (l.length > 1 ? w("{list} and {last}", { list: l.slice(0, -1).join(", "), last: l.at(-1) }) : l[0]);
/** An entry in words, for install, the app page and Your data: "Runs Reset day every day at 00:00". */
export function scheduleText(s: Entry) {
  const at = `${pad(s.h)}:${pad(s.m)}`, on = s.days && and(s.days.map((d) => DAY.at(d)));
  const when = s.every === "hour" ? w(s.m ? (on ? "every hour at :{m} on {on}" : "every hour at :{m}") : on ? "every hour on {on}" : "every hour", { m: pad(s.m), on })
    : s.every === "month" ? w("on the 1st of every month at {at}", { at })
    : s.every === "week" ? w("every week on {on} at {at}", { on, at })
    : w(on ? "every {on} at {at}" : "every day at {at}", { on, at });
  return w("Runs {action} {when}", { action: actionName(s.run), when });
}
