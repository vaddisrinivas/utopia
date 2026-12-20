// R100: a centred Row inside a non-primary Button indents the body (align is alignSelf). New ones need an entry in scripts/align-allow.json.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("align guard", () => {
  it("no unmarked align:center Row in a Button body", () => {
    const out = execFileSync("npx", ["tsx", "scripts/align-audit.mts"], { encoding: "utf8" });
    const bugs = out.split("\n").filter((l) => l.startsWith("bug"));
    expect(bugs, "set align to stretch, or allow as file#id in scripts/align-allow.json").toEqual([]);
  }, 60000);
});
