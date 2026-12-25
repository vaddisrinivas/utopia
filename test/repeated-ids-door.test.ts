// @vitest-environment jsdom
// The door (library.save): a list saved with an id twice gives the newcomer its own id, and the row that had it keeps it.
import { describe, expect, it } from "vitest";
import { library } from "@utopia/device/device";

type R = Record<string, unknown>;
const one = { id: "a", n: "one" }, two = { id: "a", n: "two" };

describe("the door: library.save", () => {
  const save = (id: string, l: R[]) => { library.save(id, { l } as never); return (library.data(id) as { l: R[] }).l; };
  it("the row that had the id keeps it, the newcomer gets one, and saving the same again keeps both", () => {
    save("dup-1", [one]);
    const first = save("dup-1", [two, one]);
    expect(first[1]).toEqual(one);
    expect(first[0]).toMatchObject({ n: "two" });
    expect(first[0].id).not.toBe("a");
    expect(save("dup-1", [two, one])).toEqual(first);
  });
  it("leaves unique ids alone, nested lists included", () => {
    const l = [{ id: "a", sub: [{ id: 1 }, { id: "1" }] }];
    expect(save("dup-2", l)).toEqual(l);
    expect((save("dup-2", [{ id: "a", sub: [{ id: 1 }, { id: 1, n: 2 }] }])[0].sub as R[])[0]).toEqual({ id: 1 });
  });
});
