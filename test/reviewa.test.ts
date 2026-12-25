// What the screen saver does when the store refuses a write.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// Secrets follow the device switch: a stand-in that keeps them in each device's own storage (the real web one keeps them in memory or sealed).
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // no debounced whole-library sync firing on the wrong device

const map = new Map<string, string>();
let full = false;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { if (full && k.startsWith("utopia:data:")) throw new Error("QuotaExceededError"); map.set(k, v); }, removeItem: (k: string) => void map.delete(k), clear: () => map.clear(), key: (i: number) => [...map.keys()][i] ?? null, get length() { return map.size; } } });
const { library, screenSave } = await import("@utopia/device/device");
const { signHook, verifyHook } = await import("@utopia/net/guard");
const app = () => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));

describe("a screen's saves on a full store", () => {
  it("an edit refused by a full store is still saved by the screen's next save", () => {
    library.install(app());
    library.save("habits", { habits: [{ id: "1", name: "Run" }] });
    const keep = screenSave("habits");
    full = true;
    keep({ habits: [{ id: "1", name: "Run 5k" }] });
    full = false;
    keep({ habits: [{ id: "1", name: "Run 5k" }, { id: "2", name: "Read" }] });
    expect((library.data("habits")!.habits as { name: string }[]).map((h) => h.name)).toEqual(["Run 5k", "Read"]);
  });
});

describe("a signed post on a full store", () => {
  it("is still taken, and its copy refused", () => {
    full = true;
    const real = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
    const text = JSON.stringify(signHook("s", { n: 1 }));
    try {
      expect(verifyHook("s", text)).toMatchObject({ ok: true });
      expect(verifyHook("s", text)).toEqual({ ok: false, why: "replayed" });
    } finally { globalThis.localStorage.setItem = real; full = false; }
  });
});
