// Two devices each delete another row of a list of two: the list is empty on both, never missing (an app would open it with its default rows again).
import { expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

it("a list emptied by two devices together stays an empty list when it is sent on", () => {
  const [x1, x2] = [{ id: "x1", t: 1 }, { id: "x2", t: 2 }], app = (l: unknown[]) => ({ data: { a: { m: 1, l } } });
  const { crdt: first } = crdt.wire(crdt.seed(app([x1, x2]))) as { crdt: unknown }, A = crdt.load(first), B = crdt.load(first), t0 = Date.now() + 1;
  crdt.edit(B, app([x1, x2]), app([x2]));
  while (Date.now() <= t0) ; // A is the later one: the order left is its own, not yet sent
  const { unsent } = crdt.edit(A, app([x1, x2]), app([x1]));
  crdt.take(A, crdt.wire(B));
  expect(crdt.snapshot(A)).toEqual(app([]));
  const next = crdt.load(A.getMergeableContent(), Date.now, unsent); // the next round, nothing changed since
  crdt.edit(next, app([]), app([]));
  expect(crdt.snapshot(next)).toEqual(app([]));
  crdt.take(B, crdt.wire(next));
  expect(crdt.snapshot(B)).toEqual(app([]));
});
