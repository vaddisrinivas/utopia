// Sync you can see: the four states (device, uploaded, waiting, conflicted), plain errors, pending counts, and diagnostics with nothing secret in them.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { changes, note, plain, report, sizeText, stateOf, waiting, type Diag } from "@utopia/sync/syncStatus";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
let disk = new Map<string, string>(), keychain = new Map<string, string>(), relayUp = true;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => keychain.get(n) ?? "", setSecret: (n: string, v: string) => void keychain.set(n, v) }));
const relay = new Map<string, { rev: number; blob: string }>();
vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
  if (!relayUp) throw new TypeError("Failed to fetch");
  if (url.endsWith("/health")) return { ok: true, status: 200 };
  const id = url.split("/s/")[1].split("?")[0], had = relay.get(id);
  if (init?.method !== "PUT") return { ok: true, status: 200, json: async () => had ?? { rev: 0 } };
  const { rev, blob } = JSON.parse(init.body!);
  if ((had?.rev ?? 0) !== rev) return { ok: false, status: 409 };
  relay.set(id, { rev: rev + 1, blob });
  return { ok: true, status: 200, json: async () => ({ rev: rev + 1 }) };
});
const { library } = await import("@utopia/device/device");

const NOW = 1e12, MIN = 6e4;
describe("the state, from facts", () => {
  const f = { on: true, pending: 0, conflicts: 0, diag: { ok: NOW - MIN } as Diag, now: NOW };
  it("sync off: saved on this device", () => expect(stateOf({ ...f, on: false, diag: {} }).state).toBe("device"));
  it("changes not sent yet: saved on this device", () => expect(stateOf({ ...f, pending: 3 }).state).toBe("device"));
  it("nothing pending and the last round worked: uploaded", () => expect(stateOf(f).state).toBe("uploaded"));
  it("never synced: not uploaded yet", () => expect(stateOf({ ...f, diag: {} }).state).toBe("device"));
  it("the last round failed: waiting, with why", () => expect(stateOf({ ...f, diag: { ok: NOW - 9 * MIN, err: { at: NOW - MIN, why: "offline", msg: "x" } } })).toEqual({ state: "waiting", why: "offline" }));
  it("a success after a failure clears it", () => expect(stateOf({ ...f, diag: { ok: NOW, err: { at: NOW - MIN, why: "limit", msg: "x" } } }).state).toBe("uploaded"));
  it("a clock set back since the last good round: a failure still shows, and an edit held back under it doesn't stay for ever", () => {
    expect(stateOf({ ...f, diag: { ok: NOW + 9 * 864e5, err: { at: NOW - MIN, why: "offline", msg: "x" } } })).toEqual({ state: "waiting", why: "offline" });
    expect(stateOf({ ...f, diag: { ok: NOW, held: NOW + 9 * 864e5 } }).state).toBe("uploaded");
  });
  it("an edit held back for a clock: waiting for a day", () => {
    expect(stateOf({ ...f, diag: { ok: NOW, held: NOW - MIN } })).toEqual({ state: "waiting", why: "held" });
    expect(stateOf({ ...f, diag: { ok: NOW, held: NOW - 2 * 864e5 } }).state).toBe("uploaded");
  });
  it("a conflict wins over everything", () => expect(stateOf({ ...f, conflicts: 2, diag: { err: { at: NOW, why: "offline", msg: "" } } }).state).toBe("conflicted"));
  it("a closed share is not a sync failure", () => expect(stateOf({ ...f, diag: { ok: NOW - 9 * MIN, err: { at: NOW, why: "closed", msg: "" } } }).state).toBe("uploaded"));
  it("a device off its own person's list is one, unlike a closed share", () => expect(stateOf({ ...f, diag: { ok: NOW - 9 * MIN, err: { at: NOW, why: "stopped", msg: "" } } as Diag })).toEqual({ state: "waiting", why: "stopped" }));
});

describe("errors in plain words", () => {
  it.each([
    ["Failed to fetch", "offline"], ["took too long", "offline"], ["Sync relay said 413", "limit"], ["Sync relay said 429", "pause"],
    ["Sync relay said 503", "offline"], ["That blob was written by a newer Utopia: update this device", "format"], ["This share was closed, or you were removed from it", "closed"], ["weird", "other"],
    ["This device was removed from your devices. Your data stays here; to sync again, join with the recovery key or ask for a new approval", "stopped"],
  ])("%s → %s", (m, why) => expect(plain(new Error(m)).why).toBe(why));
  it("never carries an address or a long id", () => expect(plain(new Error("boom at https://relay.example.test/s/0123456789abcdef0123456789abcdef x")).msg).not.toMatch(/https|0123456789abcdef/));
});

describe("pending changes", () => {
  const base = { apps: { a: { n: 1 } }, data: { a: { items: [{ id: "1", t: "x" }] } } };
  it("zero when the same", () => expect(changes(base, base)).toBe(0));
  it("counts an edit, an addition and a removal", () => {
    expect(changes({ ...base, data: { a: { items: [{ id: "1", t: "y" }] } } }, base)).toBe(1);
    expect(changes({ ...base, data: { a: { items: [{ id: "1", t: "x" }, { id: "2", t: "z" }] } } }, base)).toBeGreaterThan(0);
    expect(changes({ ...base, data: { a: { items: [] } } }, base)).toBeGreaterThan(0);
  });
});

describe("diagnostics hold no secrets and no data", () => {
  it("a report says states and counts only", () => {
    const text = report({ state: "waiting", why: "offline", on: true, route: "relay", pending: 4, conflicts: 1, apps: 3, now: NOW, diag: { ok: NOW - 5 * MIN, err: { at: NOW - MIN, why: "offline", msg: "Can't reach the relay" }, probe: { at: NOW, up: false, ms: 5000 } } });
    expect(text).toContain("state: waiting (offline)");
    expect(text).toContain("pending changes: 4");
    expect(text).toContain("last success: 5 min ago");
    expect(text).toContain("relay reachable: no");
  });
});

describe("on a device", () => {
  const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
  beforeEach(() => { disk = new Map(); keychain = new Map(); relay.clear(); relayUp = true; });

  it("sync off: saved on this device; with a relay: uploaded after a round, waiting offline, uploaded again", async () => {
    library.install(habits);
    library.save("habits", { habits: [{ id: "a", name: "Run" }] });
    expect(library.dataStates().all.state).toBe("device");
    library.setSync({ relay: "http://relay.test", code: library.vaultCode() });
    await library.sync();
    expect(library.dataState("habits")).toMatchObject({ state: "uploaded", pending: 0 });
    library.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] });
    expect(library.dataState("habits")).toMatchObject({ state: "device" });
    expect(library.dataState("habits").pending).toBeGreaterThan(0);
    relayUp = false;
    await expect(library.sync()).rejects.toThrow();
    const w = library.dataState("habits");
    expect(w).toMatchObject({ state: "waiting", why: "offline" });
    expect(await library.probe()).toMatchObject({ up: false });
    relayUp = true;
    expect(await library.probe()).toMatchObject({ up: true });
    await library.sync();
    expect(library.dataState("habits")).toMatchObject({ state: "uploaded", pending: 0 });
  });

  it("a settled conflict no longer counts: Home said Conflicted and there was nothing to settle", () => {
    library.install(habits);
    const c = { id: "c1", app: "habits", path: "habits/a/name", keep: "Run", other: "Walk", at: 1 }, at = (found: object[]) => library.dataState("habits", { snap: {}, base: {}, found } as never);
    expect(at([c])).toMatchObject({ state: "conflicted", conflicts: 1 });
    expect(at([{ ...c, done: { at: 2, pick: "keep" } }])).toMatchObject({ state: "device", conflicts: 0 });
  });

  it("the stored diagnostics never hold the code, the relay address or an app's data", async () => {
    library.install(habits);
    library.save("habits", { habits: [{ id: "a", name: "SecretHabitName" }] });
    const code = library.vaultCode();
    library.setSync({ relay: "http://relay.test", code });
    relayUp = false;
    await library.sync().catch(() => undefined);
    note({ held: true });
    const stored = disk.get("utopia:syncDiag")!;
    expect(stored).not.toContain(code);
    expect(stored).not.toContain("relay.test");
    expect(stored).not.toContain("SecretHabitName");
  });
});

describe("reading the status writes nothing", () => {
  it("a fresh install's status line makes no sync code (an iPhone without the Keychain said \"Couldn't save\")", () => {
    keychain.clear();
    library.dataStates();
    library.dataState("habits");
    expect(keychain.has("sync")).toBe(false);
    library.snapshot(); // no vault to seal any more (the secrets decision (ADR 0108)): a snapshot makes no code either
    expect(keychain.has("sync")).toBe(false);
  });
});

describe("APPFIX5: counters tell one truth", () => {
  it("pending is zero when sync is off", () => {
    expect(waiting(false, 3990)).toBe(0);
    expect(waiting(true, 8)).toBe(8);
  });
  it("one size format: KB, MB, GB, same scale everywhere", () => {
    expect(sizeText(100)).toBe("1 KB");
    expect(sizeText(2.5 * 1048576)).toBe("2.5 MB");
    expect(sizeText(10.7 * 1073741824)).toBe("10.7 GB");
  });
  it("shell shows the same size helper and sync gate; every app version has release notes", async () => {
    for (const f of ["storage", "collection"]) expect(readFileSync(`src/shell/sys/${f}.ts`, "utf8")).toContain("sizeText");
    expect(readFileSync("src/shell/sys/sync.ts", "utf8")).toContain("waiting(on, all.pending)");
    const v = JSON.parse(readFileSync("app.json", "utf8")).expo.version as string;
    const { whatsNew } = await import("@utopia/device/whatsnew");
    expect(whatsNew(v).release).toBe(v);
  });
});
