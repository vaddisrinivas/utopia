// The runner's job queue (ADR 0046): jobs other devices sent (packages/sync/jobs.ts) wait here, saved in the runner's store, so a restart loses none.
// claim → run (the action engine, caller `job`) → ack. A failure retries later with a backoff; after `max` tries it goes to the dead letter list,
// which the runner's health shows and a person can retry. The same idempotencykey is one job: a second delivery runs nothing.
import { agentGate } from "@utopia/runtime/safety";
import type { Json } from "@utopia/a2ui/types";
import { log } from "@utopia/net/log";
import { allows, trust, verify } from "@utopia/spec/tokens";
import type { State } from "@utopia/sync/devicekeys";
import { receive, reply, type Envelope } from "@utopia/sync/jobs";
import type { Mail } from "@utopia/sync/live";
import { retry } from "./trace";
import { UNSURE, unsent } from "@utopia/net/fetch";
import { tryParse } from "@utopia/util/json";

export type Status = "queued" | "running" | "done" | "dead";
export type Item = { key: string; env: Envelope; status: Status; attempt: number; max: number; due: number; runId: string; crashes?: number; error?: string; result?: Json; replied?: boolean };
/** `resume`: this job ran before (cut off by a restart, or a failed try): continue its run from its saved steps (pipeline.ts `resume: runId`). */
export type Exec = (job: { cap: string; args: Json; from: string }, ctx: { runId: string; resume: boolean }) => Promise<{ ok: boolean; text: string; value?: unknown }>;
export type Opts = {
  store: Pick<Storage, "getItem" | "setItem">; exec?: Exec; now?: () => number;
  /** Tells the sender how it went (a sealed reply). Tried again on the next pass if it throws. */
  reply?: (env: Envelope, result: Json) => Promise<void>;
  /** Tries before dead letter (a job may ask for fewer or more, up to 10), and the waits between tries. */
  max?: number; backoff?: number[]; waits?: number[];
  /** `exec` saves its steps and skips the finished ones, so a job cut off by a crash may run on. Without it, that job waits for the person. */
  resumes?: boolean;
  /** Keys that may start a chain of capability tokens (default: `trust.roots`). A job whose `data.token` is missing, bad or doesn't cover its cap is refused (ADR 0047). */
  roots?: () => readonly string[]; refused?: (env: Envelope, why: string) => void;
  /** Tokens are enforced only when roots are set or this is true; with neither, tokenless jobs are queued and `warn` hears it once. */
  requireJobToken?: boolean; warn?: (msg: string) => void;
};
const KEY = "utopia:jobs", KEEP = 200;
/** A failure in which a send may have arrived: the answer was lost on the way back. */
const LOST = /failed to fetch|load failed|network ?(error|request failed)|fetch failed|ECONNRESET|socket hang|took too long|timed? ?out/i;

export function makeQueue(o: Opts) {
  const now = o.now ?? Date.now, backoff = o.backoff ?? [30_000, 120_000, 600_000], MAX = o.max ?? 4;
  let warned = false;
  const items = (): Item[] => { return tryParse(o.store.getItem(KEY), []); };
  const save = (all: Item[]) => o.store.setItem(KEY, JSON.stringify([...all.filter((i) => i.status !== "done"), ...all.filter((i) => i.status === "done").slice(-KEEP)]));
  const put = (it: Item) => save([...items().filter((i) => i.key !== it.key), it]);
  const exec: Exec = o.exec ?? (async (j) => {
    const no = agentGate(j.cap, `job:${j.from}`, true); // another device asked and nobody is watching: the same rule as any unattended call
    return no ? { ok: false, text: no } : (await import("@utopia/runtime/capabilities")).run({ cap: j.cap, args: j.args, caller: { kind: "job", id: j.from } });
  });

  /** Takes a job in. A key seen before adds nothing (a done job's answer is sent again if the first reply didn't go). Returns whether it was new. */
  function accept(env: Envelope): boolean {
    if (items().some((i) => i.key === env.idempotencykey)) return false;
    const d = env.data as { cap?: string; token?: string } | null, roots = (o.roots ?? trust.roots)();
    if (!o.requireJobToken && !roots.length) { if (!warned) { warned = true; (o.warn ?? ((m: string) => log("runner", "workflow", m)))("[runner] no trusted roots set: queueing jobs without a capability token"); } }
    else {
      const v = typeof d?.token === "string" ? verify(d.token, { roots, now: now() }) : null, why = !v ? "no capability token" : !v.ok ? v.text : allows(v, String(d?.cap ?? ""));
      if (why) { o.refused?.(env, why); return false; }
    }
    put({ key: env.idempotencykey, env, status: "queued", attempt: 0, max: Math.min(10, env.maxattempts ?? MAX), due: 0, runId: `job-${env.idempotencykey}` });
    return true;
  }
  const answer = async (it: Item) => {
    if (it.replied || !o.reply) return;
    try { await o.reply(it.env, (it.status === "done" ? { ok: true, text: "", value: it.result } : { ok: false, text: it.error ?? "failed" }) as Json); it.replied = true; put(it); } catch { /* the next pass tries again */ }
  };

  /** One pass: runs every job that is due (a `running` one left by a crash resumes if `exec` can, else waits for the person), then answers finished ones whose reply is owed. */
  async function drain(): Promise<void> {
    for (const it of items().filter((i) => i.status === "queued" ? i.due <= now() : i.status === "running")) {
      const crashed = it.status === "running", resume = crashed || it.attempt > 0, d = it.env.data as { cap: string; args: Json };
      if (crashed) it.crashes = (it.crashes ?? 0) + 1;
      if (crashed && it.crashes! >= it.max) { Object.assign(it, { status: "dead", error: "It stopped the runner every time it ran" }); put(it); await answer(it); continue; }
      if (crashed && !o.resumes) { Object.assign(it, { status: "dead", error: `The runner stopped while it ran: ${UNSURE}` }); put(it); await answer(it); continue; }
      it.status = "running"; it.attempt += crashed ? 0 : 1; put(it); // claimed: saved before it runs
      try {
        const r = await retry(() => exec({ cap: d.cap, args: d.args, from: it.env.source }, { runId: it.runId, resume }), o.waits);
        if (!r.ok && !(r as { partial?: boolean }).partial) throw new Error(r.text || "the action failed");
        Object.assign(it, r.ok ? { status: "done", result: (r.value ?? r.text) as Json, error: undefined } : { status: "dead", error: r.text }); // part of it is saved: never run again by itself
      } catch (e) {
        let error = e instanceof Error ? e.message : String(e);
        if (LOST.test(error) && !unsent(e) && !error.includes(UNSURE)) error += `: ${UNSURE}`;
        Object.assign(it, it.attempt >= it.max || error.includes(UNSURE) ? { status: "dead", error } // a send that may have arrived waits for the person (retryDead)
          : { status: "queued", error, due: now() + (backoff[Math.min(it.attempt, backoff.length) - 1] ?? 0) });
      }
      put(it);
      if ((it.status as Status) !== "queued") await answer(it);
    }
    for (const it of items().filter((i) => i.status === "done" && !i.replied)) await answer(it);
  }
  const dead = () => items().filter((i) => i.status === "dead");
  /** Puts a dead-lettered job back for a fresh set of tries. */
  const retryDead = (key: string) => { const it = items().find((i) => i.key === key && i.status === "dead"); if (it) put({ ...it, status: "queued", attempt: 0, crashes: 0, due: 0, replied: false }); return !!it; };
  /** For the runner's health output: counts, and each dead job with why. */
  const diag = () => ({ queued: items().filter((i) => i.status === "queued").length, running: items().filter((i) => i.status === "running").length, dead: dead().map((i) => ({ key: i.key, cap: (i.env.data as { cap: string }).cap, from: i.env.source, attempts: i.attempt, error: i.error })) });
  return { accept, drain, dead, retryDead, diag, items };
}

/** The runner's job pass: fetch this device's mailbox, queue what is genuine, run what is due, send the answers back sealed. Refused letters go to `log`. */
export function jobsPass(st: () => State | null, mail: () => Mail | null, store: Opts["store"], o: Omit<Opts, "store" | "reply"> & { log?: (l: string) => void } = {}) {
  let after = 0;
  const q = makeQueue({ warn: o.log, refused: (e, why) => o.log?.(`[runner] refused a job from ${e.source}: ${why}`), ...o, store, reply: async (env, result) => { const s = st(), m = mail(); if (!s || !m) throw new Error("no device keys yet"); await reply(s, m, env, result); } });
  const pass = async (now = Date.now()) => {
    const s = st(), m = mail();
    if (!s || !m) return;
    const got = await receive(s, m, after, now);
    after = got.after;
    got.refused.forEach((r) => o.log?.(`[runner] refused a job from ${r}`));
    got.jobs.filter((e) => e.type === "utopia.job.run").forEach((e) => q.accept(e));
    await q.drain();
  };
  return { ...q, pass };
}
