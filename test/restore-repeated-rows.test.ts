import { expect, it } from "vitest";
import { library } from "@utopia/device/device";
import { changesTo } from "@utopia/device/restore";

it("the restore preview shows a row another row's id hides", () => {
  const two = [{ id: "a", n: "one" }, { id: "a", n: "two" }];
  const pkg = { name: "L", utopia: { id: "dups" } };
  const get = library.get, data = library.data;
  Object.assign(library, { get: () => pkg, data: () => ({ l: [two[1]], same: [two[0]] }) });
  try {
    expect(changesTo({ apps: { dups: pkg }, data: { dups: { l: two, same: [two[0], two[0]] } } } as never)).toEqual([{ id: "dups", name: "L", added: ["a", "a"], removed: [], changed: [] }]);
  } finally { Object.assign(library, { get, data }); }
});
