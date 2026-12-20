// Indian languages: Telugu, Marathi, Kannada, Tamil and Hindi are complete, show Indian grouping and ₹, optionally native digits,
// transliterate Roman typing, switch without a reload and follow the person to their other devices.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "../src/shell/strings/check";

vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { lang, langVersion, locale, onLang, refreshLang, replyIn, setDigits, setLang, speechTag, t } = await import("../src/shell/strings");
const { basicFunctions } = await import("../src/a2ui/functions");
const { transliterate } = await import("../packages/blocks/translit");
await (await import("../packages/runtime/lazyLib")).preloadLibs(); // transliterate loads its tables after Home (PERF1)

beforeEach(() => (disk.clear(), setLang(null)));
const run = (fn: string, args: Record<string, unknown>) => (basicFunctions[fn].run as (a: unknown, c: unknown) => unknown)(args, { locale: locale() });

describe("Indian languages", () => {
  it("every shell key and common word is there, with placeholders intact", () => {
    const all = audit();
    for (const l of ["hi", "te", "mr", "kn", "ta"]) expect(all[l], l).toEqual({ missing: [], broken: [] });
  });

  it("speaks each in its own script, joiners kept", () => {
    setLang("te");
    expect(t("settings.title")).toBe("సెట్టింగ్‌లు");
    for (const [l, word] of [["mr", "भाषा"], ["kn", "ಭಾಷೆ"], ["ta", "மொழி"], ["hi", "भाषा"]]) { setLang(l); expect(t("language.title")).toBe(word); }
  });

  it("groups in lakhs and crores with ₹, in Latin digits unless native digits are on", () => {
    setLang("te");
    expect(run("formatNumber", { value: 1234567 })).toBe("12,34,567");
    expect(run("formatCurrency", { value: 100000, currency: "INR", decimals: 0 })).toBe("₹1,00,000");
    setDigits(true);
    expect(run("formatNumber", { value: 1234567 })).toBe("౧౨,౩౪,౫౬౭");
    expect(run("formatDate", { value: "2026-12-09", format: "d MMM yyyy" })).toBe("౯ డిసెం ౨౦౨౬");
    expect(run("formatNumber", { value: 1500000, compact: true })).toMatch(/౧|15/);
  });

  it("pattern dates follow the calendar pick, Gregorian unchanged", () => {
    setLang("hi");
    const g = run("formatDate", { value: "2026-12-09", format: "d MMM yyyy" });
    disk.set("utopia:calendar", "indian");
    const shaka = run("formatDate", { value: "2026-12-09", format: "d MMM yyyy" }) as string;
    expect(shaka).not.toBe(g);
    expect(shaka).toMatch(/1948|१९४८/);
    disk.set("utopia:calendar", "gregory");
    expect(run("formatDate", { value: "2026-12-09", format: "d MMM yyyy" })).toBe(g);
  });

  it("has month names for Marathi too, though date-fns has no Marathi", () => {
    setLang("mr");
    expect(run("formatDate", { value: "2026-12-09", format: "MMMM" })).toBe("डिसेंबर");
  });

  it("transliterates Roman typing into the script", () => {
    expect(transliterate("namaste", "hi")).toBe("नमस्ते");
    expect(transliterate("telugu", "te")).toBe("తెలుగు");
    expect(transliterate("amma", "te")).toBe("అమ్మ");
    expect(transliterate("hello", "en")).toBe("hello");
  });

  it("switches without a reload, tells the screens, and speech follows", () => {
    const seen = vi.fn(), off = onLang(seen), v = langVersion();
    setLang("ta");
    expect(seen).toHaveBeenCalledOnce();
    expect(langVersion()).toBe(v + 1);
    expect(speechTag()).toBe("ta-IN");
    expect(replyIn()).toContain("தமிழ்");
    setLang("en");
    expect(speechTag()).toBe("en-US");
    expect(replyIn()).toBe("");
    off();
  });

  it("takes in a language another device chose", () => {
    const seen = vi.fn(), off = onLang(seen);
    disk.set("utopia:lang", "kn");
    refreshLang();
    expect(lang()).toBe("kn");
    expect(seen).toHaveBeenCalledOnce();
    refreshLang();
    expect(seen).toHaveBeenCalledOnce(); // nothing changed: no redraw
    off();
  });
});
