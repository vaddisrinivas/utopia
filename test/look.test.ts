import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gridCols, plain, spaced } from "@utopia/core/look";
import { currencyOf } from "@utopia/a2ui/functions";
import { money } from "@utopia/kit/components/money";
import { accentOf, contrast, palettes, readable, theme, tinted } from "@utopia/theme/theme";

// The shared look (packages/core/look.tsx): one rule in the renderer, so no app has to carry it.
describe("look", () => {
  it("sets a leading emoji apart from its words by one fixed gap", () => {
    expect(spaced("☕Coffee")).toBe("☕\x20Coffee");
    expect(spaced("☕ Coffee")).toBe("☕\x20Coffee");
    expect(spaced("👩‍🍳 Cook")).toBe("👩‍🍳\x20Cook");
    expect(spaced("Coffee ☕")).toBe("Coffee ☕"); // only a leading one
    expect(spaced("🍜")).toBe("🍜"); // alone: nothing to set apart
    expect(spaced("Plain")).toBe("Plain");
  });

  it("tells an app's own name from other headings", () => {
    expect(plain("# 💸 Money")).toBe("money");
    expect(plain("## My Day  ")).toBe("my day");
    expect(plain("### Budgets")).not.toBe(plain("Money"));
  });

  it("formats money with Intl, from a number or from text, and leaves other text alone", () => {
    expect(money("3,328.2", "USD", "en-US")).toBe("$3,328.20");
    expect(money("1000", "INR", "en-IN")).toBe("₹1,000.00");
    expect(money("n/a", "USD", "en-US")).toBe("n/a");
    expect(money("", "USD", "en-US")).toBe("");
    expect(money("5", "nope", "en-US")).toBe("5"); // an unknown currency changes nothing
    expect(money("5", "auto", "en-GB")).toBe("£5.00");
    expect(currencyOf("de-DE")).toBe("EUR");
    expect(currencyOf("te-IN-u-nu-latn")).toBe("INR");
  });

  it("lays tiles out 2 to 4 across and never leaves one alone when a narrower grid balances", () => {
    expect(gridCols(3, "compact", 3)).toBe(3);
    expect(gridCols(3, "compact", 9)).toBe(2);
    expect(gridCols(4, "compact")).toBe(2);
    expect(gridCols(6, "expanded")).toBe(3); // two full lines of 3, not 4 + 2
    expect(gridCols(5, "expanded")).toBe(3);
    expect(gridCols(8, "expanded")).toBe(4);
    expect(gridCols(1, "expanded")).toBe(1);
  });

  it("gives every app an accent that reads on the palette's surfaces, with text that reads on it", () => {
    const colours = new Set(readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => (JSON.parse(readFileSync(`apps/${f}`, "utf8")).utopia.color as string | undefined) ?? ""));
    expect(colours.size).toBeGreaterThan(10);
    for (const hex of colours) {
      if (!/^#[0-9a-f]{6}$/i.test(hex)) continue;
      const own = tinted(hex);
      expect(own, hex).not.toBeNull();
      expect(contrast(own!.accent, palettes[theme.mode].raised), `${hex} on raised`).toBeGreaterThanOrEqual(4.4);
      expect(contrast(own!.accentText, own!.accent), `${hex} text`).toBeGreaterThanOrEqual(4.5);
    }
    expect(accentOf("#0ea5e9", "light").accentText).toBe("#ffffff"); // a mid sky blue keeps white text on a darkened fill, not black on a washed-out one
    expect(tinted(undefined)).toBeNull();
    expect(tinted("red")).toBeNull();
  });

  it("nudges an accent for either palette", () => {
    for (const mode of ["dark", "light"] as const) expect(contrast(readable("#059669", palettes[mode].raised, 4.5), palettes[mode].raised)).toBeGreaterThanOrEqual(4.5);
  });
});
