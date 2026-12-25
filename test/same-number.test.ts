// Can the store tell "both changed 5 to 6" from "one did and the other only received it"? By the cell's stamp: a received cell keeps its writer's, an edit gets its own.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

const lib = (n: number) => ({ data: { x: { cups: [{ id: "tea", n }] } } }), ROW = '["data","x","cups",["tea"]]', T0 = 1_760_000_000_000;
type Store = ReturnType<typeof crdt.load>;
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterAll(() => void vi.useRealTimers());
const as = (id: string, at: number) => { vi.setSystemTime(T0 + at); crdt.identify(id, id); }, copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const stamp = (s: Store) => ((s.getMergeableContent() as never) as [[{ j: [Record<string, [Record<string, [string, string]>]>] }]])[0][0].j[0][ROW]![0].n![1];
const start = () => { as("a", 0); const a = crdt.load(); crdt.edit(a, {}, lib(5)); const sent = copy(crdt.wire(a)); as("b", 1); const b = crdt.load(); crdt.take(b, sent); return [a, b] as const; };

it("received: the same stamp on both; typed or tapped on both: two stamps, though the number is the same", () => {
  const [a, b] = start();
  as("a", 1000); crdt.edit(a, lib(5), lib(6)); const sent = copy(crdt.wire(a));
  as("b", 2000); crdt.take(b, sent); expect(stamp(b)).toBe(stamp(a));
  const [c, d] = start();
  as("a", 1000); crdt.edit(c, lib(5), lib(6)); as("b", 1500); crdt.edit(d, lib(5), lib(6));
  expect(stamp(d)).not.toBe(stamp(c));
  as("b", 2000); crdt.take(d, copy(crdt.wire(c))); expect(crdt.open(d)).toEqual([]); // today nobody is told
});
