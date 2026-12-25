// First minutes: "api key" finds the AI setting; a newcomer's sidebar holds everyday apps, not the parts catalogue.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import map from "../src/shell/settings/map.json";
import starters from "../packages/runtime/starters.json";

describe("first run", () => {
  it("the AI setting is findable as an api token or key", () => {
    expect(JSON.stringify(map)).toMatch(/"id":"ai"[^}]*api token[^}]*key/);
  });
  it("Showcase is not a starter", () => expect(starters.ids).not.toContain("showcase"));
});

describe("the sidebar", () => {
  it("names apps through the same name helper Home uses", () => {
    expect(readFileSync("src/shell/sys/navbar.ts", "utf8")).toContain("name: nm(a)");
  });
});
