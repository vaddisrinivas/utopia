// The consent screen counts and names only the apps the person has; what the same yes also covers later is one sentence naming the rest (WALK-consent).
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null } });
const { library } = await import("@utopia/device/device");
const { asked, summary } = await import("../src/shell/Consent");

const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const reader = (): UtopiaPackage => { const p = app("habits"); return { ...p, name: "Reader", utopia: { ...p.utopia, id: "reader", permissions: [], uses: ["habits/habits", "food/meals", "data.filter"], reads: ["home-stock.items", "settings.theme"], writes: ["food.new", "habits.check"], subscribes: [] } }; };
const READ = "Can also read these apps if you add them later: Food, Home Stock.", WRITE = "Can also write to these apps if you add them later: Food.";
const shown = () => [summary(reader()).join("\n"), asked(reader()).join("\n")];
beforeEach(() => store.clear());

describe("the consent screen and apps the person doesn't have", () => {
  it("counts only apps they have, and names the rest in one sentence each for reading and writing", () => {
    library.install(app("habits"));
    expect(summary(reader())).toContain(`Works with 1 of your apps. ${READ} ${WRITE}`);
    expect(asked(reader())).toEqual(expect.arrayContaining(["Read your Habits › habits", "Run Habits › check", READ, WRITE]));
    for (const text of shown()) expect(text).not.toMatch(/(Read your|Read|Run) (your )?(Food|food|home-stock)\b/);
  });
  it("says nothing about their apps when they have none of them", () => {
    expect(summary(reader()).join()).not.toMatch(/Works with/);
    expect(summary(reader()).join()).toContain("Can also read these apps if you add them later: Habits, Food, Home Stock.");
  });
  it("has no sentence about later once they have them all", () => {
    library.install(app("habits"));
    library.install(app("food"));
    library.install({ ...app("habits"), name: "Home Stock", utopia: { ...app("habits").utopia, id: "home-stock" } });
    expect(shown().join()).not.toMatch(/add them later/);
    expect(summary(reader())).toContain("Works with 3 of your apps.");
  });
});
