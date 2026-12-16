// W1 (ADR 0065): the language and digit style are one document with the config: Settings' setLang shows in config.read, and config.write changes what the screens use.
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("expo-localization", () => ({ getLocales: () => [] }));
const m = new Map<string, string>();
beforeEach(() => { m.clear(); (globalThis as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; });

it("setLang lands in the config doc and config.write of lang changes lang() and look reads through", async () => {
  const { lang, setLang, setDigits } = await import("../../src/shell/strings");
  const { execute } = await import("../../packages/runtime/capabilities");
  setLang("te");
  expect(await execute("config.read", { app: "settings", key: "lang" }, { kind: "app", id: "x" })).toMatchObject({ ok: true, value: "te" });
  expect(JSON.parse(m.get("utopia:config")!).lang).toBe("te");
  setDigits(true);
  expect(JSON.parse(m.get("utopia:config")!).digits).toBe("native");
  const w = await execute("config.write", { app: "settings", key: "lang", value: "hi" }, { kind: "app", id: "settings" });
  expect(w.ok).toBe(true);
  expect(lang()).toBe("hi");
  m.set("utopia:look", "glass");
  expect((await execute("config.read", { app: "settings", key: "look" }, { kind: "ai", id: "x" }))).toMatchObject({ ok: true, value: "glass" });
});
