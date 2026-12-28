// @vitest-environment jsdom
// Each start reads the start screen's file (ADR 0076). What is wrong with it is a note in Diagnostics once, not one more failure at every start.
import { expect, it, vi } from "vitest";

it("an unsigned start file is noted once, however often Utopia starts; another fault is noted beside it", async () => {
  localStorage.clear();
  for (let i = 0; i < 3; i++) {
    vi.resetModules();
    const { bootstrap } = await import("../src/shell/bootstrap");
    expect([bootstrap("phone")?.device, bootstrap("tablet")?.device]).toEqual(["phone", "tablet"]);
  }
  const { crashes } = await import("@utopia/device/crash"), { bootstrap } = await import("../src/shell/bootstrap");
  expect(crashes().map((c) => [c.msg, c.count])).toEqual([["bootstrap manifest is unsigned (no release key pinned yet)", 1]]);
  bootstrap("tv", {});
  expect(crashes().map((c) => c.msg)).toContain("bootstrap tv");
});
