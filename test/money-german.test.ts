// Money in German: no English left, "Left" is not "Verlassen" (to leave), and dates read day before month.
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { basicFunctions, evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { utopiaFunctions } from "@utopia/runtime/functions";
import { compile } from "../scripts/lib/catalog";
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { localize, untranslated } = await import("../src/shell/strings/localize");
const { loadWords } = await import("../src/shell/strings/tables");
await loadWords("de");

const pkg = () => compile(JSON.parse(readFileSync("apps/money.utopia.json", "utf8"))) as never;
// currency codes, field keys, app names and "Limit" are the same in German; a line of holes and marks alone has no words
const words = (s: string) => /\p{L}{2}/u.test(s.replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "")) && !/^([A-Z]{3}|cat|Limit|\*\*(Budget Buckets|Bill Calendar|Net Worth|Savings Jars|Spend Log)\*\*)$/.test(s);
type C = { id: string; text?: unknown; label?: unknown };
const all = (p: unknown) => (p as { messages: { createSurface?: { components: C[] } }[] }).messages.flatMap((m) => m.createSurface?.components ?? []);

it("every line of Money has German words", () => expect(untranslated(pkg(), "de").filter(words)).toEqual([]));
it("the amount still to spend is not labelled with the word for leaving", () => expect(JSON.stringify(localize(pkg(), "de"))).not.toContain("Verlassen"));
it("a date reads day before month", () => {
  const dated = all(localize(pkg(), "de")).filter((c) => /formatDate/.test(JSON.stringify(c.text ?? "")) && /d\b.*MMM|MMM.*\bd\b/.test(JSON.stringify(c.text)));
  expect(dated.length).toBeGreaterThan(1);
  for (const c of dated) {
    const said = String(evaluate(c.text as never, { data: { date: "2026-12-25" }, scope: ROOT_SCOPE, functions: { ...basicFunctions, ...utopiaFunctions, today: { returnType: "string", run: () => "2026-12-25" } }, locale: "de-DE" } as never));
    expect(said, c.id).toMatch(/25\. Dez/);
  }
});
