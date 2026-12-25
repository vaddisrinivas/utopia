// "This week", "This month" and "Last 7 days" count from their first day to their last, on the device's own clock: an entry dated ahead is not in them.
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { forge } from "@utopia/ai/forge";
import { useCatalog, type Variant } from "../scripts/lib/familygen.mjs";
import { make, open, shipped } from "./support/families";

const J = (f: string) => JSON.parse(readFileSync(f, "utf8"));
useCatalog({ part: (id) => J(`catalog/parts/${id}.json`), template: (f) => J(`catalog/families/${f}.template.json`) });
const zone = process.env.TZ;
/** The device: its wall clock, its zone, the first day of its week (0 Sunday). */
const device = (now: string, tz = "UTC", first = "0") => {
  process.env.TZ = tz; // Node reads it again on assignment
  vi.useFakeTimers({ now: new Date(now), toFake: ["Date"] });
  vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "utopia:weekStart" ? first : null) });
};
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

const log = (family: string, more: Partial<Variant> = {}): Variant => ({
  family, id: "t-app", name: "Test", icon: "home", color: "#446688", desc: "For a test.", item: "entry", items: "entries", seed: [],
  fields: [{ key: "what", label: "What", type: "text" }, { key: "amount", label: "Amount", type: "number" }, { key: "date", label: "Date", type: "date" }], ...more,
} as Variant);
const rows = (dates: string[]) => dates.map((date, i) => ({ id: `r${i}`, what: `r${i}`, amount: 2 ** i, date }));
const week = (dates: string[]) => open(make(log("home")), { entries: rows(dates) }).at("/view/s/week");

describe("this week", () => {
  it("holds its first day, today, later this week and its last day; not the day before, the day after, or months ahead", () => {
    device("2026-12-23T10:00"); // a Wednesday
    expect(week(["2026-12-20", "2026-12-23", "2026-12-25", "2026-12-26"])).toBe(4);
    expect(week(["2026-12-19", "2026-12-27", "2027-03-23", ""])).toBe(0);
  });
  it("its last minute belongs to it, and the next minute is a new week", () => {
    const at = ["2026-12-19T23:59", "2026-12-20T00:00", "2026-12-26T23:59", "2026-12-27T00:00"];
    device("2026-12-26T23:59:59"); expect(week(at)).toBe(2);
    device("2026-12-27T00:00:00"); expect(week(at)).toBe(1);
  });
  it("starts on the day the person chose", () => {
    const both = ["2026-12-20", "2026-12-21", "2026-12-26", "2026-12-27"];
    device("2026-12-23T10:00", "UTC", "0"); expect(week(both)).toBe(3); // Sunday the 20th to Saturday the 26th
    device("2026-12-23T10:00", "UTC", "1"); expect(week(both)).toBe(3); // Monday the 21st to Sunday the 27th
    device("2026-12-20T10:00", "UTC", "1"); expect(week(both)).toBe(1);
  });
  it("New Year's Eve and January share one", () => {
    device("2026-12-31T23:59", "UTC", "1");
    expect(week(["2026-12-27", "2026-12-28", "2026-12-31", "2027-01-01", "2027-01-03", "2027-01-04"])).toBe(4);
  });
  it.each([["spring, 23 hours", "2026-03-29T12:00", ["2026-03-28", "2026-03-29", "2026-04-04", "2026-04-05"]], ["autumn, 25 hours", "2026-10-25T12:00", ["2026-10-24", "2026-10-25", "2026-10-31", "2026-11-01"]]])("keeps seven days when the clocks change: %s", (_, now, dates) => {
    device(now, "Europe/Berlin"); expect(week(dates)).toBe(2);
    device(`${dates[2]}T23:59`, "Europe/Berlin"); expect(week(dates)).toBe(2);
  });
  it("is the device's own week, 13 hours ahead and 11 behind", () => {
    const dates = ["2026-12-26", "2026-12-27", "2027-01-02", "2027-01-03"];
    device("2026-12-26T10:59:00Z", "Pacific/Tongatapu"); expect(week(dates)).toBe(1); // 23:59 on Saturday the 26th there
    device("2026-12-26T11:00:00Z", "Pacific/Tongatapu"); expect(week(dates)).toBe(2); // Sunday the 27th
    device("2026-12-27T10:59:00Z", "Pacific/Pago_Pago"); expect(week(dates)).toBe(1); // still Saturday the 26th
    device("2026-12-27T11:00:00Z", "Pacific/Pago_Pago"); expect(week(dates)).toBe(2);
  });
  it("a new app described in words counts the same way", () => {
    device("2026-12-23T10:00");
    const app = forge(log("home") as never) as never;
    expect(open(app, { entries: rows(["2026-12-19", "2026-12-20", "2026-12-26", "2027-03-23"]) }).at("/view/s/week")).toBe(6);
  });
  it("an app that keeps the instant goes by the device's day", () => {
    const spots = [{ id: "a", at: "2026-12-20T10:30:00.000Z" }, { id: "b", at: "2026-12-20T11:30:00.000Z" }, { id: "c", at: "2027-03-20T11:30:00.000Z" }];
    device("2026-12-23T10:00Z", "Pacific/Pago_Pago"); expect(open(shipped("spot-saver"), { spots }).at("/stats/this_week")).toBe(1); // the first is still Saturday there
  });
});

describe("money already spent", () => {
  const money = (dates: string[], more: Partial<Variant> = {}) => open(make(log("money", { with: ["money"], ...more })), { entries: rows(dates) });
  const now = ["2026-11-30", "2026-12-01", "2026-12-23", "2026-12-25", "2027-03-23"]; // 1, 2, 4, 8, 16
  it("this month is up to today; what is dated later is shown apart", () => {
    device("2026-12-23T10:00");
    const a = money(now);
    expect([a.at("/view/s/month"), a.at("/view/s/ahead"), a.at("/view/s/week")]).toEqual(["6", "24", 1]);
    expect(a.at<{ value: number }[]>("/view/months").at(-1)!.value).toBe(6);
  });
  it("at the last minute of the year nothing of January is in December", () => {
    device("2026-12-31T23:59");
    const a = money(["2026-12-01", "2026-12-31", "2027-01-01"]);
    expect([a.at("/view/s/month"), a.at("/view/s/ahead")]).toEqual(["3", "4"]);
    device("2027-01-01T00:00");
    const b = money(["2026-12-01", "2026-12-31", "2027-01-01"]);
    expect([b.at("/view/s/month"), b.at("/view/s/ahead")]).toEqual(["4", "0"]);
  });
  it("money due keeps the whole month: a bill at its end belongs to it", () => {
    device("2026-12-23T10:00");
    const a = money(now, { fields: [{ key: "what", label: "What", type: "text" }, { key: "amount", label: "Amount", type: "number" }, { key: "date", label: "Due", type: "date" }] });
    expect([a.at("/view/s/month"), a.at("/view/s/ahead")]).toEqual(["14", undefined]);
  });
});

it("the last reading is the newest one so far, not one dated ahead", () => {
  device("2026-12-23T10:00");
  const a = open(shipped("weight-trend")), list = Object.keys(shipped("weight-trend").utopia.lists ?? {})[0], row = a.rows(list)[0], day = Object.keys(row).find((k) => /^\d{4}-\d\d-\d\d$/.test(String(row[k])))!;
  a.set(`/${list}`, [{ ...row, id: "now", [day]: "2026-12-23" }, { ...row, id: "ahead", [day]: "2027-03-23" }]);
  expect(a.at<{ id: string }[]>("/view/latest").map((r) => r.id)).toEqual(["now"]);
});

it("no app has a figure for the past days that is open towards the future", () => {
  const open: string[] = [];
  const look = (id: string, o: unknown, at = "", bounded = false): void => {
    if (!o || typeof o !== "object") return;
    const a = (o as { args?: { above?: unknown; below?: unknown; list?: unknown } }).args;
    if (/"today","args":\{\}\},"days":-(?!1\})\d/.test(JSON.stringify(a?.above ?? "")) && !bounded && !a!.below && !JSON.stringify(a!.list ?? "").includes('"below"')) open.push(`${id} ${at}`);
    for (const [k, v] of Object.entries(o)) look(id, v, `${at}~${k}`, k === "args" || k === "list" ? bounded || !!a?.below || !!(o as { below?: unknown }).below : false);
  };
  for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) look(f, J(`apps/${f}`));
  expect(open.filter((x) => !/week_done|tickeach/.test(x))).toEqual([]); // days the app itself writes when something is done
});
