// DOC1: the import doctor names what it saw, the rule that refused it and the fixes that apply, one scenario per cause.
import { describe, expect, it } from "vitest";
import { LIMITS } from "@utopia/runtime/package";
import { UserError } from "@utopia/util/say";
import { diagnose } from "@utopia/device/doctor";

const big = (n: number) => "x".repeat(n);
const cases: [string, Parameters<typeof diagnose>[0], { saw: RegExp; rule: RegExp; fixes: string[] }][] = [
  ["a web page behind a Drive link", { text: "<!doctype html><html>", source: "https://drive.google.com/file/d/abc123/view" }, { saw: /^web page, 0 KB from drive\.google\.com$/, rule: /^A web page, not an app file/, fixes: ["retry-direct", "copy"] }],
  ["a web page at a plain address", { text: "<html></html>", source: "https://example.com/app" }, { saw: /^web page/, rule: /^A web page/, fixes: ["copy"] }],
  ["a blocked fetch", { source: "https://github.com/a/b/blob/main/x.utopia.json", error: new UserError("That address can't be read from here (the site blocks it). Download the file") }, { saw: /^empty/, rule: /blocks it/, fixes: ["retry-direct", "copy"] }],
  ["a file over the limit", { text: "[" + big(LIMITS.fileKB * 1024) + "]" }, { saw: /^JSON, 4096 KB/, rule: /^Over the size limit: 4096 KB, the limit is 4096 KB$/, fixes: ["trim", "copy"] }],
  ["a zip", { text: "PK\u0003\u0004rest" }, { saw: /^zip archive/, rule: /^Wrong format: a zip archive/, fixes: ["copy"] }],
  ["damaged JSON", { text: '{"name": "A",\n "x": }' }, { saw: /^JSON/, rule: /^Damaged JSON at position \d+ \(line 2\)$/, fixes: ["copy"] }],
  ["a bare list", { text: '[{"a":1}]' }, { saw: /^JSON/, rule: /^A bare list, not an app/, fixes: ["sample", "copy"] }],
  ["YAML that the road refused", { text: "name: A\nscreens: 3", error: new Error("Unreadable data") }, { saw: /^YAML/, rule: /^Unreadable data$/, fixes: ["copy"] }],
  ["nothing named", { text: "just words" }, { saw: /^text/, rule: /^No rule named/, fixes: ["copy"] }],
];

describe("diagnose", () => {
  for (const [name, seen, want] of cases) {
    it(`${name}: saw, rule, fixes`, () => {
      const d = diagnose(seen);
      expect(d.saw.message).toMatch(want.saw);
      expect(d.rule.message).toMatch(want.rule);
      expect(d.fixes).toEqual(want.fixes);
    });
  }
  it("a Drive link names its direct address", () => expect(diagnose({ text: "<html>", source: "https://drive.google.com/file/d/abc123/view" }).link).toBe("https://drive.google.com/uc?export=download&id=abc123"));
  it("is pure: the same input gives the same answer", () => expect(diagnose(cases[5][1]).rule.message).toBe(diagnose(cases[5][1]).rule.message));
});
