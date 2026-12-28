// @no-shell
// The user's config document (ADR 0065): config.read / config.write through execute, migrations, debug flag fed by the legacy switches.
import { beforeEach, expect, it } from "vitest";
import { z } from "zod";
import { execute } from "@utopia/runtime/capabilities";
import { CONFIG_KEY, ConfigDoc, getConfig, migrate, VERSION } from "@utopia/runtime/appsettingsConfig";
import { debugOn } from "@utopia/runtime/explain";

const mem: Record<string, string> = {};
beforeEach(() => {
  for (const k of Object.keys(mem)) delete mem[k];
  delete process.env.EXPO_PUBLIC_UTOPIA_DEBUG;
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } } });
});
const sys = { kind: "app", id: "settings" } as const;

it("reads the default document and writes through execute", async () => {
  expect(await execute("config.read", { app: "settings" }, sys)).toEqual({ ok: true, value: { $version: VERSION, debug: false } });
  expect((await execute("config.write", { app: "settings", key: "lang", value: "hi" }, sys)).ok).toBe(true);
  expect(await execute("config.read", { app: "settings", key: "lang" }, sys)).toEqual({ ok: true, value: "hi" });
  expect(JSON.parse(mem[CONFIG_KEY]).lang).toBe("hi");
});
it("refuses invalid values, guests and other apps", async () => {
  expect((await execute("config.write", { app: "settings", key: "debug", value: "yes" }, sys)).ok).toBe(false);
  expect((await execute("config.write", { app: "settings", key: "lang", value: "x" }, { kind: "guest", id: "g" })).ok).toBe(false);
  expect((await execute("config.write", { app: "settings", key: "lang", value: "x" }, { kind: "app", id: "notes" })).ok).toBe(false);
  expect((await execute("config.read", { app: "settings" }, { kind: "app", id: "notes" })).ok).toBe(true);
});
it("migrates an old document", () => {
  expect(migrate({ lang: "te" })).toEqual({ lang: "te", debug: false, $version: VERSION });
  mem[CONFIG_KEY] = JSON.stringify({ lang: "te" });
  expect(getConfig().lang).toBe("te");
  expect(z.toJSONSchema(ConfigDoc)).toHaveProperty("properties.debug");
});
it("debug follows the legacy switches and writes back to them", async () => {
  expect(debugOn()).toBe(false);
  mem["utopia:debug"] = "1";
  expect(debugOn()).toBe(true);
  delete mem["utopia:debug"];
  process.env.EXPO_PUBLIC_UTOPIA_DEBUG = "1";
  expect(getConfig().debug).toBe(true);
  delete process.env.EXPO_PUBLIC_UTOPIA_DEBUG;
  await execute("config.write", { app: "settings", key: "debug", value: true }, sys);
  expect(mem["utopia:debug"]).toBe("1");
  expect(debugOn()).toBe(true);
});
