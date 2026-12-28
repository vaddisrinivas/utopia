// @no-shell
// A share that moves to a new code (ADR 0167): two of the owner's devices at once, a move cut off, a member back after months, and an old space that can't be read.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { close, joinShare, newShare, passes, rotate, space as derived, shareText, slice, syncShare, type Share, type Slice } from "@utopia/runtime/session/shared";
import { type Members } from "@utopia/runtime/session/session";
import { seal, space } from "@utopia/runtime/session/sync";

type Row = { id: string; t: string };
const lib = (items: Row[], more = {}) => ({ order: ["g"], apps: { g: { name: "G", utopia: { id: "g" } } }, data: { g: { items, ...more } }, signers: {} }) as unknown as Slice;
const rows = (s: Slice) => (s.data?.g as { items: Row[] } | undefined)?.items ?? [];
const texts = (s: Slice) => rows(s).map((i) => i.t).sort();
const plus = (s: Slice, id: string, t: string): Slice => ({ ...slice(s, "g"), data: { g: { ...(s.data!.g as object), items: [...rows(s), { id, t }] } } }) as Slice;
let relay = "", dir = "", server: { close(): void };
beforeAll(async () => {
  dir = process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-move-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());
const forget = (id: string) => rmSync(join(dir, `${id}.json`)); // throws when it isn't there: the test must remove something real
const holds = async (id: string) => ((await (await fetch(`${relay}/s/${id}`)).json()) as { rev: number }).rev > 0;

/** An owner, two editors, and what each of them holds. */
async function three() {
  const owner = newShare(relay, "g"), ann = joinShare(shareText(owner)), bob = joinShare(shareText(owner));
  let base = await syncShare(owner, {}, lib([{ id: "1", t: "Milk" }]));
  await syncShare(ann, {}, {}); await syncShare(bob, {}, {});
  base = await syncShare(owner, base, slice(base, "g"));
  const members: Members = { ...base.members, ...Object.fromEntries(Object.entries(base.asks!).map(([k, a]) => [k, { role: "editor" as const, key: a.key }])) };
  base = await syncShare(owner, base, { ...slice(base, "g"), members });
  return { owner, ann, bob, base, annBase: await syncShare(ann, {}, {}), bobBase: await syncShare(bob, {}, {}) };
}
const go = (c: Share, b: Slice, mine = slice(b, "g")) => syncShare(c, b, mine);

describe("two of the owner's devices move the share at the same moment", () => {
  it("they end on one code, and what each had is there", async () => {
    const { owner, base, ann, annBase } = await three(), second = { ...owner };
    const [a, b] = await Promise.all([rotate(owner, { ...plus(base, "2", "Eggs"), members: base.members, head: base.head }, [], base), rotate(second, { ...plus(base, "3", "Tea"), members: base.members, head: base.head }, [], base)]);
    expect(b.share.code).toBe(a.share.code);
    expect(a.share.code).not.toBe(owner.code);
    await go(a.share, a.base); const last = await go(b.share, b.base);
    expect(texts(last)).toEqual(["Eggs", "Milk", "Tea"]);
    expect(texts(await go(ann, annBase))).toEqual(["Eggs", "Milk", "Tea"]);
  });
  it("the one that comes later follows; it does not read the move as the end of its share", async () => {
    const { owner, base } = await three(), second = { ...owner };
    const moved = await rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [], base);
    const got = await go(second, base, plus(base, "2", "Eggs"));
    expect(second.code).toBe(moved.share.code);
    expect(second.role).toBe("owner");
    expect(texts(got)).toEqual(["Eggs", "Milk"]);
  });
  it("a move that was cut off after the close ends on the same code when it is done again", async () => {
    const { owner, base, ann, annBase } = await three();
    const part = { ...slice(base, "g"), members: base.members, head: base.head };
    const first = await rotate({ ...owner }, part, [], base); // its answer never reached the disk: this device still holds the old code
    const again = { ...owner }, got = await go(again, base);
    expect(again.code).toBe(first.share.code);
    expect(texts(got)).toEqual(["Milk"]);
    await go(ann, annBase);
    expect(ann.code).toBe(first.share.code);
  });
});

describe("a member back after months with changes that were never sent", () => {
  it("follows from its box when the relay has forgotten the closed space", async () => {
    const { owner, bob, base, bobBase } = await three(), old = space(owner.code).id;
    const moved = await rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [], base);
    forget(old);
    expect(texts(await go(bob, bobBase, plus(bobBase, "9", "Bob's")))).toEqual(["Bob's", "Milk"]);
    expect(bob.code).toBe(moved.share.code);
    expect(await holds(old)).toBe(false);
    expect(texts(await go(moved.share, moved.base))).toEqual(["Bob's", "Milk"]);
  });
  it("with everything gone it doesn't start the old space again, and says so instead of ending quietly", async () => {
    const { owner, bob, bobBase } = await three(), old = space(owner.code).id;
    for (const f of (await import("node:fs")).readdirSync(dir).filter((x) => x.endsWith(".json"))) rmSync(join(dir, f));
    const seen = { get: () => 5, set: () => undefined, had: () => false }; // as device.ts passes it for a member
    await expect(syncShare(bob, bobBase, plus(bobBase, "9", "Bob's"), undefined, seen)).rejects.toThrow();
    expect(await holds(old)).toBe(false); // it had read revisions there before, so an empty answer is a loss, not a start
  });
});

describe("the old content is read whole before anything moves", () => {
  it("an old space that can't be read stops the move: nothing is closed, nobody is told, the code stays", async () => {
    const { owner, base, ann, annBase } = await three(), old = space(owner.code).id, real = globalThis.fetch;
    for (const answer of [() => new Response("busy", { status: 503 }), () => new Response('{"rev":9,"bl')]) {
      globalThis.fetch = ((u: string, i?: RequestInit) => (String(u).includes(old) && i?.method !== "PUT" ? Promise.resolve(answer()) : real(u, i))) as typeof fetch;
      try { await expect(rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [], base)).rejects.toThrow(); } finally { globalThis.fetch = real; }
    }
    const code = owner.code; await go(ann, annBase);
    expect(ann.code).toBe(code);
    expect(texts(await go(owner, base))).toEqual(["Milk"]);
  });
  // Anyone with an old link can write into the old space. That must not hold up a removal, nor pass for "everything was deleted".
  it.each([["signed by nobody on the list", true], ["sealed with another key", false]])("what a stranger wrote there (%s) neither stops the move nor deletes anything", async (_what, ours) => {
    const { owner, ann, bob, base, annBase } = await three(), s = space(owner.code);
    const { rev } = (await (await fetch(`${relay}/s/${s.id}`)).json()) as { rev: number };
    const res = await fetch(`${relay}/s/${s.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob: seal(ours ? s.key : space(newShare(relay, "g").code).key, { signed: "{}", by: "nobody", sig: "00" }, s.id, rev + 1) }) });
    expect(res.ok).toBe(true);
    const moved = await rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [bob.me], base);
    expect(texts(moved.base)).toEqual(["Milk"]);
    expect(texts(await go(ann, annBase))).toEqual(["Milk"]);
    expect(ann.code).toBe(moved.share.code);
    await expect(go(bob, {}, {})).rejects.toThrow(/removed/);
  });
});

describe("the owner's phone set up from a copy older than a removal", () => {
  it("does not let the removed person back in when it renews the passes", async () => {
    const { owner, bob, base, bobBase } = await three(), old = { ...owner }, part = { ...slice(base, "g"), members: base.members, head: base.head };
    const moved = await rotate(owner, part, [bob.me], base);
    const later = passes(old, base.members!, old.key, Date.now() + 2 * 864e5), got = await syncShare(old, base, { ...slice(base, "g"), members: later });
    expect(old.code).toBe(moved.share.code);
    expect(Object.keys(got.members!)).not.toContain(bob.me);
    expect(Object.keys((await go(old, got)).members!)).not.toContain(bob.me);
    await expect(go(bob, bobBase)).rejects.toThrow(/removed/);
  });
  it("does not make somebody an editor again who is a reader since", async () => {
    const { owner, bob, base } = await three(), old = { ...owner }, members = { ...base.members!, [bob.me]: { ...base.members![bob.me], role: "viewer" as const } };
    await go(owner, base, { ...slice(base, "g"), members });
    const got = await syncShare(old, base, { ...slice(base, "g"), members: passes(old, base.members!, old.key, Date.now() + 2 * 864e5) });
    expect(got.members![bob.me].role).toBe("viewer");
  });
});

describe("the key of a share that is over here", () => {
  it.each(["a member leaves", "the owner stops", "a member is removed"] as const)("does not stay in memory when %s", async (how) => {
    const { owner, bob, base, bobBase } = await three(), code = bob.code, kept = derived(code);
    expect(derived(code), "control: it is kept while the share lasts").toBe(kept);
    if (how === "a member leaves") await syncShare(bob, bobBase, slice(bobBase, "g"), undefined, undefined, true);
    else if (how === "the owner stops") await close(owner);
    else { await rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [bob.me], base); await expect(go(bob, bobBase)).rejects.toThrow(/removed/); }
    expect(derived(code)).not.toBe(kept);
  });
});

describe("an older copy of the owner's phone that changes something about a person", () => {
  it.each(["removed", "a reader"] as const)("naming a stand-in does not undo that they are %s since", async (since) => {
    const { owner, bob, base } = await three(), old = { ...owner }, part = { ...slice(base, "g"), members: base.members, head: base.head };
    const moved = since === "removed" ? await rotate(owner, part, [bob.me], base) : undefined;
    if (!moved) await go(owner, base, { ...slice(base, "g"), members: { ...base.members!, [bob.me]: { ...base.members![bob.me], role: "viewer" } } });
    const got = await syncShare(old, base, { ...slice(base, "g"), members: { ...base.members!, [bob.me]: { ...base.members![bob.me], standIn: true } } });
    expect(got.members![bob.me]?.role).toBe(since === "removed" ? undefined : "viewer");
    if (moved) expect(old.code).toBe(moved.share.code);
    else expect(got.members![bob.me].standIn, "what was meant arrives").toBe(true);
  });
});
