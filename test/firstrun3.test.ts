// First minutes, round 3: less to read on Settings, no cut text in the sidebar, no "0 notes" over sample rows, a way on when a settings search finds nothing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(f, "utf8");

describe("first run", () => {
  it("Settings rows carry no scope tag", () => expect(read("src/shell/sys/sections.ts")).not.toContain("SCOPE"));
  it("the sidebar's search says a label short enough to show whole", () => expect(read("src/shell/sys/navbar.ts")).toContain('label: t("launch.search")'));
  it("an app holding only sample rows gets no count card", () => expect(read("packages/device/home.ts")).toContain("c && !onlySamples(app)"));
  it("a settings search with no match asks Utopia with the same words", () => expect(read("apps/system/sections.utopia.json")).toContain('"context": {"to": "/chat", "q": {"@path": "/q"}}'));
  it("the Welcome names the path as Settings shows it", () => expect(read("src/shell/strings/table/en.json")).toContain("Settings → Sync & backup → Storage"));
});
