// Shared by the data-loss suite: the platform stubs, a localStorage that can fail or die at any write, and helpers. Import this first, then the library.
import { vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));
export const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));

/** What a failure looks like: `quota` (the disk is full: only writes fail), `dead` (power cut: everything fails from then on, until `restart`). */
export const disk = { store: new Map<string, string>(), writes: 0, failAt: 0, mode: "none" as "none" | "quota" | "dead" | "denied", dead: false, log: [] as string[] };
const hit = (op: string, k: string) => {
  if (disk.dead) throw new Error("power lost");
  disk.writes++;
  disk.log.push(`${op} ${k}`);
  if (disk.failAt && disk.writes === disk.failAt) {
    if (disk.mode === "dead") { disk.dead = true; throw new Error("power lost"); }
    if (disk.mode === "denied") throw Object.assign(new Error("permission denied"), { name: "SecurityError" });
    throw Object.assign(new Error("The quota has been exceeded"), { name: "QuotaExceededError" });
  }
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k: string) => { if (disk.dead) throw new Error("power lost"); return disk.store.get(k) ?? null; },
  setItem: (k: string, v: string) => { hit("set", k); disk.store.set(k, String(v)); },
  removeItem: (k: string) => { hit("remove", k); disk.store.delete(k); },
  clear: () => disk.store.clear(), key: (i: number) => [...disk.store.keys()][i] ?? null, get length() { return disk.store.size; },
} });
/** Clean slate. */
export const fresh = () => (secrets.clear(), Object.assign(disk, { store: new Map(), writes: 0, failAt: 0, mode: "none", dead: false, log: [] }));
/** The device starts again: power is back, the disk is as it was left. */
export const restart = () => Object.assign(disk, { writes: 0, failAt: 0, mode: "none", dead: false });
/** Every stored value that is not valid JSON (a torn write): there must be none. */
export const torn = () => [...disk.store].filter(([, v]) => /^[{[]/.test(v)).filter(([, v]) => { try { JSON.parse(v); return false; } catch { return true; } }).map(([k]) => k);
