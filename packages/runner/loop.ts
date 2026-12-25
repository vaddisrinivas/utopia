// The always-on loop. A pass drives the SAME device background path a phone runs when the system wakes it (background.ts →
// flows.ts runSchedules, checkToEnd): app schedules come due, `when: connector` rules poll their watch ops, `when: webhook` rules drain
// what the relay queued, and firing rules push through the headless `native` (push.mts). The loop just decides when a pass runs
// and keeps going; it reuses, never reimplements, that logic. Injecting runBackground/now/timers keeps it testable with a fake relay.
import type { RunnerConfig } from "./config";
import { makeLedger, type Ledger } from "./runs";

export type RunnerDeps = {
  /** One pass of the device background path. Throwing is fine: the loop logs it and keeps its schedule. */
  runBackground: (now: number) => Promise<unknown>;
  /** Jobs other devices sent (queue.ts): one pass fetches and runs what is due. Its failure is the pass's failure. */
  runJobs?: (now: number) => Promise<unknown>;
  /** Where each pass is listed (runs.ts), so the result is in the runner's synced data even when no device was awake. */
  ledger?: Ledger;
  now?: () => number;
  log?: (line: string) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
};

export type RunnerStats = { passes: number; failures: number; lastError: string | null; lastAt: number | null };

/** Builds the runner. `tick` runs one pass; `start` runs passes every intervalMs (or one, when config.once) until `stop`. */
export function makeRunner(config: RunnerConfig, deps: RunnerDeps) {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((l: string) => console.log(l));
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const ledger = deps.ledger ?? (globalThis.localStorage ? makeLedger(globalThis.localStorage) : undefined); // the runner process has its data file as localStorage
  const stats: RunnerStats = { passes: 0, failures: 0, lastError: null, lastAt: null };

  const tick = async (): Promise<void> => {
    const at = now();
    stats.passes++;
    stats.lastAt = at;
    try {
      await deps.runBackground(at);
      await deps.runJobs?.(at);
      stats.lastError = null;
      ledger?.add({ at, ok: true });
    } catch (e) {
      stats.failures++;
      stats.lastError = e instanceof Error ? e.message : String(e);
      ledger?.add({ at, ok: false, error: stats.lastError });
      log(`[runner] pass failed: ${stats.lastError}`); // kept going; a phone's background run swallows failures the same way
    }
  };

  let timer: unknown = null, stopped = false, done: () => void = () => undefined;
  const schedule = () => {
    if (stopped || config.once) return void done();
    timer = setTimer(() => void tick().finally(schedule), config.intervalMs);
  };

  /** Runs the first pass now, then every intervalMs (or stops after one, when config.once). Resolves once stopped. */
  const start = (): Promise<void> => {
    stopped = false;
    const waited = new Promise<void>((r) => (done = r));
    log(config.relay ? `[runner] relay ${config.relay}, every ${Math.round(config.intervalMs / 1000)}s${config.once ? " (once)" : ""}` : "[runner] no relay set: schedules only");
    void tick().finally(schedule);
    return waited;
  };

  const stop = () => {
    stopped = true;
    if (timer != null) clearTimer(timer);
    timer = null;
    done();
  };

  return { tick, start, stop, stats };
}
