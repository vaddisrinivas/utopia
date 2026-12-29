// Shell translations: t() picks the Settings choice, else the device's language, else English; placeholders match across tables.
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "../scripts/strings-audit";

let device: { languageCode: string | null; languageTag?: string }[] = [];
vi.doMock("expo-localization", () => ({ getLocales: () => device }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { lang, locale, rtl, setLang, t } = await import("../src/shell/strings");
const { localize, translateApp, translations, untranslated, word, forget } = await import("../src/shell/strings/localize");

beforeEach(() => (disk.clear(), (device = []), setLang(null)));

describe("shell strings", () => {
  it("no table says a key twice: JSON keeps the last one silently, and a union merge can leave both", () => {
    for (const f of readdirSync("src/shell/strings/table")) {
      const text = readFileSync(`src/shell/strings/table/${f}`, "utf8");
      expect(Object.keys(JSON.parse(text)).length, f).toBe(text.match(/^"/gm)!.length); // one line per entry
    }
  });
  it("the steps for a second device name each button as it is labelled, in every language", () => {
    const read = (f: string) => JSON.parse(readFileSync(`src/shell/strings/${f}.json`, "utf8")) as Record<string, string>;
    for (const l of readdirSync("src/shell/strings/table").map((f) => f.slice(0, -5)).filter((x) => x !== "en")) {
      const own = read(`table/${l}`), words = read(`words/${l}`), here = Object.entries(words).find(([k]) => k.startsWith("Tap Pair here."))![1];
      for (const label of [own["settings.title"], own["cat.sync"], words.Storage, words["All your devices"], words.Pair]) expect(own["intro.pairBody"], l).toContain(label);
      for (const label of [words.Pair, own["intro.pair"], own["launch.search"], own["launch.scan"]]) expect(here, l).toContain(label);
    }
  });
  it("is English with no choice and no device language we have", () => {
    device = [{ languageCode: "sw" }];
    expect(lang()).toBe("en");
    expect(t("settings.title")).toBe("Settings");
  });

  it("follows the device's first language we have", () => {
    device = [{ languageCode: "sw" }, { languageCode: "es" }];
    expect(t("settings.title")).toBe("Ajustes");
  });

  it("a Settings choice wins over the device, and clearing it follows the device again", () => {
    device = [{ languageCode: "es" }];
    setLang("en");
    expect(t("settings.title")).toBe("Settings");
    setLang(null);
    expect(t("settings.title")).toBe("Ajustes");
  });

  it("fills placeholders and leaves unknown ones", () => {
    expect(t("sources.got", { apps: 3, n: 2 })).toBe("3 apps from 2 sources");
    expect(t("sources.got", { apps: 3 })).toBe("3 apps from {n} sources");
  });

  it("falls back to English for a key a language lacks", async () => {
    const { LANGUAGES } = await import("../src/shell/strings/tables");
    setLang("fr");
    const fr = LANGUAGES.fr[1] as Record<string, unknown>, keep = fr["settings.title"];
    delete fr["settings.title"];
    expect(t("settings.title")).toBe("Settings");
    fr["settings.title"] = keep;
    expect(t("settings.title")).not.toBe("Settings");
  });

  it("picks the plural form by {n}", () => {
    expect(t("sources.got", { apps: 5, n: 1 })).toBe("5 apps from 1 source");
    expect(t("sources.got", { apps: 5, n: 2 })).toBe("5 apps from 2 sources");
  });

  it("Arabic is right-to-left; the rest left-to-right; Intl gets the device's region", () => {
    setLang("ar");
    expect(rtl()).toBe(true);
    setLang("es");
    expect(rtl()).toBe(false);
    expect(rtl("he")).toBe(true);
    device = [{ languageCode: "es", languageTag: "es-MX" }];
    expect(locale()).toBe("es-MX");
    setLang("de");
    expect(locale()).toBe("de");
  });

  it("no language has a broken string: placeholders match English, plurals have `other`, no stray keys", () => {
    for (const [l, { broken }] of Object.entries(audit())) expect([l, ...broken]).toEqual([l]);
  });

  it("the shipped tables are complete (a new English key may wait for its translations: they fall back)", () => {
    expect(Object.values(audit()).every((a) => a.missing.length < 40)).toBe(true);
  });
});

describe("app words", () => {
  const app = {
    name: "Household jobs",
    description: "Who does what",
    utopia: { v: 1, id: "chores", actions: { save: [{ toast: "Item saved" }, { set: "/ui/x", to: "Save" }] }, widget: [{ label: "Done", value: "/n" }] },
    messages: [{ createSurface: { surfaceId: "home", dataModel: { items: [{ name: "Save" }] }, components: [
      { id: "t", component: "Text", text: "# ✅ Edit item:" },
      { id: "b", component: "Button", label: "Save", "@accessibility": { label: "Cancel" } },
      { id: "p", component: "ChoicePicker", label: "Status", options: [{ label: "Done", value: "Done" }] },
      { id: "f", component: "Text", text: { "@call": "formatString", args: { value: "Vacuum the stairs" } } },
      { id: "i", component: "Icon", name: "Search" },
    ] } }],
  } as never;
  const comps = (p: { messages: { createSurface: { components: Record<string, unknown>[]; dataModel: unknown } }[] }) => p.messages[0].createSurface;

  it("English leaves the app as it is", () => expect(localize(app, "en")).toBe(app));

  it("translates shown words, keeping markdown, emoji and punctuation; never data, values, ids or icon names", () => {
    const out = localize(app, "es") as never as Parameters<typeof comps>[0] & { utopia: { actions: { save: unknown[] }; widget: { label: string }[] } };
    const [text, button, picker, , icon] = comps(out).components;
    expect(text.text).toBe(`# ✅ ${word("Edit item", {}, "es")}:`);
    expect(text.text).not.toContain("Edit item");
    expect(button.label).toBe(word("Save", {}, "es"));
    expect((button["@accessibility"] as { label: string }).label).toBe(word("Cancel", {}, "es"));
    expect((picker.options as { label: string; value: string }[])[0]).toEqual({ label: word("Done", {}, "es"), value: "Done" });
    expect(icon.name).toBe("Search");
    expect(comps(out).dataModel).toEqual({ items: [{ name: "Save" }] });
    expect(out.utopia.actions.save).toEqual([{ toast: word("Item saved", {}, "es") }, { set: "/ui/x", to: "Save" }]);
    expect(out.utopia.widget[0].label).toBe(word("Done", {}, "es"));
  });

  it("Translate this app asks the person's AI once for the rest, keeps it on the device, and can forget it", async () => {
    setLang("fr");
    expect(untranslated(app)).toEqual(["Vacuum the stairs", "Household jobs", "Who does what"]);
    const asked: string[] = [];
    const ai = { name: "fake", reply: async (m: { content: string }[]) => (asked.push(m[0].content), JSON.stringify(Object.fromEntries((JSON.parse(m[0].content) as string[]).map((s) => [s, `«${s}»`])))) };
    expect(await translateApp(ai as never, app)).toBe(3);
    expect(asked).toHaveLength(1);
    expect(translations("chores")).toEqual({ "Vacuum the stairs": "«Vacuum the stairs»", "Household jobs": "«Household jobs»", "Who does what": "«Who does what»" });
    const out = localize(app) as never as Parameters<typeof comps>[0] & { name: string };
    expect(out.name).toBe("«Household jobs»");
    expect((comps(out).components[3].text as { args: { value: string } }).args.value).toBe("«Vacuum the stairs»");
    expect(untranslated(app)).toEqual([]);
    forget("chores");
    expect(localize(app).name).toBe("Household jobs");
  });
});
