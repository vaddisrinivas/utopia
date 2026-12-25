// Home shows an app once, and a card whose app has nothing of yours yet says the app's own first action instead of 0.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("expo-router", () => ({ router: {} }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { nothingYet } = await import("@utopia/device/home");
const { firstAction } = await import("../src/shell/sys/page");

const load = (id: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
beforeEach(() => (store.clear(), ["money", "notes", "habits"].forEach((id) => library.install(load(id), undefined, true))));

describe("a card with nothing yet", () => {
  it("is known from the person's own rows, not the sample ones", () => {
    const money = library.get("money")!;
    expect(nothingYet(money)).toBe(true);
    library.save("money", { expenses: [{ id: "mine", amount: 3 }] });
    expect(nothingYet(money)).toBe(false);
  });
  it("says what the app's own file says to do first", () => {
    expect(["money", "notes", "habits"].map((id) => firstAction(library.get(id)!))).toEqual(["+ Spend", "+ Note", "New habit"]);
  });
});
