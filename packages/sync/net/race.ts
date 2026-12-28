// ADR 0069 (4): try every live route at once, the first good answer wins, the rest are cancelled. The winner's round-trip is
// remembered so the next race starts the likeliest route first. Pure: routes are `attempt` callbacks, tests use fakes.
import type { Race, Route } from "../../../spec/v3/sync";

const rtt = new Map<string, number>(); // route key -> last winning round-trip (ms)
const key = (r: Route) => `${r.kind}:${r.id}`;
/** Fastest known first; unknown routes after, in given order. */
export const byRtt = (routes: Route[]): Route[] => [...routes].sort((a, b) => (rtt.get(key(a)) ?? Infinity) - (rtt.get(key(b)) ?? Infinity));
export const forgetRtt = () => rtt.clear();

export const race: Race = async (routes, attempt, opts = {}) => {
  if (!routes.length) throw new Error("no route to race");
  const ctls = routes.map(() => new AbortController());
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      const errors: unknown[] = [];
      if (opts.timeoutMs) timer = setTimeout(() => reject(new Error(`no route answered in ${opts.timeoutMs} ms`)), opts.timeoutMs);
      byRtt(routes).forEach((r) => {
        const c = ctls[routes.indexOf(r)];
        attempt(r, c.signal).then(
          (value) => { const ms = Date.now() - t0; rtt.set(key(r), ms); r.rttMs = ms; resolve({ route: r, value }); },
          (e) => { if (!c.signal.aborted && errors.push(e) === routes.length) reject(errors[0]); },
        );
      });
    });
  } finally {
    clearTimeout(timer);
    ctls.forEach((c) => c.abort()); // losers (and the winner, already done) are cancelled
  }
};

/** `run[route]` gives undefined when the route isn't set up here, else whether a round happened. All set-up routes start together; the first that reports a round wins, the others are not waited on. */
import { has } from "@utopia/net/build";
import type { Route as Name } from "../routes";
export async function climbRace(order: Name[], run: Partial<Record<Name, () => Promise<boolean> | undefined>>, fail: (r: Name, e: unknown) => void = () => undefined): Promise<{ via?: Name; error?: unknown; tried: number }> {
  const live = order.filter((n) => has("sync", n) && run[n]);
  const started = live.map((n) => ({ n, p: run[n]!() })).filter((x) => x.p);
  if (!started.length) return { tried: 0 };
  const routes = started.map((x) => ({ kind: x.n, id: x.n }) as unknown as Route);
  const errs = new Map<Name, unknown>(); // the first real throw in route order (not whichever failed fastest), never a route with nothing to reach
  try {
    const w = await race(routes, async (r) => { const s = started[routes.indexOf(r)]; try { if (await s.p) return s.n; } catch (e) { errs.set(s.n, e); fail(s.n, e); throw e; } throw new Error("nothing to reach"); });
    return { via: w.value, tried: started.length };
  } catch { return { error: started.map((x) => x.n).filter((n) => errs.has(n)).map((n) => errs.get(n))[0], tried: started.length }; }
}
