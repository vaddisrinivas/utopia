// The flaky-test quarantine (test/quarantine.json, test/setup/quarantine.ts) stays small, explained and temporary.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { quarantineFor } from "./setup/quarantineRule";

const { files } = JSON.parse(readFileSync("test/quarantine.json", "utf8")) as { files: { file: string; reason: string; since: string; until: string; retry: number }[] };

describe("quarantine", () => {
  it("holds at most five files", () => expect(files.length).toBeLessThanOrEqual(5));
  it.each(files.map((f) => [f.file, f] as const))("%s is real, explained, and not past its expiry", (_, f) => {
    expect(existsSync(f.file), "the file exists").toBe(true);
    expect(f.reason.length, "a reason").toBeGreaterThan(20);
    expect(f.retry).toBeGreaterThanOrEqual(1);
    expect(f.retry).toBeLessThanOrEqual(3);
    expect(Date.parse(f.since)).toBeLessThan(Date.parse(f.until));
    expect(Date.parse(f.until) - Date.parse(f.since), "at most 90 days").toBeLessThanOrEqual(90 * 864e5);
    expect(Date.now(), `the quarantine of ${f.file} expired on ${f.until}: fix the flake, or renew it with a new reason`).toBeLessThan(Date.parse(f.until));
  });
  it("a listed file is retried and an unlisted one is not; an expired entry is not honoured", () => {
    const day = 864e5, now = Date.parse("2026-12-19"), at = (d: number) => new Date(now + d * day).toISOString().slice(0, 10);
    const e = { file: "test/x.test.ts", retry: 1, until: at(1) };
    expect(quarantineFor([e], "/repo/test/x.test.ts", now)).toEqual({ entry: e });
    expect(quarantineFor([], "/repo/test/x.test.ts", now)).toBeNull();
    expect(quarantineFor([e], "/repo/test/y.test.ts", now)).toBeNull();
    const old = { ...e, until: at(-1) };
    expect(quarantineFor([old], "/repo/test/x.test.ts", now)).toEqual({ expired: old });
    expect(quarantineFor([{ ...e, until: undefined }], "/repo/test/x.test.ts", now)).toEqual({ entry: { ...e, until: undefined } });
  });
});
