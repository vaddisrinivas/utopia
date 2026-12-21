import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { jobEnvelope } from "../../contracts/schemas";
import type { Json } from "@utopia/a2ui/types";
import { descriptors, inRing, openOwn, ringMac, sealFor, type State } from "./devicekeys";
import { httpMail, type Mail } from "./live";
import { UserError } from "@utopia/util/say";

/**
 * Portable jobs (ADR 0046): a CloudEvents envelope around one action, sealed to the target device's key and carried as an opaque blob in the relay's
 * per-device mailbox (/signal, room from the sync code, box = the device id). The whole envelope is inside the seal, so the relay sees a letter's sender, box and
 * size, nothing else (not the action, not the idempotency key). A reply is the same, sealed back to the sender. The mailbox is bounded in size (16 KB), age
 * (15 minutes idle) and count; a job that must outlive that is re-sent (same idempotencykey: it runs once).
 */
export type Envelope = ReturnType<typeof jobEnvelope.parse>;
export type Job = { cap: string; args?: Json; token?: string; key?: string; maxattempts?: number; resumefrom?: number; deadline?: string };
/** The job's mailbox on a relay: a room only holders of this ring's sync code can name. */
export const mailOf = (relay: string, st: State, f?: typeof fetch, wait?: number): Mail => httpMail(relay, `jobs:${st.code}`, f, wait);

const post = async (st: State, mail: Mail, env: Envelope) => {
  const sealed = sealFor(st, env.to, { ...env, sig: ringMac(st, env) });
  if (sealed.length > 16_384) throw new UserError("This job is too big to send: keep it small and pass a link");
  await mail.make();
  await mail.post(env.to, st.id, sealed);
};
const base = (st: State, now: number) => ({ specversion: "1.0" as const, id: bytesToHex(randomBytes(8)), source: st.id, time: new Date(now).toISOString(), datacontenttype: "application/json" });

/** Sends a job to another of your devices. Returns the idempotencykey (give it again to send the same job twice: it still runs once). */
export async function send(st: State, mail: Mail, toDevice: string, job: Job, now = Date.now()): Promise<string> {
  const b = base(st, now), key = job.key ?? b.id;
  await post(st, mail, { ...b, type: "utopia.job.run", subject: job.cap, to: toDevice, idempotencykey: key, attempt: 1, ...(job.maxattempts && { maxattempts: job.maxattempts }), ...(job.deadline && { deadline: job.deadline }), ...(job.resumefrom !== undefined && { resumefrom: job.resumefrom }), data: { cap: job.cap, args: job.args ?? null, ...(job.token && { token: job.token }) } });
  return key;
}
/** Sends the answer to a job back to the device that sent it. */
export const reply = (st: State, mail: Mail, to: Envelope, result: Json, now = Date.now()) =>
  post(st, mail, { ...base(st, now), type: "utopia.job.result", subject: to.subject, to: to.source, idempotencykey: to.idempotencykey, data: result });

/** What this device's mailbox holds, opened. A letter that isn't for this device, isn't from a device in the ring, is changed, malformed or past its deadline is `refused` (never run). `after` is the last letter seen. */
export async function receive(st: State, mail: Mail, after: number, now = Date.now()): Promise<{ jobs: Envelope[]; refused: string[]; after: number }> {
  const jobs: Envelope[] = [], refused: string[] = [];
  for (const l of await mail.poll(st.id, after)) {
    after = Math.max(after, l.n);
    try {
      const { sig, ...raw } = openOwn(st, l.blob) as { sig?: string }, env = jobEnvelope.parse(raw);
      if (env.to !== st.id || env.source !== l.from || !inRing(st, env.source)) throw new UserError("not from a device in your ring");
      if (sig !== ringMac(st, raw)) throw new UserError("changed on the way");
      if (env.deadline && Date.parse(env.deadline) < now) throw new UserError("past its deadline");
      jobs.push(env);
    } catch (e) { refused.push(`${l.from}: ${(e as Error).message}`); }
  }
  return { jobs, refused, after };
}
/** The devices that take jobs (role `node` in their published descriptor), by id: pick one as `toDevice` for `send`. */
export const nodes = (st: State | null) => Object.entries(descriptors(st)).filter(([id, d]) => d.roles.includes("node") && id !== st?.id).map(([id, d]) => ({ id, name: d.name }));
