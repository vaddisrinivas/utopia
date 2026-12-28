// @vitest-environment jsdom
// Utopia deleted from an iPhone and installed again, where iOS kept its keys: sign-ins are gone before anything reads them, and what opens the person's own synced data stays.
// A phone not unlocked yet, whose store may only look empty, loses nothing.
import { beforeEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ ios: true, locked: false, keys: new Map<string, string>() }));
const open = () => { if (phone.locked) throw new Error("User interaction is not allowed."); };
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 2,
  getItem: (k: string) => (open(), phone.keys.get(k) ?? null), setItem: (k: string, v: string) => { open(); phone.keys.set(k, v); },
}));
vi.mock("expo-sqlite/localStorage/install", () => ({}));
vi.mock("@utopia/util/platform", async (o) => ({ ...(await o<object>()), isIOS: () => phone.ios }));
const GO = ["key", "dav", "drime", "conn", "hook", "google", "googleRefresh", "clouds", "dav.other"], STAY = ["sync", "devices", "fileKeys", "share", "watch", "asked", "lock.notes", "sync.other"];
const start = async () => { vi.resetModules(); await import("@utopia/native/storage"); return [...phone.keys].filter(([, v]) => v).map(([k]) => k.replace("utopia.", "")); };
beforeEach(() => { localStorage.clear(); Object.assign(phone, { ios: true, locked: false, keys: new Map([...GO, ...STAY].map((k) => [`utopia.${k}`, "was"])) }); });

it("an empty store on an iPhone: sign-ins go, the keys to the person's own data stay", async () => { expect(await start()).toEqual(STAY); expect(localStorage.getItem("utopia:before")).toBe("1"); });
it("once answered it isn't asked again, even with nothing else stored", async () => { localStorage.setItem("utopia:before", "0"); expect(await start()).toEqual([...GO, ...STAY]); expect(localStorage.getItem("utopia:before")).toBe("0"); });
it("nothing kept: nothing is written", async () => { phone.keys.clear(); await start(); expect([phone.keys.size, localStorage.length]).toEqual([0, 0]); });
it("anything stored, as after an update or from a backup, and any other phone: all stay", async () => {
  localStorage.setItem("utopia:apps", "[]"); expect(await start()).toEqual([...GO, ...STAY]);
  localStorage.clear(); phone.ios = false; expect(await start()).toEqual([...GO, ...STAY]);
});
it("started before the phone was unlocked: all stay", async () => { phone.locked = true; expect(await start()).toEqual([...GO, ...STAY]); });
it("a store that can't be read: they stay, and the start goes on", async () => {
  const real = Object.getOwnPropertyDescriptor(Storage.prototype, "length")!;
  Object.defineProperty(Storage.prototype, "length", { configurable: true, get: () => { throw new Error("locked"); } });
  try { expect(await start()).toEqual([...GO, ...STAY]); } finally { Object.defineProperty(Storage.prototype, "length", real); }
});
