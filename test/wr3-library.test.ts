// WR3: the device library emits aggregate counters (opt-in) and registers media natives, from its real entry points.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseV1 as parsePackage } from "./support/v1";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { createMetrics } = await import("@utopia/device/metrics");
const { natives } = await import("@utopia/native/registry");
const m = () => createMetrics({ get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) });

describe("WR3 library wiring", () => {
  it("media natives are registered on load", () => { expect(natives.get("media.trim")?.run).toBeTypeOf("function"); });
  it("counts install, open and save only after opt-in", () => {
    const pkg = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
    library.install(pkg); library.opened(pkg.utopia.id);
    expect(m().export().counts).toEqual({});
    m().enable(true);
    library.install({ ...pkg, utopia: { ...pkg.utopia, id: "wr3-new" } } as never);
    library.opened("wr3-new"); library.save("wr3-new", { x: [{ id: "1" }] } as never);
    expect(m().export().counts).toEqual({ "create.done": 1, "app.open": 1, "record.save": 1 });
  });
});
