// Settings information architecture: one table (src/shell/settings/map.json) orders the groups; every setting is in exactly one group, nesting is two levels
// (group, setting), every old route still resolves, the one box finds each setting and each Add action once, and each app's own settings screen lands in one place.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTIONS, byCategory, CATEGORIES, listed, search, SECTION_META } from "../src/shell/settings/catalog";
import { settingsOf } from "@utopia/runtime/contributes";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { en } from "../src/shell/strings/en";

const OLD_GROUPS = ["you", "look", "access", "privacy", "sync", "apps", "assistant", "about"]; // /settings/g/<id> links that exist today
const OLD_SECTIONS = ["storage", "you", "workspaces", "devices", "sync", "backup", "connections", "import", "notion", "data", "ai", "apps", "sources", "home", "solo", "modes", "features", "quick", "accessibility", "shortcuts", "privacy", "requests", "lock", "appearance", "design", "language", "help", "whatsnew", "diagnostics"];
const route = (m: { id: string; href?: string }) => m.href ?? `/settings/${m.id}`;

describe("Settings map", () => {
  it("lists every setting once, in one group", () => {
    const ids = SECTION_META.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of SECTION_META) expect(CATEGORIES.filter((c) => c.id === m.category), m.id).toHaveLength(1);
    expect(byCategory(SECTION_META).reduce((n, g) => n + g.items.length, 0)).toBe(ids.length);
  });
  it("is two levels: groups hold settings, a setting holds no further settings", () => {
    for (const g of byCategory(SECTION_META)) for (const s of g.items) expect(Object.keys(s)).not.toContain("items");
    expect(CATEGORIES.length).toBeLessThanOrEqual(9);
    for (const c of CATEGORIES) expect(en[c.title], c.id).toBeTruthy();
  });
  it("gives every setting a scope and a screen", () => {
    for (const m of SECTION_META) expect(["device", "account", "workspace", "app"], m.id).toContain(m.scope);
    const index = readFileSync("src/shell/settings/index.ts", "utf8"); // every id has its component entry
    for (const m of SECTION_META) expect(index, m.id).toMatch(new RegExp(`\\b${m.id}: (system\\(|\\(\\) =>)`));
  });
  it("keeps every old group and section route resolving", () => {
    for (const g of OLD_GROUPS) expect(CATEGORIES.some((c) => c.id === g), `/settings/g/${g}`).toBe(true);
    for (const s of OLD_SECTIONS) expect(SECTION_META.some((m) => m.id === s), `/settings/${s}`).toBe(true);
  });
  it("puts workspace settings under Workspaces, apart from device settings", () => {
    const ws = byCategory(SECTION_META).find((g) => g.id === "workspaces")!.items;
    expect(ws.map((m) => m.id)).toEqual(expect.arrayContaining(["workspaces", "home", "requests"]));
    expect(ws.every((m) => m.scope === "workspace")).toBe(true);
  });
});

describe("the one box finds settings and Add actions", () => {
  const all = [...listed([], () => false).map((m) => ({ ...m, to: route(m) })), ...ACTIONS];
  it("finds each setting by its title exactly once and opens its one route", () => {
    for (const m of listed([], () => false)) expect(search(all, m.title).filter((x) => x.id === m.id), m.id).toHaveLength(1);
    const routes = all.map((x) => x.to);
    expect(new Set(routes).size, "a route listed twice").toBe(routes.length);
  });
  it.each([["sharing", "/settings/workspaces"], ["limits", "/settings/storage"], ["language", "/settings/language"], ["workspace", "/settings/workspaces"]])("typing %s reaches %s", (q, to) => {
    expect(search(all, q).map((x) => x.to)).toContain(to);
  });
  it("offers find, paste a link and scan from one place", () => {
    const hit = (q: string) => search(ACTIONS, q).map((a) => a.to);
    expect(hit("add find")).toContain("/discover");
    expect(hit("add link")).toContain("/find");
    expect(hit("add scan")).toContain("/scan");
  });
});

describe("apps contribute their own settings", () => {
  const dir = "apps", files = readdirSync(dir).filter((f) => f.endsWith(".utopia.json"));
  const fake = { name: "Habit Garden", description: "d", utopia: { id: "habit-garden", contributes: { settings: { screen: "prefs" } } }, messages: [{ createSurface: { surfaceId: "prefs" } }] } as unknown as UtopiaPackage; // no committed app declares one yet: this keeps the rule tested
  const withSettings = [fake, ...files.map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as UtopiaPackage & { utopia: { contributes?: { settings?: { screen: string } } } }).filter((p) => p.utopia.contributes?.settings)];
  it("every app that declares a settings screen has it, lands in one group, and is found once", () => {
    expect(withSettings.length).toBeGreaterThan(0);
    const rows = settingsOf(withSettings);
    expect(rows).toHaveLength(withSettings.length);
    const list = listed(rows as never, () => false);
    for (const p of withSettings) {
      const screen = p.utopia.contributes!.settings!.screen;
      expect((p.messages as { createSurface?: { surfaceId: string } }[]).some((m) => m.createSurface?.surfaceId === screen), `${p.utopia.id}: screen ${screen}`).toBe(true);
      const mine = list.filter((m) => m.id === `app-${p.utopia.id}`);
      expect(mine, p.utopia.id).toHaveLength(1);
      expect(byCategory(list).filter((g) => g.items.includes(mine[0])), p.utopia.id).toHaveLength(1);
      expect(search(list, p.name).filter((m) => m.id === `app-${p.utopia.id}`), p.utopia.id).toHaveLength(1);
    }
  });
});
