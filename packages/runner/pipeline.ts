import { shortId } from "@utopia/util/id";
import { tryParse } from "@utopia/util/json";
// Tool pipelines: steps run in order, each step's output is the next one's input, checked by a guard. A layer that flows (and anything else) call;
// it is not a second workflow engine: no triggers, no rules, no consent: whoever starts a pipeline has already passed those gates.
// Safe by construction: steps get their input as a frozen value and never write to it, a run is saved after every step (so it resumes after a restart
// with finished steps skipped), cancel and failure leave the input and the finished steps' saved outputs as they were, and an outside send goes through
// `once(key, send)`: a done-marker is saved, and the key is passed to the sender so the other end can drop a repeat too.
export type Guard<T> = (v: unknown) => v is T;
export type Ctx = {
  signal: AbortSignal;
  /** Fraction of this step done, 0..1 (a step may call it as often as it likes). */
  progress(f: number): void;
  /** Runs an outside send once per `key`, ever (for this pipeline run): a done run returns its saved result; the sender gets the key to pass on as an idempotency key. */
  once<T>(key: string, send: (idempotencyKey: string) => Promise<T>): Promise<T>;
};
export type Step<I = never, O = unknown> = { id: string; in: Guard<I>; out: Guard<O>; run(input: I, ctx: Ctx): Promise<O> | O };
export type Status = "running" | "done" | "failed" | "cancelled";
export type Run = { id: string; pipeline: string; input: unknown; status: Status; at: number; ended?: number; step: number; outputs: unknown[]; sent: Record<string, unknown>; error?: string; progress: number };

const KEY = "utopia:pipelines", KEEP = 50;
type Opts = { store?: Pick<Storage, "getItem" | "setItem">; now?: () => number; id?: () => string; signal?: AbortSignal; onProgress?: (run: Run) => void };
const read = (s: Opts["store"]): Run[] => { return tryParse(s!.getItem(KEY), []); };
const save = (s: Opts["store"], run: Run) => {
  const all = read(s).filter((r) => r.id !== run.id);
  s!.setItem(KEY, JSON.stringify([...all, run].slice(-KEEP * 2).filter((r, i, a) => r.status === "running" || a.length - i <= KEEP))); // history keeps the last 50 finished runs; a running one is never dropped
};

/** Run history, newest last. */
export const history = (store: Opts["store"] = globalThis.localStorage) => read(store);
/** Runs that were interrupted (the app closed mid-run): resume each with `run(def, { resume: id })`. */
export const interrupted = (store: Opts["store"] = globalThis.localStorage) => read(store).filter((r) => r.status === "running");

const fail = (s: string): never => { throw new Error(s); };
/** Runs (or resumes) a pipeline. Resolves with the last step's output; rejects with the failure or an AbortError, after saving the state. */
export async function runPipeline<O = unknown>(name: string, steps: Step<never, unknown>[], input: unknown, o: Opts & { resume?: string } = {}): Promise<O> {
  const store = o.store ?? globalThis.localStorage, now = o.now ?? Date.now, ac = new AbortController();
  o.signal?.addEventListener("abort", () => ac.abort(), { once: true });
  const prior = o.resume ? read(store).find((r) => r.id === o.resume) : undefined;
  if (o.resume && (!prior || prior.pipeline !== name)) fail(`No interrupted ${name} run ${o.resume}`);
  const run: Run = prior ? { ...prior, status: "running", error: undefined } : { id: o.id?.() ?? `${now().toString(36)}-${shortId(6)}`, pipeline: name, input, status: "running", at: now(), step: 0, outputs: [], sent: {}, progress: 0 };
  const put = () => (save(store, run), o.onProgress?.(run));
  const finish = (status: Status, error?: string) => { run.status = status; run.ended = now(); if (error) run.error = error; put(); };
  put();
  try {
    for (; run.step < steps.length; run.step++) {
      const st = steps[run.step], inp = run.step ? run.outputs[run.step - 1] : run.input;
      if (ac.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (!(st.in as Guard<unknown>)(inp)) fail(`${st.id}: its input is not what this step takes`);
      const ctx: Ctx = {
        signal: ac.signal,
        progress: (f) => { run.progress = (run.step + Math.min(1, Math.max(0, f))) / steps.length; o.onProgress?.(run); },
        once: async (key, send) => {
          if (key in run.sent) return run.sent[key] as never;
          const r = await send(`${run.id}:${key}`);
          run.sent[key] = r ?? null;
          put(); // marked done before anything else can fail
          return r;
        },
      };
      const out = await st.run(structuredClone(inp) as never, ctx);
      if (ac.signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (!st.out(out)) fail(`${st.id}: its result is not what the next step takes`);
      run.outputs[run.step] = out;
      run.progress = (run.step + 1) / steps.length;
      put();
    }
    finish("done");
    return run.outputs[steps.length - 1] as O;
  } catch (e) {
    const cancelled = (e as Error)?.name === "AbortError" || ac.signal.aborted;
    finish(cancelled ? "cancelled" : "failed", cancelled ? undefined : e instanceof Error ? e.message : String(e));
    throw e;
  }
}
