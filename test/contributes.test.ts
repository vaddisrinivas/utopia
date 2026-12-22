// utopia.contributes: what an installed, allowed app adds to the shell (Settings screen, home card, richer widget, shortcuts, types,
// categories), the shell profile, and that nothing a system screen owns can be replaced.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { brandErrors } from "@utopia/util/brandErrors";
import { categoryOf, initialData, lint, shapeOf, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
import { TYPE_IDS, typeShape } from "@utopia/blocks/types";
import { contributesProblems } from "@utopia/runtime/contributes";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, requireNativeModule: () => ({}) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { library } = await import("@utopia/device/device");
const { contributing, homeCards, installed, widget } = await import("@utopia/device/home");
const { settingsOf, shortcutsOf } = await import("@utopia/runtime/contributes");
const { quickOf, withApps } = await import("@utopia/device/quick");
const { PROFILES, hidden, hiddenRoute } = await import("@utopia/device/bundle");
const { listed } = await import("../src/shell/settings/catalog");
const sections = () => listed(settingsOf(contributing()), hidden);

const base = (contributes?: unknown): UtopiaPackage => ({
  name: "Garden", description: "Plants", utopia: { v: 1, id: "garden", category: "Plants", ...(contributes ? { contributes } : {}) },
  messages: [
    { version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 4, goal: 10, note: "Water the ferns", plants: [{ id: "1", name: "Fern" }, { id: "2", name: "Aloe" }, { id: "3", name: "Mint" }, { id: "4", name: "Basil" }] }, components: [{ id: "root", component: "Button", child: "l", action: { event: { name: "water" } } }, { id: "l", component: "Text", text: "Water" }] } },
    { version: "1.0", createSurface: { surfaceId: "tips", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: "Tips" }] } },
  ],
} as unknown as UtopiaPackage);
const all = { settings: { screen: "tips", title: "Garden tips" }, home: { title: "Garden", screen: "tips", lines: [{ label: "plants", value: "/n" }] }, widget: [
  { label: "plants", value: "/n", of: "/goal" }, { label: "note", value: "/note", kind: "text" }, { kind: "list", label: "Plants", value: "/plants", field: "name", max: 4 }],
shortcuts: [{ label: "Water", action: "water", phrase: "water the garden" }], types: { plant: { label: "Plant", fields: { name: "text", watered: "date" } } }, categories: ["Plants"] };
const withActions = (c?: unknown) => ({ ...base(c), utopia: { ...base(c).utopia, actions: { water: [{ inc: "/n" }] } } }) as UtopiaPackage;

describe("the contributes format", () => {
  it("accepts a full block and an app without one", () => {
    expect(check(withActions(all))).toEqual([]);
    expect(check(withActions())).toEqual([]);
    expect(lint(withActions(all)).filter((m) => /contributes|unknown key/.test(m))).toEqual([]);
  });
  it("says what's wrong", () => {
    const p = (c: unknown) => check(withActions(c)).join("|");
    expect(p({ settings: { screen: "nope" } })).toMatch(/settings.screen/);
    expect(p({ home: { lines: [{ label: "x", value: "bad" }] } })).toMatch(/bad path/);
    expect(p({ widget: Array.from({ length: 7 }, () => ({ label: "a", value: "/n" })) })).toMatch(/at most 6/);
    expect(p({ shortcuts: [{ label: "x", action: "missing" }] })).toMatch(/shortcuts/);
    expect(p({ types: { task: { label: "T", fields: {} } } })).toMatch(/built-in/);
    expect(p({ types: { thing: { label: "T", fields: { a: "bogus" } } } })).toMatch(/thing/);
    expect(p({ categories: ["Food"] })).toMatch(/built in/);
    expect(p({ nope: 1 })).toMatch(/unknown/);
    expect(p({ widget: [{ label: "a", value: "/missing" }] })).toMatch(/missing/); // data paths are checked like widget's
    expect(contributesProblems("x", [], [], [])).toEqual(["contributes must be an object"]);
  });
});

describe("what installed, allowed apps add", () => {
  beforeEach(() => store.clear());
  it("only after install AND allow", () => {
    library.install(withActions(all));
    expect(contributing()).toEqual([]);
    expect(sections().some((s) => s.id === "app-garden")).toBe(false);
    expect(withApps()).toEqual([]);
    library.grant("garden");
    expect(contributing().map((a) => a.utopia.id)).toEqual(["garden"]);
  });
  it("a Settings row opens the app's screen; the system sections stay", () => {
    library.install(withActions(all));
    library.grant("garden");
    const row = sections().find((s) => s.id === "app-garden")!;
    expect([row.title, row.href]).toEqual(["Garden tips", "/app/garden/tips"]);
    expect(settingsOf(installed()).length).toBe(1);
    const ids = sections().map((s) => s.id);
    for (const id of ["storage", "privacy", "apps", "help"]) expect(ids).toContain(id);
  });
  it("a richer widget and a home card read the app's data", () => {
    library.install(withActions(all));
    expect(widget(installed()[0])).toBeNull(); // not allowed yet: no richer widget
    library.grant("garden");
    library.save("garden", initialData(library.get("garden")!)); // opened once: a fresh app starts empty (ADR 0077)
    const w = widget(installed()[0])!;
    expect(w.stats.map((s) => s.value)).toEqual(["4", "Water the ferns", "Fern", "Aloe", "Mint", "Basil"]);
    expect(w.stats[0].pct).toBeCloseTo(0.4);
    expect(w.stats[2].label).toBe("Plants");
    expect(w.stats[3].label).toBe("");
    expect(homeCards().map((c) => [c.title, c.stats[0].value, c.to.screen])).toEqual([["Garden", "4", "tips"]]);
  });
  it("a picture line carries its drawing and the data it reads, for the phone to draw", () => {
    const pic = { kind: "picture", label: "Plants", value: "/plants", draw: { chart: { mark: "bar" }, width: 300 } };
    expect(check(withActions({ widget: [pic] }))).toEqual([]);
    const p = (c: unknown) => check(withActions(c)).join("|");
    expect(p({ widget: [{ ...pic, draw: {} }] })).toMatch(/one of svg, skia or chart/);
    expect(p({ widget: [{ ...pic, draw: { svg: "<svg/>", chart: {} } }] })).toMatch(/one of svg, skia or chart/);
    expect(p({ home: { lines: [pic] } })).toMatch(/widget only/);
    library.install(withActions({ widget: [pic] }));
    library.grant("garden");
    library.save("garden", initialData(library.get("garden")!));
    const s = widget(installed()[0])!.stats[0];
    expect(s).toMatchObject({ label: "Plants", value: "", pic: { chart: { mark: "bar" }, width: 300, data: [{ name: "Fern" }, { name: "Aloe" }, { name: "Mint" }, { name: "Basil" }].map((x, i) => ({ id: String(i + 1), ...x })) } });
  });
  it("shortcuts run the generic run action with the app and action, and answer to their phrase", () => {
    library.install(withActions(all));
    library.grant("garden");
    const q = shortcutsOf(installed());
    expect(q[0].ask).toEqual({ do: "run", app: "garden", action: "water" });
    expect(quickOf("Water the garden")?.key).toBe("garden:water");
    expect(withApps().map((x) => x.key)).toContain("garden:water");
  });
  it("types and categories join the registries, never replace a built-in one, and leave with the app", () => {
    library.install(withActions(all));
    library.grant("garden");
    installed();
    expect(typeShape("plant")).toEqual({ name: "text", watered: "date" });
    expect(categoryOf(installed()[0])).toBe("Plants");
    const other = { ...base(), utopia: { v: 1, id: "other", types: { items: "plant" }, lists: undefined }, messages: base().messages } as UtopiaPackage;
    expect(shapeOf(other, "items")).toEqual({ name: "text", watered: "date" });
    library.remove("garden");
    installed();
    expect(typeShape("plant")).toBeUndefined();
    expect(TYPE_IDS.sort()).toEqual(["contact", "event", "note", "place", "task"]);
  });
});

describe("the shell profile", () => {
  it("default shows everything; slim is a data file that leaves out named parts only", () => {
    expect(hidden("settings/import")).toBe(false);
    expect(sections().length).toBeGreaterThanOrEqual(21);
    const slim = PROFILES.slim.hide;
    expect(slim).toEqual(JSON.parse(readFileSync("packages/profiles/slim.json", "utf8")).hide);
    for (const h of slim) expect(h).toMatch(/^(create|chat|settings\/[a-z-]+|home\/\w+)$/);
    expect(slim).not.toContain("settings/help");
    expect(slim).not.toContain("settings/privacy");
  });
  it("hides routes but never Settings, Docs or home", () => {
    expect(hiddenRoute("/settings/storage")).toBe(false);
    expect(hiddenRoute("/")).toBe(false);
    expect(hiddenRoute("/app/garden/tips")).toBe(false);
  });
  it("brand.json takes settings/home entries and a profile, not Settings itself", () => {
    const ok = JSON.parse(readFileSync("brand.json", "utf8"));
    const e = (b: object) => brandErrors({ ...ok, bundle: b }).join("|");
    expect(e({ hide: ["settings/import", "home/comingUp", "/find"], profile: "slim" })).toBe("");
    expect(e({ hide: ["settings"] })).toMatch(/bundle\.hide/);
    expect(e({ hide: ["/settings/ai"] })).toMatch(/bundle\.hide/);
    expect(e({ profile: "Slim!" })).toMatch(/bundle\.profile/);
  });
});
