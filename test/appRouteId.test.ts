// @no-shell
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A deep link to a second app while one is open must open a fresh screen (one per id); reusing the open screen looped "Maximum update depth exceeded" on Android and showed the error page.
describe("app routes are keyed by app id", () => {
  const layout = readFileSync("src/app/_layout.tsx", "utf8");
  it("gives app/[id] and app/[id]/[screen] a getId on the id", () => {
    expect(layout).toMatch(/name="app\/\[id\]\/index" getId=\{\(\{ params \}\) => String\(params\?\.id\)\}/);
    expect(layout).toMatch(/name="app\/\[id\]\/\[screen\]" getId=\{.*params\?\.id/);
  });
});

describe("consent page", () => {
  it("sits inside the page padding, like the gate (the description touched the screen edge)", () => {
    expect(readFileSync("src/app/app/[id]/index.tsx", "utf8")).toMatch(/padding: theme\.space\(5\) \}\}><SysApp id="consent"/);
  });
  it("a schedule reads as words: no id-like action name in Notes", async () => {
    const { actionName, scheduleText } = await import("@utopia/runner/schedule");
    expect(scheduleText({ run: "add_recurring_rows", every: "hour", h: 0, m: 0 })).toBe("Runs Add recurring rows every hour");
    expect(actionName("db_daily")).toBe("Db daily"); // the old name: reads as a day and an hour at once
    expect(readFileSync("apps/notes.utopia.json", "utf8")).not.toContain("db_daily");
  });
});
