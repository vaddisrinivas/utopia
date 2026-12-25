// Android's engine (Hermes) has no Intl.RelativeTimeFormat: a time in Settings, an agenda or a table must not take the screen down.
import { afterEach, expect, it, vi } from "vitest";
import { ago as asOf } from "@utopia/core/asof";
import { when } from "@utopia/core/when";
import { fmtWhen } from "@utopia/kit/components/doc/cells";
import { ago } from "../src/shell/strings";

const real = Intl.RelativeTimeFormat, H = 3_600_000, now = new Date(2026, 11, 22, 12).getTime(), iso = (t: number) => new Date(t).toISOString();
const without = () => { (Intl as { RelativeTimeFormat?: unknown }).RelativeTimeFormat = undefined; };
afterEach(() => { (Intl as { RelativeTimeFormat?: unknown }).RelativeTimeFormat = real; });

const all = () => [
  asOf(now - 2 * H, "en", now), asOf(now - 24 * H, "en", now), asOf(now - 1000, "en", now), asOf(now + 3 * 24 * H, "en", now),
  when("2026-12-22", "en", new Date(now)), when("2026-12-23", "en", new Date(now)), when("2026-12-21", "en", new Date(now)),
  fmtWhen(iso(now - 5 * 60_000), now, "en"), fmtWhen(iso(now - 1000), now, "en"), ago(Date.now() - 2 * H), ago(Date.now() - 60_000),
];
it("on a phone they say the same in English as elsewhere", async () => {
  const has = all();
  expect(has.slice(0, 7)).toEqual(["2 hours ago", "yesterday", "now", "in 3 days", "Today", "Tomorrow", "Yesterday"]);
  without();
  expect(all).toThrow(TypeError); // what Settings met on Android
  vi.resetModules();
  await import("../src/shell/reltime.native");
  expect(all()).toEqual(has);
});
it("an engine that has its own keeps it", async () => {
  vi.resetModules();
  await import("../src/shell/reltime.native");
  expect(Intl.RelativeTimeFormat).toBe(real);
});
