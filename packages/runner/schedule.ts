import { AppState, Platform } from "react-native";
import { inbox } from "@utopia/ai/inbox";
import { unattendedFor } from "@utopia/runtime/safety";
import { pad2 } from "@utopia/util/date";
import { lastDue } from "@utopia/util/recur";
import { library } from "@utopia/util/libraryPort";
import { sealedShut } from "@utopia/sync/applock";
import { heardHere, unasked } from "@utopia/net/rules";
import { actionName } from "@utopia/runtime/ran";
import { run as runCap } from "@utopia/runtime/capabilities";
import { allowed } from "./headless";
import { installed } from "@utopia/device/home";
import { runsHere } from "@utopia/device/workspaceShare";
import { locale, w } from "@utopia/util/say";
import { readJson } from "@utopia/util/store";
import { scheduleOf, schedules, type UtopiaPackage } from "@utopia/runtime/package";

/**
 * App schedules (`utopia.schedule`): while Utopia is open, each entry due since it last ran runs once through the headless runner, never a backlog
 * after days away. Checked at start, on each return to the foreground and every minute; Android also runs them while Utopia is closed, iOS while it is left open in the background (background.ts).
 * When each entry last ran is kept on this device only.
 */
export type Entry = NonNullable<ReturnType<typeof scheduleOf>>;
type Recorder = (r: { flow: string; item: string; ok: boolean; text: string }, app: string) => void;
const KEY = "utopia:scheduled", MINUTE = 60_000, DAY = { at: (d: number) => new Date(2000, 0, 2 + d).toLocaleDateString(locale(), { weekday: "short" }) }; // the weekday in the person's language (2 Jan 2000 was a Sunday)
const LIMIT = 5 * MINUTE; // a run past it is given up (a native call may never return)
let record: Recorder = () => undefined;
const busy = new Set<string>(); // the apps whose runs are going: only their own next ones wait

/** Said wherever schedules and timed rules are listed, and in Settings: when they run on this device. */
export const whileOpen = () => `${w("These run while Utopia is open, and once when you come back to it, never piling up.")} ${
  Platform.OS === "android" ? w("While it's closed, Android runs them about every 15 minutes, sometimes later.")
  : Platform.OS === "ios" ? w("While it's left open in the background, iPhone and iPad run them when the system chooses, often hours apart, and never once Utopia is closed, by you or by the system.")
  : w("While Utopia is closed, nothing runs here.")} ${w("For an exact time, use a reminder.")}`;

const ASKED = "utopia:asked-schedules", MAX_ASKED = 5;
const readAsked = (): Record<string, unknown[]> => readJson(ASKED, {}) ?? {};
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

const read = (): Record<string, number> => readJson(KEY, {}) ?? {};

/** Not now: it is running, it is locked (it runs once after the person opens it), or the phone wasn't unlocked yet and can't say whether a workplace's app is open here. */
const later = (id: string) => busy.has(id) || sealedShut(id) || (heardHere.unsure() && unasked(id));
/**
 * Runs each entry due since it last ran, once, and returns how many ran. An entry seen for the first time (a new app, a changed entry) only starts
 * counting, so installing runs nothing; an app you haven't allowed yet is skipped, and what came due meanwhile doesn't run later.
 */
export async function runDue(now = Date.now(), rec?: Recorder): Promise<number> {
  if (rec) record = rec; // a background run lists its runs too
  library.daySeen(now); // looked at once a minute and in the background: the one place that knows a day has come
  const last = read(), next: Record<string, number> = {}, due: [UtopiaPackage, Entry][] = [];
  for (const pkg of installed()) for (const s of [...schedules(library.narrow(pkg)), ...asked(pkg.utopia.id)]) {
    const k = `${pkg.utopia.id}\n${JSON.stringify(s)}`, was = last[k] === undefined ? undefined : Math.min(last[k], now), ok = allowed(pkg) && runsHere(pkg.utopia.id), run = was !== undefined && ok && lastDue(s, now) > was;
    if (k in next) continue; // the same entry twice runs once
    if (later(pkg.utopia.id)) { if (was !== undefined) next[k] = was; continue; } // still due at the next check
    if (run) due.push([pkg, s]);
    next[k] = was === undefined || run ? now : ok ? was : Math.max(was, lastDue(s, now)); // not allowed, or another device of the workspace runs it: what comes due meanwhile is passed over
  }
  if (JSON.stringify(next) !== JSON.stringify(last)) globalThis.localStorage.setItem(KEY, JSON.stringify(next)); // claimed before running, so another tab doesn't run it too
  const apps = new Set(due.map(([p]) => p));
  apps.forEach((p) => busy.add(p.utopia.id));
  const mine = Promise.all([...apps].map(async (pkg) => { try { for (const [, s] of due.filter(([p]) => p === pkg)) {
    // A schedule that writes records asks the person once (the approval inbox); their yes then holds for this app's action, their no is not asked again.
    const id = pkg.utopia.id, who = `job:${id}`, cap = `${id}.${s.run}`, asked = () => inbox.all().find((h) => h.who === who && h.cap === cap && h.status !== "failed")?.status;
    if (asked() === "done") unattendedFor(who, ["data.write"]);
    const stop = new AbortController(), over = setTimeout(() => stop.abort(), LIMIT), late = new Promise<never>((_, no) => stop.signal.addEventListener("abort", () => no(new Error(w("Stopped: this run took too long")))));
    const r = await Promise.race([runCap({ cap, caller: { kind: "job", id, signal: stop.signal } }), late]).catch((e: Error) => ({ ok: false, text: e.message })).finally(() => (clearTimeout(over), unattendedFor(who, null))), title = `${pkg.name} schedule`;
    record({ flow: title, item: actionName(s.run), ok: r.ok, text: r.text }, id);
    const question = !r.ok && /data\.write needs your OK/.test(r.text) && asked() !== "done"; // waiting or refused: a question, never a failure note
    if (question) { if (!asked()) inbox.hold(who, cap, {}); }
    else if (!r.ok && !library.inbox().some((n) => n.app === id && n.title === `${title} failed` && n.body === r.text)) library.note({ app: id, title: `${title} failed`, body: r.text, src: { kind: "schedule" } }); // once, not every hour
  } } finally { busy.delete(pkg.utopia.id); } }));
  going.add(mine);
  await mine.finally(() => going.delete(mine));
  return due.length;
}

const going = new Set<Promise<unknown>>();
/** Until the schedules that are running are done, whoever began them. */
export const schedulesDone = () => Promise.allSettled(going);

/** Starts checking (at once, on each return to the foreground, every minute) schedules and the automatic backup (backups.ts); `rec` lists each run (the workflow run list), `also` checks too (workflows' time rules). Returns what stops it. */
export function startSchedules(rec: Recorder, also?: () => void) {
  record = rec;
  const tick = () => (void runDue().catch(() => undefined), also?.(), void import("@utopia/device/backups").then((b) => b.autoBackup()).catch(() => undefined)); // an automatic backup when one is due
  tick();
  const every = setInterval(tick, MINUTE), sub = AppState.addEventListener("change", (s) => s === "active" && tick());
  const sw = globalThis.navigator?.serviceWorker, nudge = (e: MessageEvent) => e.data === "utopia-tick" && tick(); // the web app's service worker wakes (Periodic Background Sync)
  sw?.addEventListener("message", nudge);
  return () => (clearInterval(every), sub.remove(), sw?.removeEventListener("message", nudge));
}

export { actionName };
const and = (l: string[]) => (l.length > 1 ? w("{list} and {last}", { list: l.slice(0, -1).join(", "), last: l.at(-1) }) : l[0]);
/** An entry in words, for install, the app page and Your data: "Runs Reset day every day at 00:00". */
export function scheduleText(s: Entry) {
  const at = `${pad2(s.h)}:${pad2(s.m)}`, on = s.days && and(s.days.map((d) => DAY.at(d)));
  const when = s.every === "hour" ? w(s.m ? (on ? "every hour at :{m} on {on}" : "every hour at :{m}") : on ? "every hour on {on}" : "every hour", { m: pad2(s.m), on })
    : s.every === "month" ? w("on the 1st of every month at {at}", { at })
    : s.every === "week" ? w("every week on {on} at {at}", { on, at })
    : w(on ? "every {on} at {at}" : "every day at {at}", { on, at });
  return w("Runs {action} {when}", { action: actionName(s.run), when });
}
