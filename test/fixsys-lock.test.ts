// IOS-17: a background run on a locked phone can't read the Keychain. That is not "there is no sync code": no code is made up, and the copy kept stays.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const kc = vi.hoisted(() => ({ m: new Map<string, string>(), locked: false, writes: 0 }));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItem: (k: string) => { if (kc.locked) throw new Error("User interaction is not allowed."); return kc.m.get(k) ?? null; },
  setItem: (k: string, v: string) => { kc.writes++; if (kc.locked) throw new Error("User interaction is not allowed."); kc.m.set(k, v); },
}));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
const native = "../packages/net/secrets.ts"; // vitest prefers secrets.web.ts
vi.doMock("@utopia/net/secrets", () => import(native));
const local = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k), clear: () => local.clear() } });
const { library } = await import("@utopia/device/device");
const { backupText } = await import("@utopia/device/backup");
const { autoBackup, readSlot, setPlan, writeSlot } = await import("@utopia/device/backups");

it("IOS-17: a locked phone makes no key, writes none and keeps the copy it had", async () => {
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  kc.locked = true;
  await writeSlot(backupText(false));
  const old = readSlot();
  setPlan({ seal: true });
  kc.writes = 0;
  expect(() => library.vaultCode()).toThrow(/locked/);
  expect(await autoBackup()).toBe(false);
  expect(kc.writes).toBe(0);
  expect(readSlot()).toBe(old);
  kc.locked = false;
  expect(library.vaultCode()).toBeTruthy();
});
it("IOS-17: a copy that would not open is not stored over the good one", async () => {
  await writeSlot(backupText(false));
  const old = readSlot();
  await expect(writeSlot("{}")).rejects.toThrow();
  expect(readSlot()).toBe(old);
});
