// @no-shell
// WIRE1: seed agents name tools that exist.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toolsOf } from "@utopia/runner/agents";

const read = (f: string) => readFileSync(new URL(`../apps/${f}.utopia.json`, import.meta.url), "utf8");

describe("seed agents name real tools", () => {
  it("every exact grant in Agents Studio's seed agents is an action of that app", () => {
    const seed = JSON.parse(read("agents-studio")).messages[0].createSurface.dataModel.agents as { grants: string }[];
    for (const a of seed) for (const t of toolsOf({ name: "x", grants: a.grants })) {
      const [app, action] = t.split(".");
      expect(read(app), t).toContain(`"${action}":`);
    }
  });
});
