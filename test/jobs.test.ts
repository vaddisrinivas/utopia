// Portable jobs (ADR 0046): sealed to one device, carried by the relay's per-device mailbox, run once, resumable, dead-lettered after N tries.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { approve, enable, requests, round, type Keep, type Rooms, type State } from "../packages/sync/devicekeys";
import { receive, send, mailOf } from "../packages/sync/jobs";
import { setRoot } from "../packages/sync/sync";
import { jobsPass, makeQueue, pipelineExec } from "../packages/runner/queue";
import { history, type Step } from "../packages/runner/pipeline";
import { health } from "../packages/runner/health";

process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-jobs-"));
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));

const CODE = "jobs-test-code-aaaa";
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const rooms = () => { const boxes = new Map<string, { rev: number; blob?: string }>(); const io: Rooms = (s) => { const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!; return { get: async () => ({ rev: b.rev, blob: b.blob }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) }; }; return io; };
const keep = (): Keep & { s: State | null } => { const k = { s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
/** Three devices in one ring: a Mac (sender), a Pi (runner) and a Tablet (bystander). */
async function ring() {
  setRoot(CODE);
  const io = rooms(), mac = keep(), pi = keep(), tab = keep();
  await enable(mac, CODE, io, "Mac");
  for (const [k, n] of [[pi, "Pi"], [tab, "Tablet"]] as const) { await round(k, CODE, io, n); const ask = (await requests(mac.s!, io)).find((a) => a.name === n)!; await approve(mac, io, ask.id); await round(k, CODE, io, n); }
  await round(mac, CODE, io, "Mac");
  return { mac: mac.s!, pi: pi.s!, tab: tab.s! };
}
const mail = (st: State) => mailOf(base, st, undefined, 0);
const num = (v: unknown): v is number => typeof v === "number";
const step = (id: string, run: Step<number, number>["run"]): Step<never, unknown> => ({ id, in: num, out: num, run } as never);
const fast = { waits: [0], backoff: [10, 10] };

describe("jobs", () => {
  it("the relay sees only ciphertext and sizes", async () => {
    const { mac, pi } = await ring();
    await send(mac, mail(mac), pi.id, { cap: "secretapp.shred", args: { note: "hunter2" } });
    const raw = await (await fetch(`${base}/signal/${await roomOf(mac)}/${pi.id}?after=0`)).text();
    expect(raw).not.toMatch(/secretapp|shred|hunter2|idempotency|utopia\.job/);
    const { msgs } = JSON.parse(raw) as { msgs: { from: string; blob: string }[] };
    expect(msgs).toHaveLength(1);
    expect(msgs[0].from).toBe(mac.id);
    expect(msgs[0].blob).toMatch(/^[0-9a-f]+$/);
  });

  it("a job sealed for another device is refused; a forged sender too", async () => {
    const { mac, pi, tab } = await ring();
    await send(mac, mail(mac), pi.id, { cap: "a.b" });
    const got = await receive(tab, mail(tab), 0);
    expect(got.jobs).toEqual([]); // the tablet shares the code and the ring, and still can't open it
    const tabBox = await fetch(`${base}/signal/${await roomOf(mac)}/${pi.id}?after=0`).then((r) => r.json()) as { msgs: unknown[] }; // (the Pi's box is drained by this read; the tablet saw nothing)
    expect(tabBox.msgs.length).toBe(1);
    // a letter put in the tablet's box that was sealed for the Pi
    const box = mail(mac);
    await send(mac, box, pi.id, { cap: "a.b" });
    const [l] = await mail(pi).poll(pi.id, 0);
    await box.post(tab.id, mac.id, l.blob);
    const r = await receive(tab, mail(tab), 0);
    expect(r.jobs).toEqual([]);
    expect(r.refused).toHaveLength(1);
  });

  it("the Pi opens a job from the Mac; the same job sent twice runs once; the answer comes back sealed", async () => {
    const { mac, pi } = await ring();
    const exec = vi.fn(async (j: { cap: string; args: unknown }) => ({ ok: true, text: "", value: { echoed: j.args } }));
    const pass = jobsPass(() => pi, () => mail(pi), mem(), { exec, ...fast });
    const key = await send(mac, mail(mac), pi.id, { cap: "notes.export", args: { n: 1 }, key: "once" });
    await send(mac, mail(mac), pi.id, { cap: "notes.export", args: { n: 1 }, key });
    await pass.pass();
    await pass.pass();
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][0]).toMatchObject({ cap: "notes.export", from: mac.id });
    const back = await receive(mac, mail(mac), 0);
    expect(back.jobs).toHaveLength(1);
    expect(back.jobs[0]).toMatchObject({ type: "utopia.job.result", idempotencykey: "once", data: { ok: true, value: { echoed: { n: 1 } } } });
  });

  it("a crash mid-pipeline resumes from the saved steps", async () => {
    const store = mem(), first = vi.fn((n: number) => n + 1);
    let boom = true;
    const pipes = { "export.big": [step("a", first), step("b", (n) => { if (boom) throw new Error("power cut"); return n * 10; })] };
    const env = (await (async () => { const { mac, pi } = await ring(); await send(mac, mail(mac), pi.id, { cap: "export.big", args: 1 as never, key: "k1", maxattempts: 3 }); return (await receive(pi, mail(pi), 0)).jobs[0]; })());
    const q1 = makeQueue({ store, exec: pipelineExec(pipes, store), ...fast });
    q1.accept(env);
    await q1.drain();
    expect(q1.items()[0]).toMatchObject({ status: "queued", error: "power cut" });
    // the runner restarted: a fresh queue over the same store; the run record holds step a
    boom = false;
    await new Promise((r) => setTimeout(r, 15));
    const q2 = makeQueue({ store, exec: pipelineExec(pipes, store), ...fast });
    await q2.drain();
    expect(q2.items()[0]).toMatchObject({ status: "done", result: 20 });
    expect(first).toHaveBeenCalledTimes(1); // step a was not run again
    expect(history(store).filter((r) => r.pipeline === "export.big")).toHaveLength(1);
  });

  it("a job left `running` by a crash is resumed, not counted as a new try", async () => {
    const store = mem(), seen: boolean[] = [];
    const q = makeQueue({ store, exec: async (_j, c) => (seen.push(c.resume), { ok: true, text: "", value: 1 }), ...fast });
    q.accept({ specversion: "1.0", id: "x", source: "s", type: "utopia.job.run", time: "", to: "t", idempotencykey: "r", data: { cap: "a.b", args: null } });
    store.setItem("utopia:jobs", store.getItem("utopia:jobs")!.replace('"queued"', '"running"').replace('"attempt":0', '"attempt":1'));
    await q.drain();
    expect(seen).toEqual([true]);
    expect(q.items()[0]).toMatchObject({ status: "done", attempt: 1 });
  });

  it("a poison job tries N times with backoff, then sits in the dead letter list shown by health; retrying it works", async () => {
    const store = mem(); let t = 1000, ok = false;
    const exec = vi.fn(async () => (ok ? { ok: true, text: "", value: 1 } : { ok: false, text: "nope" }));
    const q = makeQueue({ store, exec, now: () => t, backoff: [100, 200], waits: [0] });
    q.accept({ specversion: "1.0", id: "p", source: "s", type: "utopia.job.run", time: "", to: "t", idempotencykey: "poison", maxattempts: 3, data: { cap: "a.b", args: null } });
    await q.drain();
    await q.drain(); // not due yet: backoff
    expect(exec).toHaveBeenCalledTimes(1);
    t += 100; await q.drain();
    t += 200; await q.drain();
    expect(exec).toHaveBeenCalledTimes(3);
    expect(q.dead()).toMatchObject([{ key: "poison", status: "dead", attempt: 3, error: "nope" }]);
    t += 1e6; await q.drain();
    expect(exec).toHaveBeenCalledTimes(3); // dead letters don't run again by themselves
    expect(health({ passes: 1, failures: 0, lastError: null, lastAt: t }, { intervalMs: 1000, once: false }, t, t, q.diag()).jobs).toMatchObject({ dead: [{ key: "poison", cap: "a.b", attempts: 3 }] });
    ok = true; expect(q.retryDead("poison")).toBe(true);
    await q.drain();
    expect(q.items()[0].status).toBe("done");
  });
});

const roomOf = async (st: State) => bytesToHex(sha256(new TextEncoder().encode(`utopia-live/room/jobs:${st.code}`))).slice(0, 32);
