// "Use this code" moves on only once the sync code is stored: the web seals it into IndexedDB a moment after setSecret, and a page left in between came back unpaired.
import { expect, it, vi } from "vitest";

const idb = vi.hoisted(() => ({ m: new Map<string, unknown>() }));
vi.mock("idb-keyval", () => ({
  createStore: () => () => undefined,
  get: async (k: string) => idb.m.get(k),
  set: async (k: string, v: unknown) => { await new Promise((r) => setTimeout(r, 40)); idb.m.set(k, v); },
  del: async (k: string) => void idb.m.delete(k),
}));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" } }));
vi.mock("@utopia/net/secrets", () => import("@utopia/net/secrets.web"));
vi.stubGlobal("indexedDB", {});
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { openSecrets } = await import("@utopia/net/secrets.web");
const { library } = await import("@utopia/device/device");
const { agree } = await import("@utopia/device/asks");

it("a page left as soon as pairing is done comes back paired", async () => {
  await openSecrets();
  const code = "0123-4567-89ab-cdef-0123-4567";
  expect(await agree({ sync: { relay: "http://127.0.0.1:1", code } })).toBe("/settings/storage");
  const left = new Map(idb.m); // what the next page finds
  await new Promise((r) => setTimeout(r, 200));
  idb.m = left;
  await openSecrets();
  expect(library.syncConfig()).toEqual({ relay: "http://127.0.0.1:1", code });
});
