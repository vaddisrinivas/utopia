// A media file sent by one device opens on another, with device keys on too: what is fetched tries the key it was sent under.
import { describe, expect, it, vi } from "vitest";
import { blobKey, fetchBlob, putBlobs } from "@utopia/sync/blobs";
import { sum, type Store } from "@utopia/sync/folder";
import { space } from "@utopia/runtime/session/sync";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
const at = vi.hoisted(() => ({ home: null as unknown, kept: new Map<string, Uint8Array>() }));
vi.mock("@utopia/device/mediaStore", async (orig) => ({ ...(await orig<object>()), blobHome: async () => at.home, kept: { url: async (n: string) => (at.kept.has(n) ? `kept:${n}` : null), put: async (n: string, b: Uint8Array) => void at.kept.set(n, b) } }));
vi.mock("@utopia/sync/store", async (orig) => ({ ...(await orig<object>()), openFolder: async () => null }));
const { modelUri } = await import("@utopia/native/device");
const { library } = await import("@utopia/device/device");
const { setSecret } = await import("@utopia/net/secrets");

describe("media with device keys on", () => {
  it("opens a file sent under the code's key", async () => {
    library.setSync({ relay: "http://127.0.0.1:1", code: "test-code" });
    setSecret("devices", JSON.stringify({ code: "test-code", id: "x", secret: "11".repeat(32), name: "n", key: "22".repeat(32), epoch: 1 }));
    const files = new Map<string, Uint8Array>();
    const home = { name: "t", list: async () => [...files.keys()], readBytes: async (n: string) => files.get(n) ?? null, writeBytes: async (n: string, b: Uint8Array) => void files.set(n, b) } as unknown as Store;
    const bytes = new Uint8Array([1, 2, 3]), n = `f-app-${sum(bytes)}.png`;
    await putBlobs(home, blobKey(space("test-code").key), [n], async () => ({ bytes })); // as device.ts sends it
    const keys = library.mediaKeys();
    expect(keys.length).toBeGreaterThan(1);
    const got = (await Promise.all(keys.map((k) => fetchBlob(home, k, n).catch(() => null)))).find(Boolean);
    expect(got).toEqual(bytes);
    at.home = home;
    expect(await modelUri(`media:${n}`)).toBe(`kept:${n}`); // what opening the file does
    expect(at.kept.get(n)).toEqual(bytes);
  });
});
