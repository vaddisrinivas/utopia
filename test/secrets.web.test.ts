// Web secrets: AES-GCM under a non-extractable key in IndexedDB, decrypted into memory at start; plain copies move over once; a lost key reads empty and says so.
import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const idb = vi.hoisted(() => ({ m: new Map<string, unknown>() }));
vi.mock("idb-keyval", () => ({
  createStore: () => () => undefined,
  get: (k: string) => Promise.resolve(idb.m.get(k)),
  set: (k: string, v: unknown) => Promise.resolve(void idb.m.set(k, v)),
  del: (k: string) => Promise.resolve(void idb.m.delete(k)),
}));
const local = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, String(v)), removeItem: (k: string) => void local.delete(k),
} });
Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: {} });
Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });

const launch = async () => (vi.resetModules(), await import("../packages/native/secrets.web"));
// Waits for the write-behind to finish: every encryption it started, then the tick its IndexedDB write needs (a fixed delay was flaky on a loaded machine).
const sealing: Promise<unknown>[] = [], encrypt = webcrypto.subtle.encrypt.bind(webcrypto.subtle);
webcrypto.subtle.encrypt = ((...a: Parameters<typeof encrypt>) => { const p = encrypt(...a); sealing.push(p); return p; }) as typeof encrypt;
const settle = async () => { do { await Promise.all(sealing.splice(0)); await new Promise((r) => setTimeout(r, 0)); } while (sealing.length); };
const KEY = "sk-plain-key-123";
const plainAnywhere = () => [...local.values()].some((v) => v.includes(KEY)) || [...idb.m.values()].some((v) => typeof v === "string" && v.includes(KEY));

beforeEach(() => (idb.m.clear(), local.clear()));

describe("web secrets", () => {
  it("round-trips across a restart, with the key non-extractable and nothing plain stored", async () => {
    let s = await launch();
    expect(await s.openSecrets()).toBe(false);
    s.setSecret("key", KEY);
    expect(s.secret("key")).toBe(KEY); // synchronous at once
    await settle();
    const ck = idb.m.get("key") as CryptoKey;
    expect(ck.extractable).toBe(false);
    await expect(webcrypto.subtle.exportKey("raw", ck)).rejects.toThrow();
    const sealed = idb.m.get("v:key") as { ct: ArrayBuffer };
    expect(Buffer.from(sealed.ct).toString("utf8")).not.toContain(KEY);
    expect(plainAnywhere()).toBe(false);
    s = await launch();
    expect(s.secret("key")).toBe(""); // not loaded yet
    await s.openSecrets();
    expect(s.secret("key")).toBe(KEY);
    s.setSecret("key", "");
    await settle();
    s = await launch();
    await s.openSecrets();
    expect(s.secret("key")).toBe("");
  });

  it("uses a fresh IV for every value", async () => {
    const s = await launch();
    await s.openSecrets();
    s.setSecret("key", KEY), await settle();
    const a = (idb.m.get("v:key") as { iv: Uint8Array }).iv;
    s.setSecret("key", KEY), await settle();
    const b = (idb.m.get("v:key") as { iv: Uint8Array }).iv;
    expect(a.length).toBe(12);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it("moves plain copies over once, then removes them", async () => {
    local.set("utopia:key", KEY), local.set("utopia:dav", '{"url":"https://dav.test/"}');
    let s = await launch();
    expect(await s.openSecrets()).toBe(false);
    expect(s.secret("key")).toBe(KEY);
    expect(local.has("utopia:key") || local.has("utopia:dav")).toBe(false);
    expect(plainAnywhere()).toBe(false);
    s = await launch();
    await s.openSecrets();
    expect(s.secret("key")).toBe(KEY);
    expect(s.secret("dav")).toContain("dav.test");
  });

  it("cleared site data gives empty secrets and says so once", async () => {
    let s = await launch();
    await s.openSecrets();
    s.setSecret("key", KEY), await settle();
    idb.m.clear(); // IndexedDB wiped, the small localStorage name list left
    s = await launch();
    expect(await s.openSecrets()).toBe(true);
    expect(s.secret("key")).toBe("");
    s.setSecret("key", "sk-new"), await settle();
    s = await launch();
    expect(await s.openSecrets()).toBe(false); // said once
    expect(s.secret("key")).toBe("sk-new");
  });

  it("a replaced key reads empty and says so", async () => {
    let s = await launch();
    await s.openSecrets();
    s.setSecret("key", KEY), await settle();
    idb.m.set("key", await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    s = await launch();
    expect(await s.openSecrets()).toBe(true);
    expect(s.secret("key")).toBe("");
  });

  it("a first start says nothing", async () => {
    const s = await launch();
    expect(await s.openSecrets()).toBe(false);
  });

  it("without WebCrypto nothing is stored: the secret lasts the session, the banner says why, an old plain copy is kept and still read", async () => {
    vi.stubGlobal("crypto", {});
    const warned = vi.fn();
    local.set("utopia:dav", "old-plain");
    const s = await launch();
    (await import("../packages/sync/storage")).onSaveFailed(warned);
    expect(await s.openSecrets()).toBe(false);
    expect(s.takeSecretsUnsealed()).toBe(true);
    expect(s.takeSecretsUnsealed()).toBe(false); // once
    s.setSecret("key", KEY);
    expect(s.secret("key")).toBe(KEY); // this session
    expect(warned).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/no secure storage/) }));
    expect(plainAnywhere()).toBe(false); // never written
    expect(local.get("utopia:key")).toBeUndefined();
    expect(s.secret("dav")).toBe("old-plain"); // not lost
    expect(local.get("utopia:dav")).toBe("old-plain");
    s.setSecret("key", "");
    expect(s.secret("key")).toBe("");
    vi.stubGlobal("crypto", webcrypto);
  });

  it("an old plain copy moves into sealed storage the first start that can", async () => {
    vi.stubGlobal("crypto", {});
    local.set("utopia:key", KEY);
    let s = await launch();
    await s.openSecrets();
    expect(local.get("utopia:key")).toBe(KEY);
    vi.stubGlobal("crypto", webcrypto);
    s = await launch();
    await s.openSecrets();
    expect(local.has("utopia:key")).toBe(false);
    expect(s.secret("key")).toBe(KEY);
    expect(plainAnywhere()).toBe(false);
  });
});
