// Per-permission switches and the use log: deny, re-allow, the weekly count, the 500 cap, and what never leaves the device.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { checkNative, perms, switchable, usedThisWeek } = await import("@utopia/runtime/perms");

const DAY = 864e5;
beforeEach(() => store.clear());

describe("deny and re-allow", () => {
  it("a denied permission refuses with the settings hint, and logs nothing", () => {
    perms.allow("a", "microphone", false);
    expect(checkNative("a", "dictate")).toBe("may not use microphone: turn it on in Settings");
    expect(perms.uses()).toEqual([]);
    expect(checkNative("b", "dictate")).toBeNull(); // per app
    expect(checkNative("a", "location")).toBeNull(); // per permission
  });
  it("re-allowing lets the call through and counts it", () => {
    perms.allow("a", "microphone", false);
    perms.allow("a", "microphone", true);
    expect(store.has("utopia:deny:a")).toBe(false);
    expect(checkNative("a", "dictate")).toBeNull();
    expect(perms.week("a")).toEqual({ microphone: 1 });
  });
  it("calls that need no permission are not logged", () => {
    expect(checkNative("a", "haptic")).toBeNull();
    expect(perms.uses()).toEqual([]);
  });
});

describe("the weekly count", () => {
  it("counts the last 7 days per permission, in words", () => {
    const now = Date.now();
    store.set("utopia:uselog", JSON.stringify([
      { app: "a", perm: "microphone", at: now }, { app: "a", perm: "microphone", at: now - 2 * DAY }, { app: "a", perm: "microphone", at: now - 6 * DAY },
      { app: "a", perm: "microphone", at: now - 8 * DAY }, { app: "a", perm: "camera", at: now - DAY }, { app: "b", perm: "microphone", at: now },
    ]));
    expect(perms.week("a", now)).toEqual({ microphone: 3, camera: 1 });
    expect(usedThisWeek("a", now)).toBe("used the microphone 3 times, the camera once this week");
    expect(usedThisWeek("c", now)).toBe("");
  });
});

describe("the log", () => {
  it("keeps the newest 500 and only app, permission and time", () => {
    for (let i = 0; i < 505; i++) checkNative(`app${i}`, "fetch");
    const u = perms.uses();
    expect(u).toHaveLength(500);
    expect(u[0].app).toBe("app504");
    expect(Object.keys(u[0]).sort()).toEqual(["app", "at", "perm"]);
  });
});

describe("per device", () => {
  it("is not in a sync snapshot, and removing the app forgets its denials", () => {
    library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    perms.allow("habits", "notify", false);
    checkNative("habits", "location");
    expect(JSON.stringify(library.snapshot())).not.toMatch(/deny|uselog|notify/);
    checkNative("other", "location");
    library.remove("habits");
    expect(perms.denied("habits")).toEqual([]);
    expect(perms.uses().map((u) => u.app)).toEqual(["other"]); // its use log goes too, others' stays
  });
  it("offers switches only for permissions a device call needs", () => {
    expect(switchable(["ai", "camera", "flows", "location"])).toEqual(["camera", "location"]);
  });
});
