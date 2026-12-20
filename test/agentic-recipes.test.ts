// The recipes the agentic maker reads: every JSON example passes the product checker and raises no hint.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { diagnose } from "../packages/ai/diagnose";
import { check, upgrade } from "../packages/runtime/package";
import { loadTypes } from "../packages/runtime/typefns";

const blocks = [...readFileSync("eval/agentic/recipes.md", "utf8").matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
beforeAll(async () => { await loadTypes(); });
describe("agentic recipes", () => {
  it("has the relations/state app and the game", () => expect(blocks.map((b) => b.utopia.id)).toEqual(["repair-shop", "dodge-drops"]));
  it.each(blocks.map((b) => [b.utopia.id, b]))("%s passes check() and diagnose()", (_id, b) => {
    const pkg = upgrade(b);
    expect(check(pkg, false, true)).toEqual([]);
    expect(diagnose(pkg as never)).toEqual([]);
  });
  it("sharing a list keeps the app valid", () => {
    const b = structuredClone(blocks[0]); b.utopia.shares = ["jobs"];
    expect(check(upgrade(b), false, true)).toEqual([]);
  });
});
