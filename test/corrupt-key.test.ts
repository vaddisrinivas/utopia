import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { fresh } from "./dataloss/env";

const { library, quarantined, read } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { bringBack } = await import("@utopia/device/aside");

describe("a corrupt key is quarantined, not lost", () => {
  beforeEach(fresh);
  it("reads the default, keeps the raw text aside, and leaves the original", () => {
    localStorage.setItem("utopia:data:a", "{broken");
    expect(read("utopia:data:a", { ok: 1 })).toEqual({ ok: 1 });
    expect(quarantined()).toEqual({ "utopia:data:a": "{broken" });
    expect(localStorage.getItem("utopia:data:a")).toBe("{broken");
  });
  it("does not overwrite the first copy", () => {
    localStorage.setItem("utopia:data:a", "{one");
    read("utopia:data:a", null);
    localStorage.setItem("utopia:data:a", "{two");
    read("utopia:data:a", null);
    expect(quarantined()["utopia:data:a"]).toBe("{one");
  });
  it("restores only text that parses", () => {
    library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    localStorage.setItem("utopia:bad:utopia:data:habits", "{nope");
    expect(() => bringBack("utopia:data:habits")).toThrow(/can't be put back/);
    expect(quarantined()).toEqual({ "utopia:data:habits": "{nope" });
    localStorage.setItem("utopia:bad:utopia:data:habits", '{"x":1}');
    bringBack("utopia:data:habits");
    expect(read("utopia:data:habits", null)).toEqual({ x: 1 });
    expect(quarantined()).toEqual({});
  });
});
