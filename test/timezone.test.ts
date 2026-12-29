// Date helpers under several time zones and across daylight-saving changes.
// Node re-reads process.env.TZ on assignment, so one file loops over zones with fake clocks; no child processes needed.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";

vi.mock("@utopia/runtime/runtime", () => ({ AppRuntime: class {} }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, AppState: { addEventListener: () => ({ remove() {} }) }, Share: {}, Linking: {}, Alert: {} })) }));
// device.ts imports every Expo module; none is used by the pure helpers under test
vi.mock("expo-audio", () => ({}));
vi.mock("expo-battery", () => ({}));
vi.mock("expo-brightness", () => ({}));
vi.mock("expo-device", () => ({}));
vi.mock("expo-keep-awake", () => ({}));
vi.mock("expo-localization", () => ({ getLocales: () => [] }));
vi.mock("expo-media-library", () => ({}));
vi.mock("expo-network", () => ({}));
vi.mock("expo-print", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-camera", () => ({}));
vi.mock("expo-clipboard", () => ({}));
vi.mock("expo-contacts/legacy", () => ({}));
vi.mock("expo-local-authentication", () => ({}));
vi.mock("expo-speech-recognition", () => ({}));
vi.mock("expo-document-picker", () => ({}));
vi.mock("expo-file-system", () => ({}));
vi.mock("expo-haptics", () => ({}));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-location", () => ({}));
vi.mock("expo-notifications", () => ({}));
vi.mock("expo-sensors", () => ({}));
vi.mock("expo-sharing", () => ({}));
vi.mock("expo-speech", () => ({}));
vi.mock("react-native-markdown-display", () => ({ default: () => null, MarkdownIt: () => ({}) }));

import { comingUp, isToday, when } from "@utopia/device/home";
import { utopiaFunctions as fn } from "@utopia/runtime/functions";
import { library, loopEndsAt, minutesOf } from "@utopia/device/device";

const ZONES = ["America/New_York", "Asia/Kolkata", "Pacific/Auckland", "UTC"];
const at = (tz: string, local: string) => { process.env.TZ = tz; vi.useFakeTimers(); vi.setSystemTime(new Date(local)); }; // `local` has no Z: wall-clock time in tz
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const call = (name: string, a: Record<string, unknown> = {}) => (fn[name].run as (a: Record<string, unknown>) => unknown)(a);
const app = { utopia: { id: "a" } } as unknown as UtopiaPackage;
afterEach(() => { vi.useRealTimers(); process.env.TZ = "UTC"; vi.restoreAllMocks(); });
const due = (d: string) => vi.spyOn(library, "data").mockReturnValue({ tasks: [{ id: "1", text: "Dentist", due: d }] });

describe.each(ZONES)("dates in %s", (tz) => {
  it("today/when/isToday follow the local calendar day, late evening and early morning", () => {
    for (const hm of ["00:30", "12:00", "23:30"]) {
      at(tz, `2026-06-15T${hm}:00`);
      const t = ymd(new Date()), n = new Date(); n.setDate(n.getDate() + 1);
      expect(call("today")).toBe(t);
      expect(isToday(t)).toBe(true);
      expect(when(t)).toBe("Today");
      expect(when(ymd(n))).toBe("Tomorrow");
      expect(isToday(ymd(n))).toBe(false);
      vi.useRealTimers();
    }
  });

  it("when() names other days by their own calendar date", () => {
    at(tz, "2026-06-15T12:00:00");
    expect(when("2026-12-25")).toMatch(/Fri/);
    expect(when("2026-12-25")).toMatch(/25/);
  });

  it("minutesOf and loopEndsAt: `for` is exact minutes, `until` is the next local HH:MM", () => {
    at(tz, "2026-06-15T10:00:00");
    const now = new Date();
    expect(loopEndsAt({ for: "90" }, now)).toBe(now.getTime() + 90 * 6e4);
    expect(loopEndsAt({ until: "11:30" }, now)).toBe(new Date("2026-06-15T11:30:00").getTime());
    expect(loopEndsAt({ until: "09:00" }, now)).toBe(new Date("2026-06-16T09:00:00").getTime());
    expect(loopEndsAt({ until: "10:00" }, now)).toBe(new Date("2026-06-16T10:00:00").getTime());
    expect(loopEndsAt({}, now)).toBe(Infinity);
    expect(minutesOf("1h30m")).toBe(90);
  });
});

describe("across a daylight-saving change", () => {
  // New York springs forward 2026-03-08 (a 23h day) and falls back 2026-11-01 (25h); Auckland springs forward 2026-09-27 and falls back 2027-04-04.
  const cases: [string, string, string][] = [
    ["America/New_York", "2026-03-07T23:30:00", "2026-03-08"],
    ["America/New_York", "2026-03-08T23:30:00", "2026-03-09"],
    ["America/New_York", "2026-10-31T23:30:00", "2026-11-01"],
    ["America/New_York", "2026-11-01T23:30:00", "2026-11-02"],
    ["Pacific/Auckland", "2026-09-26T23:30:00", "2026-09-27"],
    ["Pacific/Auckland", "2027-04-03T23:30:00", "2027-04-04"],
  ];
  it.each(cases)("%s at %s the next day is %s", (tz, local, next) => {
    at(tz, local);
    expect(when(next)).toBe("Tomorrow");
    due(next);
    expect(comingUp([app]).map((r) => r.date)).toEqual([next]);
  });

  it("comingUp window is exactly 7 calendar days even when a change falls inside it", () => {
    at("America/New_York", "2026-03-04T23:30:00"); // +7 days = 03-11, past the 03-08 change
    due("2026-03-11");
    expect(comingUp([app])).toHaveLength(1);
    due("2026-03-12");
    expect(comingUp([app])).toHaveLength(0);
    at("America/New_York", "2026-10-28T23:30:00"); // across the fall-back
    due("2026-11-04");
    expect(comingUp([app])).toHaveLength(1);
    due("2026-11-05");
    expect(comingUp([app])).toHaveLength(0);
  });

  it("daily() gives 14 consecutive local days ending today", () => {
    const runs: [string, string][] = [["America/New_York", "2026-03-09T00:30:00"], ["America/New_York", "2026-11-02T00:30:00"], ["America/New_York", "2026-11-01T23:30:00"], ["Pacific/Auckland", "2026-09-28T00:30:00"], ["Pacific/Auckland", "2027-04-05T00:30:00"]];
    for (const [tz, local] of runs) {
      at(tz, local);
      const rows = call("daily", { list: [], date: "d", days: 14 }) as { label: string }[];
      const want = Array.from({ length: 14 }, (_, i) => { const d = new Date(local); d.setDate(d.getDate() - (13 - i)); return `${d.getMonth() + 1}/${d.getDate()}`; });
      expect(rows.map((r) => r.label), `${tz} ${local}`).toEqual(want);
      vi.useRealTimers();
    }
  });

  it("addDays and daysBetween on calendar dates are whole days across a change", () => {
    for (const tz of ZONES) {
      process.env.TZ = tz;
      expect(call("addDays", { date: "2026-03-07", days: 2 })).toBe("2026-03-09");
      expect(call("addDays", { date: "2026-10-31", days: 2 })).toBe("2026-11-02");
      expect(call("addDays", { date: "2026-09-26", days: 2 })).toBe("2026-09-28");
      expect(call("daysBetween", { from: "2026-03-07", to: "2026-03-09" })).toBe(2);
      expect(call("daysBetween", { from: "2026-11-01", to: "2026-11-02" })).toBe(1);
    }
  });

  it("loopEndsAt `until` across a change is the next wall-clock HH:MM", () => {
    at("America/New_York", "2026-03-07T22:00:00");
    expect(loopEndsAt({ until: "08:00" }, new Date())).toBe(new Date("2026-03-08T08:00:00").getTime()); // 9h of real time, not 10
    at("America/New_York", "2026-10-31T22:00:00");
    expect(loopEndsAt({ until: "08:00" }, new Date())).toBe(new Date("2026-11-01T08:00:00").getTime());
  });
});
it("daysBetween counts calendar days here, also from a moment to a bare day", () => {
  const was = process.env.TZ; process.env.TZ = "America/New_York";
  const days = (from: string, to: string) => call("daysBetween", { from, to });
  try { expect([days("2026-12-29T01:00:00Z", "2026-12-30"), days("2026-12-28", "2026-12-29T03:00:00Z"), days("2026-12-28", "2026-12-28T23:00:00Z")]).toEqual([2, 0, 0]); } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
it("daysBetween gives whole days for a date written without its zeros, in every zone", () => {
  const was = process.env.TZ;
  try { for (const tz of [...ZONES, "Pacific/Auckland"]) { process.env.TZ = tz; expect([call("daysBetween", { from: "2026-1-5", to: "2026-01-05" }), call("daysBetween", { from: "2026-1-5", to: "2026-1-12" })], tz).toEqual([0, 7]); } } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
