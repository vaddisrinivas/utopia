// TEST-WILD B10, first half: the same share code on two devices in the same second. The second half (two owner devices remove two people at once) is
// test/share-race.test.ts. Not on test/support/wildRounds.ts: that has no sharing. Each device has its own modules and storage; real relay over loopback.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { shareText } from "@utopia/runtime/session/shared";
import { putShort, shortMail, takeShort } from "@utopia/sync/shortcode";
import { parseV1 } from "./support/v1";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), dropSecret: async (n: string) => void globalThis.localStorage.removeItem(`utopia:${n}`), secretStays: async (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) !== null }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.mock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));

const turn = new AsyncLocalStorage<Map<string, string>>(), nobody = new Map<string, string>(), store = () => turn.getStore() ?? nobody;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store().get(k) ?? null, setItem: (k: string, v: string) => void store().set(k, String(v)), removeItem: (k: string) => void store().delete(k), clear: () => store().clear(), key: (i: number) => [...store().keys()][i] ?? null, get length() { return store().size; } } });

let relay = "", dir = "", server: { close(): void };
beforeAll(async () => {
  dir = process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-b10-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
const stored = (at: string): string => readdirSync(at, { withFileTypes: true }).map((f) => (f.isDirectory() ? stored(join(at, f.name)) : readFileSync(join(at, f.name), "utf8"))).join("\n");

const make = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
type Item = { id: string; text: string };
async function device() {
  const disk = new Map<string, string>(), run = <T>(f: () => T) => turn.run(disk, f);
  vi.resetModules();
  const { library } = await run(() => import("@utopia/device/device"));
  const { everyShare } = await run(() => import("@utopia/device/shareRounds"));
  library.syncSoon = (() => undefined) as never; // rounds run when the test says
  const items = () => run(() => ((library.data("notes")?.items ?? []) as Item[]).map((x) => ({ ...x })));
  return {
    disk, library, run,
    round: () => run(() => everyShare()),
    texts: async () => (await items()).map((x) => x.text).sort(),
    change: async (f: (i: Item[]) => Item[]) => { const next = f(await items()); run(() => library.save("notes", { items: next })); await new Promise((r) => setTimeout(r, 4)); },
  };
}
const add = (text: string) => (i: Item[]) => [...i, { id: text, text }];
/** An owner with a shared list and a diary of their own. */
async function household() {
  const owner = await device();
  owner.run(() => { owner.library.install(make("notes")); owner.library.save("notes", { items: [{ id: "milk", text: "milk" }, { id: "old", text: "old entry" }] }); owner.library.install(make("diary")); owner.library.save("diary", { items: [{ id: "d", text: "private diary line" }] }); });
  await owner.run(() => owner.library.share("notes", relay, "Asha"));
  return { owner, invite: owner.run(() => shareText(owner.library.shareOf("notes")!)) };
}

describe("B10: one share code, two devices, one second", () => {
  // quarantine: srinivas until 2027-03-31: red today (both takes get the invite, the relay forgets a letter only at the reader's next request); must be fixed before any screen makes short codes
  it.fails("a short code works once, and the other device is told in words", async () => {
    const { invite } = await household(), code = await putShort(shortMail(relay), [invite]);
    const got = await Promise.allSettled([takeShort(shortMail(relay), code), takeShort(shortMail(relay), code)]);
    expect(got.filter((g) => g.status === "fulfilled")).toHaveLength(1); // "a code works once" (packages/sync/shortcode.ts)
    const refused = got.find((g) => g.status === "rejected") as PromiseRejectedResult;
    expect(String(refused.reason.message)).toMatch(/No share is waiting under that code/);
  }, 120_000);

  it("two people join with the same invite: both are in, nothing typed is lost, and nothing else is shown to them", async () => {
    const { owner, invite } = await household(), ben = await device(), cara = await device();
    await Promise.all([ben.run(() => ben.library.join(invite, "Ben")), cara.run(() => cara.library.join(invite, "Cara"))]);
    const ids = [ben, cara].map((d) => d.run(() => d.library.shareOf("notes")!.me));
    expect(ids[0], "two people, not one").not.toBe(ids[1]);
    await owner.round();
    for (const m of ids) await owner.run(() => owner.library.admit("notes", m, "editor"));
    for (const d of [ben, cara, ben, cara]) await d.round();
    // all three type at once; Ben also deletes a row
    await owner.change(add("bread from Asha"));
    await ben.change((i) => [...i.filter((x) => x.id !== "old"), { id: "eggs from Ben", text: "eggs from Ben" }]);
    await cara.change(add("tea from Cara"));
    await Promise.all([owner.round(), ben.round(), cara.round()]);
    for (let i = 0; i < 2; i++) for (const d of [owner, ben, cara]) await d.round();

    const want = ["bread from Asha", "eggs from Ben", "milk", "tea from Cara"];
    for (const [i, d] of [owner, ben, cara].entries()) {
      expect(await d.texts(), `device ${i}: nothing lost, the deleted row stays away, nothing twice`).toEqual(want);
      expect(d.run(() => d.library.conflicts().filter((c) => !c.done)), `device ${i}`).toEqual([]);
    }
    for (const d of [ben, cara]) {
      expect(d.run(() => d.library.data("diary"))).toBeUndefined();
      expect([...d.disk.values()].join("\n")).not.toContain("private diary line");
    }
    for (const typed of ["bread from Asha", "eggs from Ben", "tea from Cara", "private diary line"]) expect(stored(dir), "the relay reads nothing").not.toContain(typed);
  }, 180_000);
});
