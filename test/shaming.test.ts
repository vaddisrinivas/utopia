// @no-shell
// Bundled apps never shame or pressure: no "you're behind", "don't break your streak", "lazy", "failed" about the person. (prompt.ts tells the model the same.)
import { readFileSync } from "node:fs";
import { appFiles } from "../scripts/lib/catalog";
import { expect, it } from "vitest";

const SHAME = /\b(you(?:'re| are) (?:behind|lazy|falling behind|failing)|don'?t (?:break|lose) your streak|you(?:'ve| have) failed|you missed (?:a|your)|shame on|so lazy|no excuses|you let|disappointed)\b/i;
const strings = (v: unknown, out: string[] = []): string[] => (typeof v === "string" ? out.push(v) : v && typeof v === "object" && Object.values(v).forEach((x) => strings(x, out)), out);

it("no bundled app's words shame or pressure the person", () => {
  const found: string[] = [];
  for (const f of appFiles()) for (const s of strings(JSON.parse(readFileSync(f, "utf8")))) if (SHAME.test(s)) found.push(`${f}: ${s}`);
  expect(found).toEqual([]);
});
it("the pattern catches what it should", () => {
  for (const s of ["You're behind!", "Don't break your streak", "You missed a day", "so lazy"]) expect(SHAME.test(s), s).toBe(true);
  expect(SHAME.test("Streak: 4 days")).toBe(false);
});
