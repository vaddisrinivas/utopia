// Money in every language Utopia ships (German has money-german.test.ts for its own wording): no English left, and the date reads in the order that language writes it.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { basicFunctions, evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { utopiaFunctions } from "@utopia/runtime/functions";
import { compile } from "../scripts/lib/catalog";
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { localize, untranslated } = await import("../src/shell/strings/localize");
const { LANGUAGES, loadWords } = await import("../src/shell/strings/tables");

const pkg = () => compile(JSON.parse(readFileSync("apps/money.utopia.json", "utf8"))) as never;
// currency codes, field keys and app names are the same everywhere; a line of holes and marks alone has no words
const words = (s: string) => /\p{L}{2}/u.test(s.replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "")) && !/^([A-Z]{3}|cat|\*\*(Budget Buckets|Bill Calendar|Net Worth|Savings Jars|Spend Log)\*\*)$/.test(s);
type C = { id: string; text?: unknown };
const all = (p: unknown) => (p as { messages: { createSurface?: { components: C[] } }[] }).messages.flatMap((m) => m.createSurface?.components ?? []);
const say = (value: unknown, locale: string) => String(evaluate(value as never, { data: { date: "2026-12-25" }, scope: ROOT_SCOPE, functions: { ...basicFunctions, ...utopiaFunctions, today: { returnType: "string", run: () => "2026-12-25" } }, locale } as never));

describe.each(Object.keys(LANGUAGES).filter((l) => l !== "en" && l !== "de"))("Money in %s", (l) => {
  it("has words for every line", async () => {
    await loadWords(l);
    expect(untranslated(pkg(), l as never).filter(words)).toEqual([]);
  });
  it("writes a date in the language's own order", async () => {
    await loadWords(l);
    const dated = all(localize(pkg(), l as never)).filter((c) => /formatDate/.test(JSON.stringify(c.text ?? "")) && /format: '(EEEE?\W+)?(MMMM? d\b|d M|M月d日)/.test(JSON.stringify(c.text)));
    expect(dated.length).toBeGreaterThan(1);
    const month = say({ "@call": "formatString", args: { value: "${formatDate(value: '2026-12-25', format: 'MMM')}" } }, l);
    for (const c of dated) {
      const said = say(c.text, l);
      if (l === "zh" || l === "ja") expect(said, c.id).toContain("12月25日");
      else expect(said.indexOf("25"), `${c.id}: ${said}`).toBeLessThan(said.indexOf(month.slice(0, 3)));
    }
  });
});
