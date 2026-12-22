// 2.8.7 FIXDATA (HUNT-A H4): turning device keys on changes the content key; what was sealed before must still open.
import { describe, expect, it, vi } from "vitest";
import { randomBytes, bytesToHex } from "@noble/ciphers/utils.js";
import type { Store } from "@utopia/sync/folder";

const secrets = new Map<string, string>(), saved = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) } });
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));
const { homeStore, sealedStore, storeKey } = await import("@utopia/sync/sealed");
const { apply } = await import("@utopia/sync/devicesync"); // what a relay round does with the device list

describe("files sealed before a key change", () => {
  it("still open after device keys are turned on and after a device is removed; new writes use the new key", async () => {
    const files = new Map<string, string>(), code = "abcd-efgh-ijkl";
    const folder: Store = { name: "keys", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
    await (await homeStore(folder, code))!.write("utopia.json", "before");
    const k1 = bytesToHex(randomBytes(32));
    secrets.set("devices", JSON.stringify({ code, id: "me", secret: "00", name: "me", key: k1, epoch: 1 }));
    apply(code);
    expect(await (await homeStore(folder, code))!.read("utopia.json")).toBe("before");
    await (await homeStore(folder, code))!.write("habits.data.json", "under k1");
    await expect(sealedStore(folder, randomBytes(32)).read("habits.data.json")).rejects.toThrow();
    const first = storeKey(code);
    secrets.set("devices", JSON.stringify({ code, id: "me", secret: "00", name: "me", key: bytesToHex(randomBytes(32)), old: [k1], epoch: 2 }));
    apply(code);
    expect(storeKey(code)).not.toEqual(first);
    const s = (await homeStore(folder, code))!;
    expect([await s.read("utopia.json"), await s.read("habits.data.json")]).toEqual(["before", "under k1"]);
  });
});
