// @no-shell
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

const launch = async () => (vi.resetModules(), await import("@utopia/net/secrets.web"));
// Waits for the write-behind to finish: every encryption it started, then the tick its IndexedDB write needs (a fixed delay was flaky on a loaded machine).
const sealing: Promise<unknown>[] = [], encrypt = webcrypto.subtle.encrypt.bind(webcrypto.subtle);
webcrypto.subtle.encrypt = ((...a: Parameters<typeof encrypt>) => { const p = encrypt(...a); sealing.push(p); return p; }) as typeof encrypt;
const settle = async () => { do { await Promise.all(sealing.splice(0)); await new Promise((r) => setTimeout(r, 0)); } while (sealing.length); };
const KEY = "sk-plain-key-123";
const plainAnywhere = () => [...local.values()].some((v) => v.includes(KEY)) || [...idb.m.values()].some((v) => typeof v === "string" && v.includes(KEY));

const channels: BroadcastChannel[] = [], Real = globalThis.BroadcastChannel; // the tabs of an earlier test are closed
vi.stubGlobal("BroadcastChannel", class extends Real { constructor(n: string) { super(n); channels.push(this); } });
beforeEach(() => (channels.splice(0).forEach((c) => c.close()), idb.m.clear(), local.clear()));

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
    (await import("@utopia/sync/storage")).onSaveFailed(warned);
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

  // the Mac app: a stand-in Keychain
  const keychain = () => {
    const m = new Map<string, string>(), bad = { get: false, set: false, del: false };
    const taps: (() => void)[] = [];
    return { m, bad, taps, refused: () => new Promise<void>((r) => void taps.push(r)),
      get: async (n: string) => { if (bad.get) throw new Error("locked"); return m.get(n) ?? null; },
      set: async (n: string, v: string) => { if (bad.set) throw new Error("refused"); m.set(n, v); },
      del: async (n: string) => { if (bad.del) throw new Error("refused"); m.delete(n); } };
  };
  const before = async () => { const s = await launch(); await s.openSecrets(); s.setSecret("key", KEY); await settle(); };
  const open = async (k: ReturnType<typeof keychain>) => { const s = await launch(); const lost = await s.openSecrets(undefined, k); return { s, lost }; };

  it("Keychain: a stored key moves there once, and its sealed copy goes", async () => {
    await before();
    const k = keychain();
    let { s } = await open(k);
    expect([k.m.get("key"), idb.m.has("v:key"), s.secret("key")]).toEqual([KEY, false, KEY]);
    ({ s } = await open(k));
    expect(s.secret("key")).toBe(KEY);
  });

  it("Keychain: a refused write or a different read-back keeps the sealed copy, which stays the newer one", async () => {
    await before();
    const k = keychain();
    let { s } = await open({ ...k, get: async (n: string) => (k.m.has(n) ? "something else" : null) });
    expect([idb.m.has("v:key"), s.secret("key")]).toEqual([true, KEY]);
    k.bad.set = true;
    ({ s } = await open(k));
    s.setSecret("key", "newer");
    await settle();
    k.m.set("key", KEY); // what a crash before this write would have left there
    k.bad.set = false;
    ({ s } = await open(k));
    expect([s.secret("key"), k.m.get("key"), idb.m.has("v:key")]).toEqual(["newer", "newer", false]);
  });

  it("Keychain: a new value goes there, and removing it removes both", async () => {
    const k = keychain();
    let { s } = await open(k);
    s.setSecret("dav", "pw");
    await settle();
    expect([k.m.get("dav"), idb.m.has("v:dav")]).toEqual(["pw", false]);
    s.setSecret("dav", "");
    await settle();
    ({ s } = await open(k));
    expect([s.secret("dav"), k.m.size, idb.m.has("v:dav")]).toEqual(["", 0, false]);
  });

  it("Keychain: keys held there survive cleared site data, and nothing is called lost", async () => {
    await before();
    const k = keychain();
    await open(k);
    idb.m.clear();
    const { s, lost } = await open(k);
    expect([lost, s.secret("key")]).toEqual([false, KEY]);
  });

  const asked = async (k: ReturnType<typeof keychain>) => vi.waitFor(() => expect(k.taps.length).toBeGreaterThan(0));

  it("Keychain refused at start: start-up waits, nothing is made or written, and Try again reads the real key", async () => {
    const k = keychain();
    k.m.set("sync", "real"), (k.bad.get = true);
    const s = await launch();
    let done = false;
    const start = s.openSecrets(undefined, k).then(() => (done = true));
    await asked(k);
    k.taps.shift()!(); // still locked: it asks again
    await asked(k);
    expect([done, k.m.get("sync"), idb.m.has("v:sync")]).toEqual([false, "real", false]);
    k.bad.get = false;
    k.taps.shift()!();
    await start;
    // the sync round after it: makes a code only when there is none
    if (!s.secret("sync")) s.setSecret("sync", "made-up");
    await settle();
    expect([s.secret("sync"), k.m.get("sync")]).toEqual(["real", "real"]);
  });

  it("Keychain allowed, then locked: a change stays in the sealed copy and nothing is written blind", async () => {
    const k = keychain();
    k.m.set("dav", "old");
    let { s } = await open(k);
    k.bad.get = true;
    s.setSecret("dav", "new");
    await settle();
    expect([k.m.get("dav"), idb.m.has("v:dav")]).toEqual(["old", true]);
    const start = open(k);
    await asked(k); // still locked: the names with no copy here have to answer
    k.bad.get = false;
    k.taps.shift()!();
    ({ s } = await start);
    ({ s } = await open(k));
    expect([s.secret("dav"), k.m.get("dav")]).toEqual(["new", "new"]);
  });

  it("Keychain: a crash between the write and the read-back loses nothing", async () => {
    await before();
    const k = keychain();
    const dies = async (n: string) => { if (k.m.has(n)) throw new Error("stopped before the read-back"); return null; };
    let { s } = await open({ ...k, get: dies });
    expect([k.m.get("key"), idb.m.has("v:key")]).toEqual([KEY, true]);
    ({ s } = await open(k));
    expect([s.secret("key"), k.m.get("key"), idb.m.has("v:key")]).toEqual([KEY, KEY, false]);
  });

  // a day back on an older build (it doesn't ask the Keychain): it makes or takes a value of its own, then this build opens again
  const elsewhere = [
    ["an older build's sealed copy", async () => { const s = await launch(); await s.openSecrets(); s.setSecret("key", "theirs"); await settle(); }],
    ["a plain copy in localStorage", async () => void local.set("utopia:key", "theirs")],
  ] as const;
  it.each(elsewhere)("Keychain: %s that differs never replaces the Keychain's value, and is kept beside it", async (_, leave) => {
    await before();
    const k = keychain();
    await open(k);
    await leave();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let { s } = await open(k);
    expect([s.secret("key"), k.m.get("key"), k.m.get("key.other1"), idb.m.has("v:key"), local.has("utopia:key")]).toEqual([KEY, KEY, "theirs", false, false]);
    expect(warned.mock.calls.length).toBe(1);
    expect(warned.mock.calls.flat().join(" ")).not.toMatch(/theirs|sk-plain/);
    warned.mockRestore();
    await leave(); // the same visit again keeps one copy, not two
    ({ s } = await open(k));
    expect([...k.m.keys()].sort()).toEqual(["key", "key.other1"]);
    s.setSecret("key", "chosen"); // a value set on purpose still saves
    await settle();
    expect([s.secret("key"), k.m.get("key"), k.m.get("key.other1")]).toEqual(["chosen", "chosen", "theirs"]);
  });

  it("Keychain: while the other value can't be put aside, start-up waits and writes over nothing", async () => {
    await before();
    const k = keychain();
    await open(k);
    await elsewhere[0][1]();
    k.bad.set = true;
    let done = false;
    const start = open(k).then((r) => ((done = true), r));
    await asked(k);
    expect([done, k.m.get("key")]).toEqual([false, KEY]);
    k.bad.set = false;
    k.taps.shift()!();
    expect((await start).s.secret("key")).toBe(KEY);
  });

  // kv.ts: the store handed over at start-up is the shell's Keychain
  const shell = (bridge: number, m: Map<string, string>) => vi.stubGlobal("utopiaMac", { call: async (op: string, a: { name: string; value?: string }) =>
    op === "ping" ? { version: "1", bridge, ops: ["secretGet", "secretSet", "secretDel"] } : op === "secretGet" ? (m.get(a.name) ?? null) : op === "secretSet" ? void m.set(a.name, a.value!) : void m.delete(a.name) });

  it("start-up uses the Mac Keychain from bridge 3, and leaves an older shell's alone", async () => {
    for (const [bridge, want] of [[2, ""], [3, "held"]] as const) {
      shell(bridge, new Map([["key", "held"]]));
      vi.resetModules();
      await (await import("@utopia/sync/storage/kv")).openKeys();
      expect((await import("@utopia/net/secrets.web")).secret("key")).toBe(want);
    }
    vi.unstubAllGlobals();
  });

  // a move done by a good start, then a start where the shell can't be asked
  const moved = async () => {
    await before();
    const m = new Map<string, string>();
    shell(3, m);
    vi.resetModules();
    await (await import("@utopia/sync/storage/kv")).openKeys();
    expect([m.get("key"), idb.m.has("v:key")]).toEqual([KEY, false]);
    return m;
  };
  const start = async () => {
    vi.resetModules();
    const done = (await import("@utopia/sync/storage/kv")).openKeys();
    return { done, s: await import("@utopia/net/secrets.web") };
  };
  /** Stands in for the page: the sentences shown by "Try again". */
  const page = () => {
    const said: string[] = [];
    vi.stubGlobal("document", { createElement: () => ({ style: {}, setAttribute: () => undefined, append: () => undefined, remove: () => undefined, set textContent(t: string) { said.push(t); } }), body: { append: () => undefined } });
    return said;
  };

  it("after a move, a ping that fails once makes no new key: the Keychain value is unchanged", async () => {
    const m = await moved();
    const door = (globalThis as unknown as { utopiaMac: { call(op: string, a?: unknown): Promise<unknown> } }).utopiaMac;
    let fails = 1;
    vi.stubGlobal("utopiaMac", { call: (op: string, a: unknown) => (op === "ping" && fails-- > 0 ? Promise.reject(new Error("no answer")) : door.call(op, a)) });
    for (let i = 0; i < 2; i++) {
      const { done, s } = await start();
      await done;
      if (!s.secret("key")) s.setSecret("key", "made-up"); // what a key maker does
      await settle();
      expect([s.secret("key"), m.get("key")]).toEqual([KEY, KEY]);
    }
    vi.unstubAllGlobals();
  });

  it("after a move, a shell from before bridge 3 holds start-up and says to update the Mac app", async () => {
    const m = await moved(), said = page();
    shell(2, m);
    const { done } = await start();
    let over = false;
    void done.then(() => (over = true));
    await vi.waitFor(() => expect(said.join()).toContain("Update the Mac app"));
    expect([over, m.get("key")]).toEqual([false, KEY]);
    vi.unstubAllGlobals();
  });

  it("a removed key takes its mark along, so an older shell no longer holds", async () => {
    const m = await moved();
    let { done, s } = await start();
    await done;
    s.setSecret("key", "");
    await settle();
    shell(2, m);
    ({ done } = await start());
    await done;
    expect([...idb.m.keys()].filter((k) => k.startsWith("moved:"))).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe("two tabs of one site", () => {
  const two = async () => { const a = await launch(); await a.openSecrets(); const b = await launch(); await b.openSecrets(); return [a, b] as const; };
  it("accounts added in each stay, in both and in storage; one taken out goes", async () => {
    const [a, b] = await two(), has = (s: typeof a) => Object.keys(JSON.parse(s.secret("conn") || "{}")).sort();
    a.setSecret("conn", JSON.stringify({ notion: { token: "1" } }));
    b.setSecret("conn", JSON.stringify({ github: { token: "2" } })); // from the list as this tab has it: empty
    await settle();
    await vi.waitFor(() => expect([has(a), has(b)]).toEqual([["github", "notion"], ["github", "notion"]]));
    b.setSecret("conn", JSON.stringify({ notion: { token: "1" } }));
    await settle();
    await vi.waitFor(() => expect(has(a)).toEqual(["notion"]));
    const c = await launch();
    await c.openSecrets();
    expect(has(c)).toEqual(["notion"]);
  });
  it("two shares started one right after the other in one tab, with another tab's: all three", async () => {
    const [a, b] = await two();
    b.setSecret("share", JSON.stringify({ z: { code: "z" } }));
    a.setSecret("share", JSON.stringify({ x: { code: "x" } }));
    a.setSecret("share", JSON.stringify({ x: { code: "x" }, y: { code: "y" } }));
    await settle();
    await vi.waitFor(() => { for (const s of [a, b]) expect(Object.keys(JSON.parse(s.secret("share"))).sort()).toEqual(["x", "y", "z"]); });
  });
  it("both opened at once on a new site: one key, so what either saves opens at the next start", async () => {
    const [a, b] = [await launch(), await launch()];
    await Promise.all([a.openSecrets(), b.openSecrets()]);
    a.setSecret("key", "one");
    b.setSecret("dav", "two");
    await settle();
    await vi.waitFor(() => expect([idb.m.has("v:key"), idb.m.has("v:dav")]).toEqual([true, true]));
    const c = await launch();
    expect(await c.openSecrets()).toBe(false);
    expect([c.secret("key"), c.secret("dav")]).toEqual(["one", "two"]);
  });
  it("a single key: the last one saved, in both", async () => {
    const [a, b] = await two();
    a.setSecret("key", "one");
    await settle();
    await vi.waitFor(() => expect(b.secret("key")).toBe("one"));
  });
});
