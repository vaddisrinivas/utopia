// Native `background`: an app asks to run one of its own actions every hour, day, week or month, like an entry of its `schedule` (packages/runner/schedule.ts).
// The same rules apply: it runs headless (no screen natives), only once you have allowed the app, while Utopia is open or the system wakes it (background.ts in the runner).
// It needs the `background` permission, so install shows it. {run, every?, at?, days?} asks; {run, off: true} stops; no `run` lists the asks.
import { defineNative, type Call } from "./registry";

type Periodic = { periodicSync?: { register(tag: string, o: { minInterval: number }): Promise<void> } };
/** An installed Chromium web app: the browser wakes the service worker about hourly (Periodic Background Sync), which nudges an open window to run what is due. No-op elsewhere. */
const wake = async () => void (await (globalThis.navigator?.serviceWorker?.ready as Promise<Periodic> | undefined)?.then((r) => r.periodicSync?.register("utopia-schedule", { minInterval: 3_600_000 })).catch(() => undefined));

defineNative("background", { permission: "background", run: async ({ a, app }: Call) => {
  const { asked, ask, scheduleText } = await import("@utopia/runner/schedule");
  if (a.run == null) return asked(app).map(scheduleText);
  const run = String(a.run), { library } = await import("@utopia/device/device"), { needsScreen } = await import("@utopia/runtime/package");
  const actions = library.get(app)?.utopia.actions, ops = actions?.[run];
  if (!a.off && !Array.isArray(ops)) throw new Error(`This app has no action ${run}`);
  const screen = a.off ? undefined : needsScreen(ops, actions);
  if (screen) throw new Error(`${run} can't run in the background: it uses ${screen}, which needs the screen`);
  const set = ask(app, { run, every: a.every, at: a.at, days: a.days }, a.off === true);
  if (!a.off) await wake();
  return set.map(scheduleText);
} });
