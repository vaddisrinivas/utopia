// The v2.5.0 audit's data-safety bugs (docs/maintainer/data-loss-tests.md): a locked app's key survives remove and restore; a lock turns off only after the plain data is
// stored and read back; no destructive step runs unless its recovery copy was durably written; "Stop publishing" keeps its key until the relay confirms.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { disk, fresh, secrets } from "./env";
import { parsePackage } from "@utopia/runtime/package";

// A phone: the device check passes, and keys live in the Keychain (secrets, from env.ts).
vi.doMock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...({ Platform: { OS: "ios" }, Alert: {}, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: {}, Share: {} }) }));
vi.doMock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {} }));
const hold = vi.hoisted(() => ({ url: "https://relay.example.test" }));
vi.doMock("@utopia/runtime/connectors", async (orig) => ({ ...(await orig<typeof import("@utopia/runtime/connectors")>()), myRelay: () => hold.url, pinCreds: () => undefined }));
const { library } = await import("@utopia/device/device");
const { onSaveFailed } = await import("@utopia/net/failed");
const { isLocked, relock, unlock } = await import("@utopia/sync/applock");
const { removeApp, resetData } = await import("@utopia/device/undo");
const { isPublished, revoke, setFormat, stateOf } = await import("@utopia/sync/publish");
library.syncSoon = (() => undefined) as never;
const app = () => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const MINE = { habits: [{ id: "a", name: "Run" }] };
const lockIt = async () => { await library.setLock("habits", true); relock(); };
beforeEach(() => { fresh(); library.install(app()); library.save("habits", MINE); });
/** A full disk: every write fails until the returned function is called (or the test ends). */
const set = localStorage.setItem;
afterEach(() => void (localStorage.setItem = set));
const full = () => {
  localStorage.setItem = () => { throw Object.assign(new Error("The quota has been exceeded"), { name: "QuotaExceededError" }); };
  return () => void (localStorage.setItem = set);
};

describe("1. a locked app removed, then restored, still unlocks", () => {
  it("Recently removed brings back the key; no key sits in the clear in storage", async () => {
    await lockIt();
    library.remove("habits");
    const keys = [...secrets.values()].filter((v) => /^[0-9a-f]{64}$/.test(v));
    expect(keys.length).toBeGreaterThan(0);
    expect([...disk.store.values()].some((v) => keys.some((k) => v.includes(k)))).toBe(false);
    library.untrash(library.trash()[0].at);
    expect(isLocked("habits")).toBe(true);
    expect(await unlock("habits")).toBe(true);
    expect(library.data("habits")).toEqual(MINE);
  });
  it("Undo brings back the key too", async () => {
    await lockIt();
    removeApp("habits")();
    expect(await unlock("habits")).toBe(true);
    expect(library.data("habits")).toEqual(MINE);
  });
});

describe("2. turning a lock off during a storage failure", () => {
  it("keeps the key and the lock, throws, and the data still opens; with a healthy disk it works", async () => {
    await lockIt();
    const ok = full();
    await expect(library.setLock("habits", false)).rejects.toThrow(/lock stays on/);
    ok();
    expect(isLocked("habits")).toBe(true);
    expect(await unlock("habits")).toBe(true);
    expect(library.data("habits")).toEqual(MINE);
    expect(await library.setLock("habits", false)).toBe(true);
    expect(isLocked("habits")).toBe(false);
    expect(library.data("habits")).toEqual(MINE);
  });
});

describe("3. no destructive step without a verified recovery copy", () => {
  it("remove: when the trash copy can't be saved the app, its data and its key stay", async () => {
    await lockIt();
    const ok = full();
    expect(() => library.remove("habits")).toThrow(/wasn't removed/);
    ok();
    expect(library.get("habits")).not.toBeNull();
    expect(library.trash()).toEqual([]);
    expect(await unlock("habits")).toBe(true);
    expect(library.data("habits")).toEqual(MINE);
  });
  it("reset data: when History can't be saved the data stays", () => {
    const ok = full();
    expect(() => resetData("habits")).toThrow(/nothing was changed/);
    ok();
    expect(library.data("habits")).toEqual(MINE);
  });
  it("restore from History: when the copy of what it replaces can't be kept, nothing is replaced", () => {
    library.keep("habits", "t");
    library.save("habits", { habits: [] });
    const ok = full();
    expect(() => library.restore("habits", library.history("habits")[0].at)).toThrow(/nothing was changed/);
    ok();
    expect(library.data("habits")).toEqual({ habits: [] });
  });
  it("a sync that drops an app (removed on another device) keeps it when the recovery copy fails, and says so", () => {
    const said = vi.fn(), off = onSaveFailed(said), ok = full();
    library.apply({ ...library.snapshot(), order: [], apps: {}, data: {} }); // does not throw: the rest of the sync goes on
    ok();
    off();
    expect(said).toHaveBeenCalled();
    expect(library.ids()).toContain("habits");
    expect(library.get("habits")).not.toBeNull();
    expect(library.data("habits")).toEqual(MINE);
  });
});

describe("4. Stop publishing stays public until the relay confirms", () => {
  const answer = (f: () => Response) => (async () => f()) as unknown as typeof fetch;
  const published = async () => { await setFormat("habits", "habits", "page", true, answer(() => new Response("{}", { status: 200 }))); };
  for (const [name, f] of [["a network failure", () => { throw new Error("offline"); }], ["a 403", () => new Response("{}", { status: 403 })], ["a 500", () => new Response("{}", { status: 500 })]] as const) {
    it(`${name}: the key and the published state are kept, it throws, and a retry that is confirmed takes it down`, async () => {
      await published();
      const s = stateOf("habits", "habits");
      await expect(revoke("habits", "habits", answer(f))).rejects.toThrow(/Still public/);
      await expect(setFormat("habits", "habits", "page", false, answer(f))).rejects.toThrow(/Still public/);
      expect(stateOf("habits", "habits")).toEqual(s);
      expect(isPublished("habits", "habits")).toBe(true);
      await revoke("habits", "habits", answer(() => new Response("{}", { status: 200 })));
      expect(stateOf("habits", "habits")).toBeNull();
    });
  }
  it("a 404 (already gone) confirms the deletion", async () => {
    await published();
    await revoke("habits", "habits", answer(() => new Response("{}", { status: 404 })));
    expect(stateOf("habits", "habits")).toBeNull();
  });
});

describe("4. the relay lets a browser revoke (CORS preflight)", () => {
  let server: { close(): void }, base = "";
  beforeAll(async () => {
    process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-cors-"));
    // @ts-expect-error tsx-only script path
    const { relay } = await import("../../scripts/relay.mts");
    await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
    server = relay;
    base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
  });
  afterAll(() => server.close());
  it("allows DELETE and the x-pub-key header", async () => {
    const o = await fetch(`${base}/p/${"a".repeat(32)}`, { method: "OPTIONS", headers: { origin: "https://app.example.test", "access-control-request-method": "DELETE", "access-control-request-headers": "x-pub-key" } });
    expect(o.status).toBe(204);
    expect(o.headers.get("access-control-allow-methods")).toContain("DELETE");
    expect(o.headers.get("access-control-allow-headers")).toContain("x-pub-key");
  });
});
