// Orders in the device list (ADR 0172): how they lie there and travel. What an order says, and whether it counts, is not decided here.
import { describe, expect, it } from "vitest";
import { addOrders, answer, approve, confirm, enable, matchFor, ordered, ordersAt, ordersOf, requests, revoke, round, type Keep, type Rooms, type Signed, type State } from "@utopia/sync/devicekeys";

const CODE = "keys-orders-code-1";
const relay = () => {
  const boxes = new Map<string, { rev: number; blob?: string }>();
  const io: Rooms = (s) => {
    const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
    return { get: async () => ({ ...b }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
  };
  return { io, boxes };
};
const device = (): Keep & { st: State | null } => ({ st: null, get() { return this.st; }, set(s) { this.st = s && structuredClone(s); } });
const join = async (a: Keep, b: Keep, io: Rooms, name: string) => {
  await round(b, CODE, io, name);
  const ask = (await requests(a.get()!, io)).find((r) => r.name === name)!;
  await approve(a, io, ask.id);
  await round(b, CODE, io, name);
  confirm(b, matchFor(a.get()!, ask.id));
  await round(b, CODE, io, name);
  return ask.id;
};
const order = (id: string, more: object = {}): Signed => ({ v: 1, id, what: "lock", signature: `s-${id}`, ...more });
const ids = (o: Signed[]) => o.map((x) => x.id).sort();
const three = async () => {
  const r = relay(), a = device(), b = device(), c = device();
  await enable(a, CODE, r.io, "A");
  const B = await join(a, b, r.io, "B"), C = await join(a, c, r.io, "C");
  return { ...r, a, b, c, B, C };
};

describe("orders in the device list", () => {
  it("reach every device, each once, and the list still proves itself", async () => {
    const { io, a, b } = await three();
    expect(await ordersAt(a.st, io)).toEqual([]);
    expect(ids(await addOrders(a, io, () => [order("1")]))).toEqual(["1"]);
    expect(ids(await addOrders(b, io, (now) => [order("2", { knows: ids(now) }), order("1")]))).toEqual(["1", "2"]);
    expect((await ordersAt(a.st, io)).find((o) => o.id === "2")!.knows).toEqual(["1"]);
    expect(await round(a, CODE, io, "A")).toBe("on");
    expect(ids(ordersOf(a.st!.orders))).toEqual(["1", "2"]);
  });

  it("two devices at the same moment: both stay, and what each knew is asked again", async () => {
    const { io, a, b } = await three();
    await round(b, CODE, io, "B");
    const asked: string[][] = [];
    const racing: Rooms = (s) => { const at = io(s); return { ...at, put: async (rev, blob) => { if (asked.length === 1) await addOrders(b, io, () => [order("b")]); return at.put(rev, blob); } }; };
    await addOrders(a, racing, (now) => { asked.push(ids(now) as string[]); return [order("a")]; });
    expect(asked).toEqual([[], ["b"]]);
    expect(ids(await ordersAt(a.st, io))).toEqual(["a", "b"]);
  });

  it("a removed device reads what is for it and answers, and the others still take the list for genuine", async () => {
    const { io, a, b, c, B } = await three();
    await addOrders(a, io, () => [order("erase-b", { to: B })]);
    await revoke(a, io, B);
    expect(await round(b, CODE, io, "B")).toBe("revoked");
    answer(b, a.st!.id, true, b.st!.ask![0]!.outs);
    expect(ids(await ordersAt(b.st, io))).toEqual(["erase-b"]);
    expect(ids(await addOrders(b, io, () => [{ v: 1, order: "erase-b", did: "done", signature: "s-b" }]))).toEqual(["erase-b", undefined]);
    expect(b.st!.key).toBeUndefined();
    await round(c, CODE, io, "C");
    answer(c, a.st!.id, true, c.st!.ask![0]!.outs);
    for (const [k, n] of [[a, "A"], [c, "C"]] as const) {
      expect(await round(k, CODE, io, n)).toBe("on");
      expect((await ordersAt(k.st, io)).map((o) => o.did).sort()).toEqual(["done", undefined]);
    }
  });

  it("a removal keeps the orders it is told to keep", async () => {
    const { io, a, B } = await three();
    await addOrders(a, io, () => [order("1", { to: "x" }), order("2", { to: B })]);
    await revoke(a, io, B, Date.now(), (all) => all.filter((o) => o.to === B));
    expect(ids(await ordersAt(a.st, io))).toEqual(["2"]);
  });
});

describe("what counts as an order (only calculated)", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => order(String(i)));
  it("junk is no order: wrong form, no signature, too long, too many", () => {
    const good = order("1");
    expect(ordersOf([good, null, 5, [], {}, { v: 1, id: "2" }, { v: 2, signature: "x" }, order("3", { why: "x".repeat(4000) }), good])).toEqual([good]);
    for (const x of [undefined, null, "x", {}, 7]) expect(ordersOf(x)).toEqual([]);
    expect(ordersOf(many(500))).toHaveLength(200);
  });
  it("a changed copy under the same signature doesn't take the place of the one this device has", () => {
    expect(ordersOf([order("1")], [order("1", { what: "erase" })])).toEqual([order("1"), order("1", { what: "erase" })]);
  });
  it("a full list or a malformed order is refused; one that may go makes room", () => {
    expect(ordered([], () => [])).toEqual([]);
    expect(() => ordered([], () => [{ v: 1 } as never])).toThrow("can't take");
    expect(() => ordered(many(200), () => [order("one more")])).toThrow("can't take");
    expect(ordered(many(200), () => [order("one more")], (o) => o.id !== "0")).toHaveLength(200);
  });
});
