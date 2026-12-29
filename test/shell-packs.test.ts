// Themes, languages and app words as data, and features asked for by name instead of a version wall.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { AppRuntime } from "@utopia/runtime/runtime";
import { appStrings, CAPABILITIES, lacking, lint, utopiaCatalogSpec, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";

let device: { languageCode: string | null }[] = [];
vi.doMock("expo-localization", () => ({ getLocales: () => device }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { installPack, languages, lang, removePack, rtl, setLang, t } = await import("../src/shell/strings");
const { removeThemePack, themePacks } = await import("@utopia/theme/theme");
const { installThemePack, themePackProblems } = await import("@utopia/theme/packs");

beforeEach(() => (disk.clear(), (device = []), setLang(null)));

const app = (components: unknown[], utopia: Record<string, unknown> = {}): UtopiaPackage =>
  ({ name: "A", description: "", utopia: { v: 1, id: "a", actions: { tap: [] }, ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components } }] }) as never;
const text = (t: unknown) => [{ id: "root", component: "Text", text: t }];

describe("capabilities", () => {
  it("names components, functions, ops, natives and keys", () => {
    for (const n of ["component:Chart", "function:sum", "op:toast", "native:nfc", "key:needs", "function:t"]) expect(CAPABILITIES.has(n)).toBe(true);
    expect(lacking(["component:Chart", "component:Gauge", "native:teleport"])).toEqual(["component:Gauge", "native:teleport"]);
  });
  it("a number above the level still refuses; a list names what is missing", () => {
    expect(check(app(text("x"), { needs: 2 }))).toEqual(["This app needs a newer Utopia"]);
    expect(check(app(text("x"), { needs: ["component:Chart", "native:nfc"] }))).toEqual([]);
    expect(check(app(text("x"), { needs: ["component:Chart", "component:Gauge"] }))).toEqual(["This app needs a newer Utopia: it uses component:Gauge"]);
  });
  it("a wanted component the shell lacks degrades: the app opens, an unwanted one is still an error", () => {
    const gauge = [{ id: "root", component: "Gauge" }];
    expect(check(app(gauge)).join()).toMatch(/Gauge/);
    expect(check(app(gauge, { wants: ["component:Gauge"] }))).toEqual([]);
    const rt = new AppRuntime(app(gauge, { wants: ["component:Gauge"] }), undefined, {});
    expect(rt.errors).toEqual([]);
  });
  it("a wanted native the shell lacks is allowed; wants and needs are checked for shape", () => {
    const act = { tap: [{ native: "teleport" }] };
    expect(check(app(text("x"), { actions: act })).join()).toMatch(/unknown native teleport/);
    expect(check(app(text("x"), { actions: act, wants: ["native:teleport"] }))).toEqual([]);
    expect(lint(app(text("x"), { wants: ["Gauge"] })).join()).toMatch(/wants/);
    expect(lint(app(text("x"), { needs: [1] as never })).some((w) => w.startsWith("needs:"))).toBe(true);
  });
});

describe("app strings", () => {
  const words = { en: { hi: "Hello {name}", bye: "Bye" }, de: { hi: "Hallo {name}" } };
  const shown = (l: string) => { const rt = new AppRuntime(app(text("x"), { strings: words }), undefined, { lang: l }); return evaluate({ "@call": "formatString", args: { value: "${t(key: 'hi', name: 'Ann')} / ${t(key: 'bye')} / ${t(key: 'nope')}" } }, { data: rt.data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions }); };
  it("picks the language with English fallback and fills {vars}", () => {
    expect(appStrings({ strings: words } as never, "de")).toEqual({ hi: "Hallo {name}", bye: "Bye" });
    expect(appStrings({ strings: words } as never, "fr")).toEqual({ hi: "Hello {name}", bye: "Bye" });
    expect(shown("de")).toBe("Hallo Ann / Bye / nope");
    expect(shown("en")).toBe("Hello Ann / Bye / nope");
  });
  it("is never saved into the app's data, and the checker catches keys English lacks", () => {
    let saved: Record<string, unknown> = {};
    const rt = new AppRuntime(app(text("x"), { strings: words }), undefined, { save: (d) => (saved = d) });
    void rt.run([{ set: "/x", to: 1 }], {});
    expect("$t" in saved).toBe(false);
    expect(lint(app(text("x"), { strings: { en: { a: "A" }, de: { b: "B" } } })).join()).toMatch(/strings.de.b/);
    expect(lint(app(text("x"), { strings: { en: { a: 1 } } })).join()).toMatch(/strings:/);
  });
});

describe("language packs", () => {
  const pack = { code: "sw", name: "Kiswahili", strings: { "settings.title": "Mipangilio", "sources.got": "{apps} programu kutoka {n}" } };
  it("installs over English, is chosen like a built-in, and removes", () => {
    expect(installPack(JSON.stringify(pack))).toBe("sw");
    expect(languages()).toContain("sw");
    setLang("sw");
    expect(lang()).toBe("sw");
    expect(t("settings.title")).toBe("Mipangilio");
    expect(t("settings.more")).toBe("More"); // not in the pack: English
    removePack("sw");
    expect(languages()).not.toContain("sw");
    expect(lang()).toBe("en");
  });
  it("follows the device when it speaks an installed language, and can be right to left", () => {
    installPack(JSON.stringify({ ...pack, code: "he", name: "עברית", rtl: true }));
    device = [{ languageCode: "he" }];
    setLang(null);
    expect(lang()).toBe("he");
    expect(rtl()).toBe(true);
  });
  it("refuses a broken pack with what is wrong", () => {
    expect(() => installPack("{")).toThrow(/JSON/);
    expect(() => installPack(JSON.stringify({ ...pack, code: "X!" }))).toThrow(/code/);
    expect(installPack(JSON.stringify({ ...pack, strings: { ...pack.strings, "launch.box": "x" } }))).toBe(pack.code); // a pack saved by an older version names a dropped word
    expect(() => installPack(JSON.stringify({ ...pack, strings: { "sources.got": "{apps} {zzz}" } }))).toThrow(/placeholders/);
  });
});

describe("theme packs", () => {
  const pack = { id: "ocean", name: "Ocean", accent: "#0ea5a0", dark: { bg: "#001018", text: "#e6f4f7" }, round: { sm: 4, md: 8, lg: 14 }, density: "compact", font: { family: "Georgia" } };
  it("installs, lists and removes", () => {
    expect(installThemePack(JSON.stringify(pack))).toBe("ocean");
    expect(themePacks().ocean.name).toBe("Ocean");
    disk.set("utopia:themePack", "ocean");
    removeThemePack("ocean");
    expect(themePacks()).toEqual({});
    expect(disk.has("utopia:themePack")).toBe(false);
  });
  it("refuses unreadable, unknown or malformed things", () => {
    expect(themePackProblems(pack)).toEqual([]);
    expect(themePackProblems({ ...pack, dark: { text: "#101010" } }).join()).toMatch(/hard to read/);
    expect(themePackProblems({ ...pack, dark: { glow: "#ffffff" } }).join()).toMatch(/not a palette colour/);
    expect(themePackProblems({ ...pack, accent: "blue", id: "Bad Id" }).length).toBe(2);
    expect(themePackProblems({ ...pack, font: { family: "X", file: "http://x.test/a.ttf" } }).join()).toMatch(/font.file/);
    expect(themePackProblems({ ...pack, font: { family: "X", file: "https://x.test/a.ttf" } })).toEqual([]);
    expect(() => installThemePack("nope")).toThrow(/JSON/);
  });
});
