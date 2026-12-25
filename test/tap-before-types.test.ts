// @no-shell
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

// An app's screen is up before its date library is: a tap then waits for the library instead of failing. Own file: no other test has loaded it.
it("a timer pressed before the date library is in is not lost", async () => {
  const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/timetrack-weekly-hours.utopia.json", "utf8"))), { ui: { t0: new Date(Date.now() - 60000).toISOString() } } as never, { native: async () => undefined, toast: () => undefined });
  const before = (rt.data as any).days.length;
  const result = await rt.onAction({ action: { name: "timer_toggle", context: {} } } as never);
  expect(result.errors).toEqual([]);
  expect((rt.data as any).days.length).toBe(before + 1);
});

it("a library that cannot load does not fail a tap that needs none", async () => {
  vi.resetModules();
  vi.doMock("temporal-polyfill", () => { throw new Error("offline"); });
  const { AppRuntime: Fresh } = await import("@utopia/runtime/runtime");
  const rt = new Fresh(parsePackage(JSON.parse(readFileSync("apps/timetrack-weekly-hours.utopia.json", "utf8"))), undefined, {});
  expect((await rt.run([{ toast: "hi" } as never], {})).errors).toEqual([]);
  vi.doUnmock("temporal-polyfill");
});
