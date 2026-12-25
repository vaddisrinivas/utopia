// The lock over a relay, with and without device keys: the device that edited under the lock is gone, and the lock can still be turned off for good.
// The library and the relay are the app's own.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.doMock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => store.get(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => void (v ? store.set(`secret:${n}`, v) : store.delete(`secret:${n}`)) }));
const { library } = await import("@utopia/device/device");
const lock = await import("@utopia/sync/applock");
const { answerMatch, approveDevice, asks, turnOn } = await import("@utopia/sync/devicesync");
const { setHardware } = await import("@utopia/runtime/descriptor");
const { parsePackage } = await import("@utopia/runtime/package");
library.syncSoon = (() => undefined) as never;

let relay = "", server: { close(): void } | undefined;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-lock-")); process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  r.keepAliveTimeout = 0; // as in held-whole-way.test.ts
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server?.close());

type Row = { id: string; name: string };
const on = (d: string) => { setHardware({ name: d }); lock.relock(); store = disks.get(d) ?? disks.set(d, new Map()).get(d)!; }, cfg = () => library.syncConfig()!;
const rounds = async (...all: string[]) => { for (const d of all) { on(d); await library.syncRelay(); } };
/** Opens the app where it is locked, and reads its entries. */
const names = async (d: string) => { on(d); if (lock.isLocked("habits")) expect(await lock.unlock("habits", "Habits")).toBe(true); return (library.data("habits")!.habits as Row[]).map((r) => r.name).sort(); };
const add = async (d: string, name: string) => { await names(d); library.save("habits", { habits: [...(library.data("habits")!.habits as Row[]), { id: name, name }] }); await new Promise((r) => setTimeout(r, 4)); };
const turnOff = async (d: string) => { await names(d); expect(await library.setLock("habits", false)).toBe(true); };

/** Three devices with the lock on, edits by the one that is then gone, and the lock turned off by one that hasn't heard of them: it stays on. */
async function begin(name: string, keys: boolean) {
  const code = `lock-relay-aaaa-${name}`, [Mac, Phone, Gone] = ["Mac", "Phone", "Gone"].map((d) => d + name) as [string, string, string];
  on(Mac); library.setSync({ relay, code });
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "Run", name: "Run" }] });
  if (keys) await turnOn(cfg(), Mac, () => library.syncRelay());
  for (const d of [Phone, Gone]) {
    on(d); library.setSync({ relay, code });
    if (!keys) continue;
    await library.syncRelay().catch(() => undefined);
    on(Mac); await approveDevice(cfg(), (await asks(cfg()))[0]!.id);
    on(d); await library.syncRelay().catch(() => undefined); await answerMatch(cfg(), "yes", () => library.syncRelay());
  }
  await rounds(Mac, Phone, Gone, Mac, Phone, Gone);
  on(Mac); expect(await library.setLock("habits", true)).toBe(true);
  await rounds(Mac, Phone, Gone, Mac);
  for (const x of ["First", "New"]) { await add(Gone, x); await rounds(Gone); minute(); }
  await turnOff(Mac); await rounds(Mac, Phone, Mac, Phone);
  expect([Mac, Phone].map(shut)).toEqual([true, true]);
  minute();
  return { code, Mac, Phone, Gone };
}
const minute = () => vi.setSystemTime(Date.now() + 60_000);
const shut = (d: string) => { on(d); return lock.isLocked("habits"); };
const all = ["First", "New", "Run"];
/** The lock is off on each of them, and stays off, with every entry and no question. */
const offFor = async (words: string[], ...ds: string[]) => { for (let i = 0; i < 2; i++) { await rounds(...ds); expect(ds.map(shut)).toEqual(ds.map(() => false)); } for (const d of ds) expect([await names(d), library.conflicts().filter((x) => x.app === "habits" && !x.done)]).toEqual([[...words].sort(), []]); };
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: Date.now() }));
afterEach(() => void vi.useRealTimers());

describe("edits under the lock by a device that never comes back: turned off once more, the lock is off for good", () => {
  it.each([["", "bbbb", false], [", with device keys", "cccc", true]] as const)("over a relay%s", async (_n, name, keys) => {
    const { Mac, Phone } = await begin(name, keys);
    await turnOff(Phone); await rounds(Phone);
    await offFor(all, Mac, Phone);
  }, 120_000);
  it("the other device was away meanwhile, and the relay has put what it had in one piece since", async () => {
    const { Mac, Phone } = await begin("dddd", false), more = Array.from({ length: 52 }, (_, i) => `n${i}`);
    await turnOff(Phone); await rounds(Phone);
    for (const x of more) { await add(Phone, x); await rounds(Phone); }
    await offFor([...all, ...more], Mac, Phone);
  }, 240_000);
  it("on a new, empty relay, where the device that still has the lock comes first", async () => {
    const { Mac, Phone } = await begin("eeee", false);
    await turnOff(Phone);
    for (const d of [Mac, Phone]) { on(d); library.setSync({ relay, code: "lock-relay-aaaa-new-eeee" }); }
    await rounds(Mac, Phone);
    await offFor(all, Mac, Phone);
  }, 120_000);
  it("a device that joins later", async () => {
    const { code, Mac, Phone } = await begin("ffff", false), Late = "Late";
    await turnOff(Phone); await rounds(Phone);
    on(Late); library.setSync({ relay, code });
    await offFor(all, Late, Mac, Phone);
  }, 120_000);
  it("turned off by a device that had every edit already, it is off at once", async () => {
    const { Mac, Phone } = await begin("gggg", false);
    await turnOff(Phone); await rounds(Phone); await offFor(all, Mac, Phone);
    on(Mac); expect(await library.setLock("habits", true)).toBe(true); await rounds(Mac, Phone); minute();
    await add(Phone, "Later"); await rounds(Phone, Mac); minute();
    await turnOff(Mac); await rounds(Mac);
    await offFor([...all, "Later"], Phone, Mac);
  }, 120_000);
  it.each([["", "hhhh", 0], [", by a device whose clock was set back an hour", "iiii", 3_600_000]] as const)("locked again on purpose after that%s: it stays locked until it is turned off again", async (_n, name, back) => {
    const { Mac, Phone } = await begin(name, false);
    await turnOff(Phone); await rounds(Phone); await offFor(all, Mac, Phone); minute();
    vi.setSystemTime(Date.now() - back);
    on(Phone); expect(await library.setLock("habits", true)).toBe(true); await rounds(Phone);
    vi.setSystemTime(Date.now() + back); minute();
    for (let i = 0; i < 2; i++) { await rounds(Mac, Phone); expect([Mac, Phone].map(shut)).toEqual([true, true]); }
    expect([await names(Mac), await names(Phone)]).toEqual([all, all]); minute(); await rounds(Mac, Phone, Mac);
    await turnOff(Mac); await rounds(Mac); for (let i = 0; i < 2; i++) { await rounds(Phone, Mac); expect([Mac, Phone].map(shut)).toEqual([false, false]); }
    expect([await names(Mac), await names(Phone)]).toEqual([all, all]);
    if (!back) await offFor(all, Phone, Mac); // after the clock was back, older versions are still asked about: needless, nothing is missing
  }, 120_000);
  it("a phone put back from an image of one of them, with the same id and the lock still on, had edits of its own: the lock comes back with them", async () => {
    const { Mac, Phone } = await begin("jjjj", false), Twin = "Twinjjjj";
    disks.set(Twin, new Map(disks.get(Phone)!));
    await turnOff(Phone); await rounds(Phone); await offFor(all, Mac, Phone); minute();
    await add(Twin, "Twin"); await rounds(Twin, Mac, Phone, Twin);
    expect([Mac, Phone, Twin].map(shut)).toEqual([true, true, true]);
    for (const d of [Mac, Phone, Twin]) expect(await names(d)).toEqual([...all, "Twin"].sort());
    minute(); await rounds(Mac, Phone, Twin, Mac); await turnOff(Mac); await rounds(Mac); await offFor([...all, "Twin"], Phone, Twin, Mac);
  }, 120_000);
});
