// Logic layer (ADR 0067): xstate machines as pure JSON, behaviour registered by name. Transactions, retry and error states live here.
import { createActor, fromPromise, setup, type AnyActorRef, type AnyStateMachine } from "xstate";

export type Json = Record<string, unknown>;
/** The one seam to the action engine: ADR 0065 run(capability, args, caller). Until L06 lands, hosts point it at the existing op dispatch. */
export type ActionPort = {
  run(capability: string, args: unknown, caller: string): unknown | Promise<unknown>;
  /** Data as it is now, and putting it back: what makes a transaction all-or-nothing. */
  snapshot?(): unknown;
  restore?(snapshot: unknown): void;
};
type Ev = { type: string; [k: string]: unknown };
type Fn = (a: { context: Json; event: Ev }) => unknown;
/** An action is a function, or a capability call whose args come from the context and event. */
export type ActionImpl = Fn | { capability: string; args?: unknown | ((c: Json, e: Ev) => unknown) };
export type Registry = {
  guards?: Record<string, (c: Json, e: Ev) => boolean>;
  actions?: Record<string, ActionImpl>;
  actors?: Record<string, (input: unknown) => Promise<unknown> | unknown>;
};
export type Retry = { max: number; delayMs?: number; factor?: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function withRetry<T>(fn: () => Promise<T> | T, { max, delayMs = 0, factor = 2 }: Retry): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= max) throw e;
      if (delayMs) await sleep(delayMs * factor ** i);
    }
  }
}

const TX_BEGIN = "__txBegin", TX_END = "__txEnd";

/** Rewrites the Utopia-only keys (`transaction`, `invoke.retry`) into plain xstate config. Pure; the input is untouched. */
export function lower(def: Json, retries: Record<string, Retry> = {}): Json {
  const walk = (s: Json, path: string): Json => {
    const { transaction, states, invoke, ...rest } = s as Json & { transaction?: boolean; states?: Record<string, Json>; invoke?: Json };
    const out: Json = { ...rest };
    if (invoke) {
      const { retry, ...inv } = invoke as Json & { retry?: Retry };
      if (retry) retries[`${path}:${String(inv.src)}`] = retry;
      out.invoke = { ...inv, src: retry ? `${String(inv.src)}#${path}` : inv.src };
      if (retry) retries[`${String(inv.src)}#${path}`] = retry;
    }
    if (transaction) {
      const list = (v: unknown) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
      out.entry = [TX_BEGIN, ...list(rest.entry)];
      out.exit = [...list(rest.exit), TX_END];
    }
    if (states) out.states = Object.fromEntries(Object.entries(states).map(([k, v]) => [k, walk(v, `${path}.${k}`)]));
    return out;
  };
  const { states, ...top } = def as Json & { states: Record<string, Json> };
  return { ...top, states: Object.fromEntries(Object.entries(states).map(([k, v]) => [k, walk(v, k)])) };
}

/** Builds the xstate machine for a JSON definition. Unregistered names fail at build, not mid-run. */
export function compile(def: Json, reg: Registry = {}, port?: ActionPort, caller = "logic"): AnyStateMachine {
  const retries: Record<string, Retry> = {};
  const config = lower(def, retries);
  const stack: unknown[] = [];
  const actions: Record<string, (a: { context: Json; event: Ev }) => void> = {
    [TX_BEGIN]: () => void stack.push(port?.snapshot?.()),
    // leaving on an error event puts everything back; any other exit keeps the writes
    [TX_END]: ({ event }) => { const s = stack.pop(); if (/^xstate\.error/.test(event.type) && port?.restore) port.restore(s); },
  };
  for (const [n, a] of Object.entries(reg.actions ?? {})) {
    actions[n] = typeof a === "function" ? (x) => void a(x) : ({ context, event }) => {
      void port?.run(a.capability, typeof a.args === "function" ? (a.args as (c: Json, e: Ev) => unknown)(context, event) : a.args, caller);
    };
  }
  const actors: Record<string, ReturnType<typeof fromPromise>> = {};
  const impl = (n: string) => { const f = reg.actors?.[n.split("#")[0]]; return f && ((i: unknown) => Promise.resolve(f(i))); };
  for (const n of new Set([...Object.keys(reg.actors ?? {}), ...Object.keys(retries).filter((k) => k.includes("#"))])) {
    const run = impl(n), r = retries[n];
    if (run) actors[n] = fromPromise(({ input }) => (r ? withRetry(() => run(input), r) : run(input)));
  }
  return setup({ guards: Object.fromEntries(Object.entries(reg.guards ?? {}).map(([n, g]) => [n, ({ context, event }: { context: Json; event: Ev }) => g(context, event)])) as never, actions: actions as never, actors: actors as never }).createMachine(config as never) as unknown as AnyStateMachine;
}

export type Running = { actor: AnyActorRef; send(e: Ev): void; state(): unknown; context(): Json; stop(): void; done: Promise<unknown> };
/** Starts a machine. `done` settles when it reaches a final state. */
export function start(def: Json, reg: Registry = {}, port?: ActionPort, opts: { caller?: string; input?: unknown } = {}): Running {
  const actor = createActor(compile(def, reg, port, opts.caller), { input: opts.input });
  const done = new Promise<unknown>((res, rej) => { actor.subscribe({ complete: () => res(actor.getSnapshot().output), error: rej }); });
  actor.start();
  return { actor, send: (e) => actor.send(e as never), state: () => actor.getSnapshot().value, context: () => actor.getSnapshot().context as Json, stop: () => actor.stop(), done };
}

/** All-or-nothing steps outside a machine: each runs through the port; the first failure restores the data and rethrows. */
export async function transaction(port: ActionPort, steps: { capability: string; args?: unknown }[], caller = "logic") {
  const before = port.snapshot?.();
  try { for (const s of steps) await port.run(s.capability, s.args, caller); } catch (e) { port.restore?.(before); throw e; }
}

export { checkLogic } from "./check";
