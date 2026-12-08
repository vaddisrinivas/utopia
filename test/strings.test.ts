// Shell translations: t() picks the Settings choice, else the device's language, else English; placeholders match across tables.
import { beforeEach, describe, expect, it, vi } from "vitest";

let device: { languageCode: string | null }[] = [];
vi.doMock("expo-localization", () => ({ getLocales: () => device }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { LANGUAGES, lang, setLang, t } = await import("../src/shell/strings");
const { en } = await import("../src/shell/strings/en");

beforeEach(() => (disk.clear(), (device = []), setLang(null)));

describe("shell strings", () => {
  it("is English with no choice and no device language we have", () => {
    device = [{ languageCode: "ja" }];
    expect(lang()).toBe("en");
    expect(t("settings.title")).toBe("Settings");
  });

  it("follows the device's first language we have", () => {
    device = [{ languageCode: "ja" }, { languageCode: "es" }];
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

  it("every language has every key with the same placeholders", () => {
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [, table] of Object.values(LANGUAGES))
      for (const [k, v] of Object.entries(en)) expect(holes((table as Record<string, string>)[k] ?? ""), k).toBe(holes(v));
  });
});
