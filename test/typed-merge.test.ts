// Typing in one place while another device changes another: each block ends as the one who changed it left it, in its place, and no words are lost.
import { expect, it } from "vitest";
import { typedFrom, withTyped } from "@utopia/util/typed";

const b = (id: string, s = id) => ({ id, s }), texts = (l: { s: string }[] | null) => l?.map((x) => x.s), was = ["a", "b", "c", "d"].map((x) => b(x));
const merge = (now: ReturnType<typeof b>[], theirs: ReturnType<typeof b>[]) => withTyped(theirs, typedFrom(was, now));

it("typed in A and C, B changed elsewhere: three changes, no doubles", () =>
  expect(merge([b("a", "a typed"), b("b"), b("c", "c typed"), b("d")], [b("a"), b("b", "b theirs"), b("c"), b("d")])).toEqual([b("a", "a typed"), b("b", "b theirs"), b("c", "c typed"), b("d")]));
it("a new line stays after its neighbour, also when both sides added one", () => {
  expect(texts(merge([b("a", "a typed"), b("n", "new"), b("b"), b("c", "c typed"), b("d")], [b("a"), b("b", "b theirs"), b("m", "their new"), b("c"), b("d")]))).toEqual(["a typed", "new", "b theirs", "their new", "c typed", "d"]);
  expect(texts(merge([b("a"), b("b", "b typed"), b("n", "new"), b("c"), b("d")], [b("a"), b("b", "b theirs"), b("c"), b("d")]))).toEqual(["a", "b theirs", "b typed", "new", "c", "d"]);
});
it("a line joined to the one above is not back, unless it was changed elsewhere", () => {
  const now = [b("a", "a b"), b("c", "c typed"), b("d")];
  expect(texts(merge(now, [b("a"), b("b"), b("c", "c theirs"), b("d")]))).toEqual(["a b", "c theirs", "c typed", "d"]);
  expect(texts(merge(now, [b("a"), b("b", "b theirs"), b("c"), b("d")]))).toEqual(["a b", "b theirs", "c typed", "d"]);
});
it("a block deleted elsewhere while typed in keeps what was typed; one not typed in stays deleted", () =>
  expect(texts(merge([b("a", "a typed"), b("b"), b("c", "c typed"), b("d")], [b("a"), b("d")]))).toEqual(["a typed", "c typed", "d"]));
