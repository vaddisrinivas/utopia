// @no-shell
import { describe, expect, it } from "vitest";
import { cap, escHtml, fold, foldStrict, slug } from "@utopia/util/text";
import { utopiaFunctions } from "@utopia/runtime/functions";

const call = (n: string, a: Record<string, unknown>) => utopiaFunctions[n].run(a as never, undefined as never);

describe("util/text", () => {
  it("fold strips Latin accents, lowercases, keeps Indic vowel signs", () => {
    expect(fold("Café Ünï")).toBe("cafe uni");
    expect(fold("किताब")).toBe("किताब");
    expect(fold("நன்றி")).toBe("நன்றி");
  });
  it("foldStrict strips every combining mark (Indic vowel signs too)", () => {
    expect(foldStrict("Café")).toBe("cafe");
    expect(foldStrict("किताब")).not.toBe("किताब");
    expect(foldStrict("ﬁ")).toBe("fi");
  });
  it("slug: kebab, fallback, max", () => {
    expect(slug("  My App! v2 ")).toBe("my-app-v2");
    expect(slug("!!!")).toBe("");
    expect(slug("!!!", { fallback: "x" })).toBe("x");
    expect(slug("abcdefghij", { max: 4 })).toBe("abcd");
    expect(slug("---", { max: 4, fallback: "game" })).toBe("game");
  });
  it("registered by name: slug, capitalize", () => {
    expect(call("slug", { text: "Hello World" })).toBe("hello-world");
    expect(call("capitalize", { text: "ab" })).toBe("Ab");
  });
  it("cap: first letter only", () => {
    expect(cap("hello wORLD")).toBe("Hello wORLD");
    expect(cap("")).toBe("");
  });
  it("escHtml: full set, null-safe", () => {
    expect(escHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
    expect(escHtml(null)).toBe("");
    expect(escHtml(5)).toBe("5");
  });
});
