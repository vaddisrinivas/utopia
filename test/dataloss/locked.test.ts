// Scenario 9 (docs/maintainer/data-loss-tests.md): a locked app's sealed data and conflicts, and keys that are wrong, missing or on another device.
import { describe, expect, it, vi } from "vitest";
import "./env";

let shut = true, wrongKey = false;
vi.doMock("../../packages/device/applock", async (orig) => ({
  ...(await orig<typeof import("../../packages/device/applock")>()),
  unseal: (_id: string, v: { $sealed: string }) => { if (shut) throw new Error("locked"); if (wrongKey) throw new Error("Sealed under another key"); return JSON.parse(Buffer.from(v.$sealed, "hex").toString()); },
  toStore: (_id: string, v: unknown) => ({ $sealed: Buffer.from(JSON.stringify(v)).toString("hex"), $k: "k" }),
}));
vi.doMock("../../packages/ai/brain", () => ({ smallAI: () => { throw new Error("an AI must never be asked about a locked app"); } }));
const crdt = await import("../../packages/sync/crdt");
const { compare, draft, propose, value } = await import("../../packages/sync/conflicts");
const seal = (v: unknown) => ({ $sealed: Buffer.from(JSON.stringify(v)).toString("hex"), $k: "k" }); // (opaque, like the real thing)
const BASE = { data: { n: seal({ title: "T" }) } };

function clash() {
  const A = crdt.seed(BASE), B = crdt.seed(BASE);
  crdt.edit(A, BASE, { data: { n: seal({ title: "from A" }) } }, () => 1_700_000_000_000);
  crdt.edit(B, BASE, { data: { n: seal({ title: "from B", note: "only B" }) } }, () => 1_700_000_001_000);
  crdt.take(A, crdt.wire(B));
  return A;
}

describe("locked apps", () => {
  it("two devices lock-edit the same app at once: both sealed versions are kept, whole, on every device", () => {
    const A = clash(), [c] = crdt.open(A);
    expect(c.other).toEqual(seal({ title: "from A" }));
    expect(c.keep).toEqual(seal({ title: "from B", note: "only B" }));
    const C = crdt.load();
    crdt.take(C, crdt.wire(A));
    expect(crdt.open(C).map((x) => x.id)).toEqual([c.id]);
    expect(JSON.stringify(crdt.open(C))).not.toContain("from A"); // nothing in the clear anywhere in what syncs
  });
  it("shut: nothing is shown, nothing can be combined, no AI is asked", async () => {
    const [c] = crdt.open(clash());
    shut = true;
    expect(compare(c)).toEqual({ locked: true, fields: [] });
    expect(draft(c)).toBe("");
    await expect(propose(c)).rejects.toThrow(/never sent/);
  });
  it("unlocked: the versions are compared field by field, and a combined value is sealed again", () => {
    const [c] = crdt.open(clash());
    shut = false;
    expect(compare(c).fields.map((f) => f.label)).toEqual(["title", "note"]);
    const merged = value(c, draft(c));
    expect(merged).toEqual(seal(JSON.parse(draft(c))));
    const A = clash();
    crdt.resolve(A, crdt.open(A)[0].id!, "merge", merged);
    expect(crdt.open(A)).toEqual([]);
    expect(JSON.stringify((crdt.snapshot(A) as { data: unknown }).data)).toContain("$sealed");
  });
  it("a key from another device (sealed under another key) reads as locked, never as empty, and choosing is still possible by id without reading", () => {
    const [c] = crdt.open(clash());
    shut = false;
    wrongKey = true;
    expect(compare(c)).toEqual({ locked: true, fields: [] });
    const A = clash();
    crdt.resolve(A, crdt.open(A)[0].id!, "other");
    expect(crdt.snapshot(A)).toMatchObject({ data: { n: seal({ title: "from A" }) } });
    wrongKey = false;
  });
  it("identical re-seals (same data, new nonce) are said to be the same", () => {
    const x = { app: "n", path: "n", at: 1, keepAt: 2 };
    shut = false;
    expect(compare({ ...x, other: { ...seal({ a: 1 }), $sealed: seal({ a: 1 }).$sealed }, keep: seal({ a: 1 }) })).toEqual({ same: true, fields: [] });
  });
});
