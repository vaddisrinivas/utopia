// @no-shell
// ADR 0119: a patch keeps a list with repeated or missing ids whole, and loses no row of one.
import { describe, expect, it } from "vitest";
import * as log from "@utopia/util/oplog";

describe("oplog", () => {
  it("keeps a list with duplicate or missing ids whole", () => {
    for (const list of [[{ id: 1, t: "a" }, { id: "1", t: "b" }], [{ id: 1 }, { t: "b" }]]) {
      expect(log.diff({ l: list }, { l: list.slice(1) })).toEqual([[["l"], list.slice(1)]]);
    }
  });

  it("a patch from an older build into a list with repeated ids loses no row", () => {
    expect(log.patched({ l: [{ id: 1, t: "a" }, { id: 1, t: "b" }] }, [[["l", "1", "t"], "c"]])).toEqual({ l: [{ id: 1, t: "c" }, { id: 1, t: "b" }] });
  });
});
