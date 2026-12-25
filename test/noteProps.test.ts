// @vitest-environment jsdom
// @no-shell
import { describe, expect, it } from "vitest";
import { addProp, removeProp, setProp } from "../packages/blocks/noteProps";

describe("custom note properties", () => {
  it("adds, sets, removes and survives a JSON round trip", () => {
    let ps = addProp(undefined, " Owner ", "text");
    ps = addProp(ps, "Status", "select", "Todo, Doing,, Todo");
    expect(ps).toEqual([{ name: "Owner", type: "text", value: "" }, { name: "Status", type: "select", value: "", options: ["Todo", "Doing"] }]);
    ps = setProp(ps, 1, "Doing");
    expect(JSON.parse(JSON.stringify(ps))[1].value).toBe("Doing");
    expect(removeProp(ps, 0).map((p) => p.name)).toEqual(["Status"]);
  });
  it("ignores a blank or duplicate name", () => {
    const ps = addProp(undefined, "Owner", "text");
    expect(addProp(ps, "  ", "text")).toBe(ps);
    expect(addProp(ps, "owner", "number")).toBe(ps);
  });
});
