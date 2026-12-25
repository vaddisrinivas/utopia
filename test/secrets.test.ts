// Secrets (AI key, sync code, WebDAV login): the Keychain / Keystore on phones, moved out of localStorage once; never in a snapshot or the sync folder.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { parsePackage } from "@utopia/runtime/package";

const kc = vi.hoisted(() => ({ m: new Map<string, string>(), broken: false, drops: false, locked: false, garbles: false, shuts: false, opts: [] as unknown[], front: [] as ((s: string) => void)[] }));
vi.mock("expo-secure-store", () => {
  const key = (k: string, o: unknown) => {
    if (!/^[\w.-]+$/.test(k)) throw new Error(`Invalid key provided to SecureStore: ${k}`); // as the real one
    kc.opts.push(o);
  };
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    deleteItemAsync: async (k: string) => void kc.m.delete(k),
    getItem: (k: string, o: unknown) => (key(k, o), kc.locked ? (() => { throw new Error("User interaction is not allowed."); })() : (kc.m.get(k) ?? null)),
    setItem: (k: string, v: string, o: unknown) => {
      key(k, o);
      if (kc.broken) throw new Error("Could not write the value to SecureStore");
      if (!kc.drops) kc.m.set(k, kc.garbles ? v.slice(0, 3) : v);
      if (kc.shuts) kc.locked = true; // the phone locks between the write and the read
    },
  };
});
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: { addEventListener: (_: string, f: (s: string) => void) => kc.front.push(f) }, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const local = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, String(v)), removeItem: (k: string) => void local.delete(k),
  clear: () => local.clear(), key: (i: number) => [...local.keys()][i] ?? null, get length() { return local.size; },
} });

const OLD = { "utopia:key": "sk-old-key-123", "utopia:sync": JSON.stringify({ relay: "http://relay.test", code: "old-sync-code" }), "utopia:dav": JSON.stringify({ url: "https://dav.test/Utopia/", user: "me", pass: "old-dav-pass" }) };
const KC = { "utopia.key": OLD["utopia:key"], "utopia.sync": OLD["utopia:sync"], "utopia.dav": OLD["utopia:dav"] };
const native = "../packages/net/secrets.ts"; // vitest prefers secrets.web.ts, so name the phone file outright
/** A new start of the app: fresh module state. */
const launch = async () => (vi.resetModules(), (await import(native)) as typeof import("@utopia/net/secrets"));
const old = () => Object.entries(OLD).forEach(([k, v]) => local.set(k, v));

beforeEach(() => {
  local.clear();
  kc.m.clear();
  kc.broken = kc.drops = kc.locked = kc.garbles = kc.shuts = false;
  kc.front.length = 0;
  kc.opts.length = 0;
});

describe("phones: the Keychain / Keystore", () => {
  it("moves what an earlier version left in localStorage, then deletes the old copies", async () => {
    old();
    local.set("utopia:apps", "[]");
    const s = await launch();
    expect(s.secret("key")).toBe("sk-old-key-123");
    expect(s.secret("sync")).toBe(OLD["utopia:sync"]);
    expect(s.secret("dav")).toBe(OLD["utopia:dav"]);
    expect(Object.fromEntries(kc.m)).toEqual(KC);
    expect([...local.keys()]).toEqual(["utopia:apps"]); // only the secrets went
    expect(kc.opts.every((o) => (o as { keychainAccessible: number }).keychainAccessible === 6)).toBe(true); // this device only: not in a phone backup
    expect((await launch()).secret("key")).toBe("sk-old-key-123"); // the next start reads the Keychain
  });

  it("a failed write keeps the old copy, which still serves; the next start moves it", async () => {
    old();
    kc.broken = true;
    const s = await launch();
    expect(s.secret("key")).toBe("sk-old-key-123");
    expect(Object.fromEntries(local)).toEqual(OLD);
    expect(kc.m.size).toBe(0);
    kc.broken = false;
    expect((await launch()).secret("dav")).toBe(OLD["utopia:dav"]);
    expect(local.size).toBe(0);
    expect(Object.fromEntries(kc.m)).toEqual(KC);
  });

  it("a write the Keychain doesn't give back keeps the old copy too", async () => {
    old();
    kc.drops = true;
    expect((await launch()).secret("sync")).toBe(OLD["utopia:sync"]);
    expect(Object.fromEntries(local)).toEqual(OLD);
  });

  it("reads and writes through secret / setSecret; a blank removes", async () => {
    const s = await launch();
    expect(s.secret("key")).toBe("");
    s.setSecret("key", "sk-new");
    expect(s.secret("key")).toBe("sk-new");
    expect(kc.m.get("utopia.key")).toBe("sk-new");
    expect((await launch()).secret("key")).toBe("sk-new");
    s.setSecret("key", "");
    expect(s.secret("key")).toBe("");
    expect((await launch()).secret("key")).toBe("");
    expect(local.size).toBe(0); // never localStorage
  });

  it("a new value replaces a copy a failed move left behind, so the next start can't bring the old one back", async () => {
    old();
    kc.broken = true;
    const s = await launch();
    expect(s.secret("key")).toBe("sk-old-key-123");
    kc.broken = false;
    s.setSecret("key", "sk-new");
    expect(s.secret("key")).toBe("sk-new");
    expect(local.has("utopia:key")).toBe(false);
    expect((await launch()).secret("key")).toBe("sk-new");
  });

  it("cut off after a new value was written and before the old copy went: the newer one stays in use", async () => {
    old();
    kc.m.set("utopia.sync", "the-new-code"); // what setSecret leaves when the app is killed right after its write
    const s = await launch();
    expect(s.secret("sync")).toBe("the-new-code");
    expect(kc.m.get("utopia.sync")).toBe("the-new-code");
    expect(local.size).toBe(0);
    expect(kc.m.get("utopia.sync.other")).toBe(OLD["utopia:sync"]); // set aside in the protected store, not lost
    await s.dropSecret("sync").catch(() => undefined);
    expect(await s.secretStays("sync")).toBe(false); // erasing takes that too
  });

  it("cut off in the middle of removing a key: it stays removed", async () => {
    old();
    kc.m.set("utopia.key", "");
    expect((await launch()).secret("key")).toBe("");
    expect(local.has("utopia:key")).toBe(false);
    expect(kc.m.has("utopia.key.other")).toBe(false);
  });

  it("cut off between the move's write and its delete: the next start finishes", async () => {
    old();
    Object.entries(KC).forEach(([k, v]) => kc.m.set(k, v));
    expect((await launch()).secret("key")).toBe("sk-old-key-123");
    expect(local.size).toBe(0);
  });

  it("a new value that can't be read back keeps the old copy; the next start takes the new one", async () => {
    old();
    kc.broken = true;
    const s = await launch(), { onSaveFailed } = await import("@utopia/sync/storage"), seen: unknown[] = [];
    onSaveFailed((e) => seen.push(e));
    s.secret("key");
    kc.broken = false;
    kc.shuts = true;
    s.setSecret("key", "sk-new");
    expect(local.get("utopia:key")).toBe("sk-old-key-123");
    expect(seen.length).toBe(1);
    kc.shuts = kc.locked = false;
    expect((await launch()).secret("key")).toBe("sk-new");
    expect(local.has("utopia:key")).toBe(false);
  });

  it("a move that read back something else: the old copy stays the true one", async () => {
    old();
    kc.garbles = true;
    expect((await launch()).secret("key")).toBe("sk-old-key-123");
    expect(local.get("utopia:key")).toBe("sk-old-key-123");
    kc.garbles = false;
    expect((await launch()).secret("key")).toBe("sk-old-key-123");
    expect(kc.m.get("utopia.key")).toBe("sk-old-key-123");
    expect(local.size).toBe(0);
  });

  it.each(["refused", "read back wrong"])("after a move that read back wrong, a save that is %s doesn't make the wrong value the true one", async (how) => {
    old();
    kc.garbles = true;
    const s = await launch();
    s.secret("key");
    kc.garbles = how === "read back wrong";
    kc.broken = how === "refused";
    s.setSecret("key", "sk-new");
    kc.garbles = kc.broken = false;
    expect((await launch()).secret("key")).toBe("sk-old-key-123");
    expect(kc.m.get("utopia.key")).toBe("sk-old-key-123");
  });

  it("a protected store that says no for good: the key goes on working, at every start and after a change", async () => {
    old();
    kc.broken = true;
    for (let i = 0; i < 3; i++) {
      const s = await launch();
      expect(s.secret("sync", true)).toBe(OLD["utopia:sync"]);
      s.setSecret("sync", "another");
      expect(s.secret("sync")).toBe(OLD["utopia:sync"]);
      kc.front.forEach((f) => f("active"));
    }
    const { "utopia:log": log, ...kept } = Object.fromEntries(local);
    expect(kept).toEqual(OLD);
    expect((JSON.parse(log!) as { kind: string }[]).map((e) => e.kind)).toEqual(["save", "save", "save"]); // each change that wasn't stored is noted as a save that failed
  });

  it("a move that failed is tried again when the app comes to the front, without a new start", async () => {
    old();
    kc.locked = true;
    const s = await launch();
    expect(s.secret("key")).toBe("sk-old-key-123");
    kc.locked = false;
    kc.front.forEach((f) => f("background"));
    expect(local.size).toBe(3);
    kc.front.forEach((f) => f("active"));
    expect(local.size).toBe(0);
    expect(Object.fromEntries(kc.m)).toEqual(KC);
  });

  it("a failed save reaches the banner; a locked phone reads a blank and tries again later", async () => {
    const s = await launch(), { onSaveFailed } = await import("@utopia/sync/storage"), seen: unknown[] = [];
    onSaveFailed((e) => seen.push(e));
    kc.broken = true;
    s.setSecret("key", "sk-new");
    expect(String(seen[0])).toMatch(/Could not write/);
    expect(s.secret("key")).toBe("");
    kc.broken = false;
    s.setSecret("key", "sk-new");
    const t = await launch();
    kc.locked = true;
    expect(t.secret("key")).toBe("");
    kc.locked = false;
    expect(t.secret("key")).toBe("sk-new");
  });

  it("a locked app's key (T6) sits under its own name, read fresh each time so relock leaves no copy in memory", async () => {
    const s = await launch();
    s.setSecret("lock.habits", "ab".repeat(32));
    expect(kc.m.get("utopia.lock.habits")).toBe("ab".repeat(32));
    kc.m.set("utopia.lock.habits", "cd".repeat(32)); // as if another start wrote it: no cached copy answers
    expect(s.secret("lock.habits")).toBe("cd".repeat(32));
    s.setSecret("lock.habits", "");
    expect(s.secret("lock.habits")).toBe("");
    expect([...local.keys()].some((k) => k.includes("lock"))).toBe(false);
  });
});

describe("the web without sealed storage: old plain copies are read, nothing new is written", () => {
  it("reads utopia:key, utopia:sync and utopia:dav, and keeps a new value in memory only", async () => {
    const s = await import("@utopia/net/secrets.web");
    old();
    expect(s.secret("key")).toBe("sk-old-key-123");
    expect(s.secret("dav")).toBe(OLD["utopia:dav"]);
    s.setSecret("sync", "x");
    expect(s.secret("sync")).toBe("x");
    expect(local.get("utopia:sync")).not.toBe("x"); // never plain
    s.setSecret("sync", "");
    expect(s.secret("sync")).toBe("");
    expect(local.has("utopia:sync")).toBe(false); // removing clears the old copy too
    expect(kc.m.size).toBe(0);
  });
});

describe("never in a snapshot or the sync folder", () => {
  const memory = (): Store & { files: Record<string, string> } => {
    const files: Record<string, string> = {};
    return { files, name: "mem", list: async () => Object.keys(files), read: async (n) => files[n] ?? null, write: async (n, t) => void (files[n] = t), readBytes: async () => null, writeBytes: async () => {}, remove: async (n) => void delete files[n], url: async (n) => `mem:${n}` };
  };
  const notes = parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")));
  const SECRETS = ["sk-old-key-123", "old-sync-code", "old-dav-pass", "new-sync-code", "sk-new-key"];

  it.each(["phone", "web"])("%s", async (where) => {
    vi.resetModules();
    if (where === "phone") vi.doMock("@utopia/net/secrets", () => vi.importActual(native)); // device.ts would get secrets.web.ts here
    else vi.doUnmock("@utopia/net/secrets");
    old();
    local.set("utopia:data:notes", JSON.stringify({ pages: [{ id: "1", title: "Hi" }] }));
    const { library } = await import("@utopia/device/device"), { syncFolder } = await import("./folderRound"), { secret } = await import("@utopia/net/secrets");
    library.install(notes);
    expect(library.key()).toBe("sk-old-key-123");
    expect(library.syncConfig()).toEqual({ relay: "http://relay.test", code: "old-sync-code" });
    expect(JSON.parse(secret("dav")).pass).toBe("old-dav-pass");
    const before = JSON.stringify(library.snapshot());
    library.setSync({ relay: "http://relay.test", code: "new-sync-code" });
    library.setKey(" sk-new-key ");
    expect(library.key()).toBe("sk-new-key");
    expect(library.syncConfig()?.code).toBe("new-sync-code");
    const snap = library.snapshot(), folder = memory();
    expect(snap.data.notes).toBeTruthy();
    await syncFolder(folder, snap, null);
    expect(Object.keys(folder.files).length).toBeGreaterThan(1);
    for (const text of [before, JSON.stringify(snap), ...Object.values(folder.files)]) SECRETS.forEach((v) => expect(text).not.toContain(v));
    const stored = [...local.values()].join("\n");
    if (where === "phone") SECRETS.forEach((v) => expect(stored).not.toContain(v)); // only the Keychain holds them
    else expect(stored).not.toContain("sk-new-key"); // the web without sealed storage: this session only, never plain
  });
});
