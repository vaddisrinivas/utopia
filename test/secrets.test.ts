// Secrets (AI key, sync code, WebDAV login): the Keychain / Keystore on phones, moved out of localStorage once; never in a snapshot or the sync folder.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { parsePackage } from "@utopia/runtime/package";

const kc = vi.hoisted(() => ({ m: new Map<string, string>(), broken: false, drops: false, locked: false, opts: [] as unknown[] }));
vi.mock("expo-secure-store", () => {
  const key = (k: string, o: unknown) => {
    if (!/^[\w.-]+$/.test(k)) throw new Error(`Invalid key provided to SecureStore: ${k}`); // as the real one
    kc.opts.push(o);
  };
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItem: (k: string, o: unknown) => (key(k, o), kc.locked ? (() => { throw new Error("User interaction is not allowed."); })() : (kc.m.get(k) ?? null)),
    setItem: (k: string, v: string, o: unknown) => {
      key(k, o);
      if (kc.broken) throw new Error("Could not write the value to SecureStore");
      if (!kc.drops) kc.m.set(k, v);
    },
  };
});
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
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
  kc.broken = kc.drops = kc.locked = false;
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
