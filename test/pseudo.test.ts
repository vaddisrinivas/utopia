// Language QA (L45): the pseudo-locales install as real packs; calendars follow the language through Intl.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { packProblems } from "../src/shell/strings/check";
import { pseudo, pseudoPack } from "./pseudo";

vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const S = await import("../src/shell/strings");

beforeEach(() => (disk.clear(), S.setLang(null)));

describe("pseudo-locale", () => {
  it("accents, pads and brackets, and leaves placeholders alone", () => {
    expect(pseudo("Hi {name}")).toMatch(/^⟦Ĥí \{name\}·+⟧$/);
    expect(pseudo("${t(key: 'a', n: 1)} Save")).toContain("${t(key: 'a', n: 1)}");
  });

  it("is a valid pack in both directions, and every shell string shows brackets", () => {
    for (const rtl of [false, true]) {
      const p = pseudoPack(rtl);
      expect(packProblems(p.strings)).toEqual([]);
      const code = S.installPack(JSON.stringify(p));
      S.setLang(code);
      expect(S.rtl()).toBe(rtl);
      expect(S.t("settings.title")).toMatch(/^⟦.+⟧$/);
      expect(S.t("sources.got", { apps: 3, n: 2 })).toContain("3");
    }
  });
});

describe("calendars and local formats", () => {
  const on = new Date(Date.UTC(2026, 11, 15, 12));
  const show = () => on.toLocaleDateString(S.locale(), { dateStyle: "long", timeZone: "UTC" });
  it("Gregorian until a calendar is chosen, then the language's own", () => {
    S.setLang("ar");
    expect(S.calendars()).toEqual(["gregory", "islamic-umalqura", "islamic-civil"]);
    const before = show();
    S.setCalendar("islamic-umalqura");
    expect(S.locale()).toContain("-u-ca-islamic-umalqura");
    expect(show()).not.toBe(before);
    expect(show()).toMatch(/١٤٤٨|1448/); // 15 Dec 2026 is in the Hijri year 1448
    S.setCalendar("gregory");
    expect(show()).toBe(before);
  });
  it("Hindi, Japanese and Chinese offer Indian, Japanese-era and Chinese calendars; a calendar another language lacks is ignored", () => {
    S.setLang("ja"); S.setCalendar("japanese");
    expect(show()).toContain("令和8");
    S.setLang("zh"); S.setCalendar("chinese");
    expect(show()).toMatch(/丙午|2026丙午/);
    S.setLang("de"); // Chinese is not a German choice
    expect(S.locale()).not.toContain("-ca-");
    S.setLang("te"); S.setCalendar("indian");
    expect(S.locale()).toContain("-ca-indian");
  });
  it("the choice keeps its own key and joins the Indian locale tag", () => {
    S.setLang("hi"); S.setCalendar("indian");
    expect(disk.get("utopia:calendar")).toBe("indian");
    expect(S.locale()).toBe("hi-IN-u-nu-latn-ca-indian");
    expect(S.calendarName("indian").length).toBeGreaterThan(2);
  });
  it("number and money formats follow the language and region", () => {
    expect(new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(1234.5).replace(/\u00a0/g, " ")).toBe("1.234,50 €");
    expect(new Intl.NumberFormat("hi-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(100000)).toBe("₹1,00,000");
    expect(new Intl.NumberFormat("ar-EG").format(12)).toBe("١٢");
  });
});
