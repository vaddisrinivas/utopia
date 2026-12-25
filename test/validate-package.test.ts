// @no-shell
import { describe, expect, it } from "vitest";
import { check, lint, parsePackage, validatePackage } from "@utopia/runtime/package";
import { reviewApp } from "@utopia/runtime/review";
import { readFileSync } from "node:fs";

const app = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"));

describe("validatePackage: one rule set (VAL-C)", () => {
  it("errors equal check(): install, check and review cannot disagree", () => {
    for (const bad of [null, {}, { utopia: 1 }, [], "x"]) expect(validatePackage(bad).errors).toEqual(check(bad));
  });
  it("a good app has no errors and warnings equal lint() of the compiled app", () => {
    const v = validatePackage(app, { lint: true });
    expect(v.errors).toEqual([]);
    expect(v.warnings).toEqual(lint(v.pkg!));
  });
  it("warnings are empty unless asked for", () => {
    expect(validatePackage(app).warnings).toEqual([]);
  });
  it("parsePackage throws exactly what validatePackage reports", () => {
    const bad = { utopia: 1 };
    expect(() => parsePackage(bad)).toThrow(validatePackage(bad).errors.slice(0, 20).join("\n"));
  });
  it("reviewApp reports validatePackage's errors, prefixed", () => {
    expect(reviewApp({}, 10).errors).toEqual(validatePackage({}).errors.map((e) => `check: ${e}`));
  });
});
