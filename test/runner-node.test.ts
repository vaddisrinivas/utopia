// @no-shell
// The runner as a device (packages/runner/node.ts, ADR 0046): pairs into the ring, publishes as a node, takes sealed jobs once, refuses strangers, dead-letters poison.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { confirm, matchFor, approve, enable, requests, round, type Keep, type State } from "@utopia/sync/devicekeys";
import { mailOf, nodes, receive, send } from "@utopia/sync/jobs";
import { fileStore } from "@utopia/runner/store";
import { nodeJobs, pair, rooms } from "@utopia/runner/node";

process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-node-"));
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
let base = "";
beforeAll(async () => { await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`; });
afterAll(() => new Promise<void>((r) => relay.close(() => r())));

const keep = (): Keep & { s: State | null } => { const k = { s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
const fast = { waits: [0], backoff: [10, 10] };
/** A Mac with device keys on, and a runner that has paired (asked, been approved on the Mac, asked again). */
async function setup(code: string, o: Parameters<typeof nodeJobs>[3] = fast) {
  const mac = keep(), io = rooms(base), file = join(mkdtempSync(join(tmpdir(), "runner-node-")), "store.json"), store = fileStore(file);
  await enable(mac, code, io, "Mac");
  expect(await pair(store, base, code, "Pi")).toMatch(/^Waiting.*code \d{3}-\d{3}/);
  const [{ id }] = await requests(mac.s!, io);
  await approve(mac, io, id);
  expect(await pair(store, base, undefined, "Pi")).toMatch(new RegExp(`pair ${matchFor(mac.s!, id)}`)); // nothing is used before the numbers are compared
  expect(await pair(store, base, matchFor(mac.s!, id), "Pi")).toMatch(/^Paired/);
  expect(await pair(store, base, undefined, "Pi")).toMatch(/^Paired/); // the code is remembered in the runner's state
  const node = nodeJobs(store, base, vi.fn(), o);
  await node.run(); // publishes its descriptor
  await round(mac, code, io, "Mac");
  const pi = JSON.parse(store.getItem("utopia:runner:ring")!) as State;
  return { mac, io, store, file, node, pi };
}

describe("the runner as a device", () => {
  it("publishes as a node; the Mac finds it with nodes()", async () => {
    const { mac, pi } = await setup("node-code-aaaa-1");
    expect(nodes(mac.s)).toEqual([{ id: pi.id, name: "Pi" }]);
  });

  it("takes a sealed job once however many times it is sent, and answers sealed", async () => {
    const exec = vi.fn(async (j: { args: unknown }) => ({ ok: true, text: "", value: { echoed: j.args } }));
    const { mac, node, pi } = await setup("node-code-aaaa-2", { ...fast, exec });
    const m = mailOf(base, mac.s!, undefined, 0);
    await send(mac.s!, m, pi.id, { cap: "x.y", args: { n: 1 }, key: "k1" });
    await send(mac.s!, m, pi.id, { cap: "x.y", args: { n: 1 }, key: "k1" });
    await node.run();
    expect(exec).toHaveBeenCalledTimes(1);
    const back = await receive(mac.s!, m, 0);
    expect(back.jobs.map((e) => e.type)).toContain("utopia.job.result");
    expect(node.diag()).toMatchObject({ queued: 0, dead: [] });
  });

  it("refuses a letter from outside the ring and runs nothing", async () => {
    const exec = vi.fn(async () => ({ ok: true, text: "" }));
    const logs: string[] = [], { mac, pi, store } = await setup("node-code-aaaa-3", { ...fast, exec, log: (l) => logs.push(l) });
    const node = nodeJobs(store, base, (l) => logs.push(l), { ...fast, exec });
    await mailOf(base, mac.s!, undefined, 0).post(pi.id, "deadbeefdeadbeef", "00ff00ff"); // not sealed for it, not from a ring device
    await node.run();
    expect(exec).not.toHaveBeenCalled();
    expect(logs.join()).toMatch(/refused a job from deadbeefdeadbeef/);
  });

  it("dead-letters a poison job, shown in the queue's health", async () => {
    const exec = vi.fn(async () => { throw new Error("boom"); });
    const { mac, node, pi } = await setup("node-code-aaaa-4", { ...fast, exec });
    await send(mac.s!, mailOf(base, mac.s!, undefined, 0), pi.id, { cap: "bad.job", key: "p1", maxattempts: 1 });
    await node.run();
    expect(node.diag().dead).toEqual([expect.objectContaining({ key: "p1", cap: "bad.job", error: "boom" })]);
  });

  it("its state file holds the device state in one entry and no other plaintext of it", async () => {
    const { file, pi, mac, node } = await setup("node-code-aaaa-5");
    await send(mac.s!, mailOf(base, mac.s!, undefined, 0), pi.id, { cap: "x.y", args: { token: "hunter2" } });
    await node.run();
    const all = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>, rest = JSON.stringify({ ...all, "utopia:runner:ring": undefined });
    expect(Object.keys(all)).toContain("utopia:runner:ring");
    for (const secret of [pi.secret, pi.key!]) expect(rest).not.toContain(secret);
  });
});
