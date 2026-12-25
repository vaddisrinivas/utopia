// The device side of durable jobs (ADR 0065, ADR 0069): the jobs the person set up (localStorage "utopia:jobs"), offered each geofence crossing and each drained hook
// through dispatch(), with the same claim-before-run store and the one action door (execute) as the executor. Nothing here runs unless a job is listed.
import { dispatch, type Deps, type Event, type Job } from "./index";
import { ls } from "@utopia/util/store";
import { log } from "@utopia/net/log";

const JOBS = "utopia:jobs";
const deviceJobs = (): Job[] => { try { const j = JSON.parse(ls()?.getItem(JOBS) ?? "[]"); return Array.isArray(j) ? j : []; } catch { return []; } };
export const setDeviceJobs = (j: Job[]) => ls()?.setItem(JOBS, JSON.stringify(j));

const deps = (): Deps => ({
  store: { get: (k) => ls()?.getItem(`utopia:${k}`) ?? null, set: (k, v) => void ls()?.setItem(`utopia:${k}`, v) },
  exec: async (cap, args, caller) => { const r = await (await import("../capabilities")).execute(cap, args, caller as never); return r.ok ? { ok: true, value: r.value } : { ok: false, text: r.text }; },
});
/** Offers events to the listed jobs; a no-op (and no imports) when there are none. */
export async function runDeviceJobs(events: Event[]): Promise<void> {
  const jobs = deviceJobs();
  if (jobs.length) for (const e of events) await dispatch(jobs, e, deps()).catch((e: unknown) => log("", "workflow", `job not run: ${String(e)}`));
}
