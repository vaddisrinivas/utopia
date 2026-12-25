// Search inside your data: text in the lists of apps you allowed; capped, time-boxed, case and accent blind.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { find } = await import("@utopia/device/home");

const app = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
let habits: UtopiaPackage;
beforeEach(() => {
  store.clear();
  habits = app("habits");
  library.install(habits);
  library.grant("habits");
});

describe("find", () => {
  it("finds text in a list, with its app, key and id", () => {
    library.save("habits", { habits: [{ id: "a", name: "Morning run" }, { id: "b", name: "Read" }] });
    const { hits, more } = find("RUN", [habits]);
    expect(hits).toEqual([{ app: habits, key: "habits", text: "Morning run", id: "a" }]);
    expect(more).toBe(false);
  });
  it("stops at 50 hits and says there is more", () => {
    library.save("habits", { habits: Array.from({ length: 80 }, (_, i) => ({ id: `h${i}`, name: `run ${i}` })) });
    const r = find("run", [habits]);
    expect(r.hits).toHaveLength(50);
    expect(r.more).toBe(true);
  });
  it("stops when the time budget is spent", () => {
    library.save("habits", { habits: Array.from({ length: 20 }, (_, i) => ({ id: `h${i}`, name: `run ${i}` })) });
    let t = 0;
    const now = vi.spyOn(performance, "now").mockImplementation(() => (t += 10));
    const r = find("run", [habits]);
    now.mockRestore();
    expect(r.hits.length).toBeLessThan(20);
    expect(r.more).toBe(true);
  });
  it("reads what the person saved before the starting rows of apps never opened, so those can't use up the time (CLEAN2-FIX7)", () => {
    const unopened = app("food");
    library.install(unopened);
    library.grant("food");
    library.save("habits", { habits: [{ id: "a", name: "Zyxwv stretch" }] });
    let t = 0;
    const now = vi.spyOn(performance, "now").mockImplementation(() => (t += 20));
    const r = find("zyxwv", [unopened, habits]);
    now.mockRestore();
    expect(r.hits.map((h) => h.text)).toEqual(["Zyxwv stretch"]);
  });
  it("copes with an app that has no lists", () => {
    library.save("habits", {});
    expect(find("run", [habits])).toEqual({ hits: [], more: false });
  });
  it("skips an app you have not allowed", () => {
    library.save("habits", { habits: [{ id: "a", name: "Morning run" }] });
    library.revoke("habits");
    expect(find("run", [habits]).hits).toEqual([]);
  });
  it("ignores case and accents, in the query and the text", () => {
    library.save("habits", { habits: [{ id: "a", name: "Café au lait" }, { id: "b", name: "Résumé" }] });
    expect(find("CAFE", [habits]).hits.map((h) => h.text)).toEqual(["Café au lait"]);
    expect(find("résume", [habits]).hits.map((h) => h.text)).toEqual(["Résumé"]);
  });
  it("skips $ keys, view/draft lists, ids and non-text fields", () => {
    library.save("habits", { $apps: [{ name: "run" }], draft: [{ name: "run" }], habits: [{ id: "run", n: 5, name: "x" }] });
    expect(find("run", [habits]).hits).toEqual([]);
    expect(find("5", [habits]).hits).toEqual([]);
  });
  it("trims a long text to a snippet around the match", () => {
    library.save("habits", { habits: [{ id: "a", name: `${"a".repeat(80)} needle ${"b".repeat(80)}` }] });
    const t = find("needle", [habits]).hits[0].text;
    expect(t).toContain("needle");
    expect(t.length).toBeLessThan(90);
    expect(t.startsWith("…") && t.endsWith("…")).toBe(true);
  });
});
