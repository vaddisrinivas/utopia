// The skipped-test policy in docs/contributor/testing.md: a deliberately skipped test names its owner and an expiry date.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SKIP = /\.(skip|todo|fails)\(/;
const TAG = /^\s*\/\/ quarantine: \S+ until (\d{4}-\d{2}-\d{2}): \S.*$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "__snapshots__" || f === "golden" ? [] : files(p);
    return /(\.test\.tsx?|^share-answers-env\.ts)$/.test(f) ? [p] : []; // (the helper holds its five files' cases)
  });
}

describe("quarantined tests", () => {
  for (const file of files("test")) {
    it(`${file}: every skipped test is tagged with an owner and an expiry`, () => {
      const lines = readFileSync(file, "utf8").split("\n");
      const today = new Date().toISOString().slice(0, 10);
      lines.forEach((line, i) => {
        if (!SKIP.test(line)) return;
        const tag = TAG.exec(lines[i - 1] ?? "");
        expect(tag, `${file}:${i + 1} is skipped without a "// quarantine: <owner> until YYYY-MM-DD: <why>" line above`).not.toBeNull();
        expect(tag![1] >= today, `${file}:${i + 1} quarantine expired on ${tag![1]}`).toBe(true);
      });
    });
  }
});
