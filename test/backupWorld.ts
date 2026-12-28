// What the backup tests stand on: a web react-native, no native modules, secrets and localStorage in memory. Import it before the device modules.
import { vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
export const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));
export const host: { folder: Store | null } = { folder: null }; // the chosen sync folder
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => host.folder }));

export const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear(), key: (i: number) => [...ls.keys()][i] ?? null, get length() { return ls.size; } } });

/** A folder in memory; `trash` is what remove() took. */
export const mem = (files: Record<string, string> = {}) => {
  const f = new Map(Object.entries(files)), trash: string[] = [];
  const s: Store = {
    name: "Mock", list: async () => [...f.keys()], read: async (n) => f.get(n) ?? null, write: async (n, t) => void f.set(n, t),
    readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void (f.delete(n) && trash.push(n)), url: async () => "",
  };
  return Object.assign(s, { f, trash });
};
