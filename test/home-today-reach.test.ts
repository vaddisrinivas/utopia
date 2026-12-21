import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const load = (n: string) => JSON.parse(readFileSync(`apps/system/${n}.utopia.json`, "utf8"));
const ids = (v: unknown, out: Record<string, Record<string, unknown>> = {}): typeof out => {
  if (Array.isArray(v)) v.forEach((x) => ids(x, out));
  else if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.id === "string" && typeof o.component === "string") out[o.id] = o;
    Object.values(o).forEach((x) => ids(x, out));
  }
  return out;
};

describe("Home today strip and what an app can reach", () => {
  it("Home has a Today section fed by the dated-items feed", () => {
    const c = ids(load("start"));
    expect(c.cardsSec?.title).toBe("Today");
    expect(JSON.stringify(load("start"))).toContain("/$sys/feed/today");
  });
  it("app settings Permissions lists the switches, who can read it and the calls it made", () => {
    const c = ids(load("appsettings"));
    expect(c.permsSec?.children).toEqual(expect.arrayContaining(["switches", "readers", "calls"]));
  });
});
