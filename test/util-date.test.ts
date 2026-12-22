import { afterEach, describe, expect, it } from "vitest";
import { atNoon, hhmm, localDay, pad2, utcDay, ymd } from "@utopia/util/date";

const tz = process.env.TZ;
afterEach(() => { process.env.TZ = tz; });
// 2026-06-15 23:30 local: Los Angeles is 06:30 UTC on the 16th, Auckland is 11:30 UTC on the 15th
const at = (zone: string) => { process.env.TZ = zone; return new Date(2026, 5, 15, 23, 30).getTime(); };

describe("util/date day keys", () => {
  it("localDay stays on the local day, utcDay follows UTC (America/Los_Angeles)", () => {
    const t = at("America/Los_Angeles");
    expect(localDay(t)).toBe("2026-06-15");
    expect(utcDay(t)).toBe("2026-06-16");
    expect(ymd(new Date(t))).toBe("2026-06-15");
  });
  it("same pair in Pacific/Auckland", () => {
    const t = at("Pacific/Auckland");
    expect(localDay(t)).toBe("2026-06-15");
    expect(utcDay(t)).toBe("2026-06-15");
    expect(ymd(new Date(t))).toBe("2026-06-15");
  });
  it("utcDay accepts a Date and defaults to now", () => {
    expect(utcDay(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12-31");
    expect(utcDay()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("util/date pad2, hhmm, atNoon", () => {
  it("pads", () => { expect(pad2(5)).toBe("05"); expect(pad2(12)).toBe("12"); expect(pad2("7")).toBe("07"); });
  it("hhmm from minutes", () => { expect(hhmm(0)).toBe("00:00"); expect(hhmm(75)).toBe("01:15"); expect(hhmm(1439)).toBe("23:59"); });
  it("atNoon is local noon of the day", () => {
    process.env.TZ = "Pacific/Auckland";
    const d = atNoon("2026-03-01");
    expect(d.getHours()).toBe(12);
    expect(ymd(d)).toBe("2026-03-01");
  });
});
