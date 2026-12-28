// A stranger's invite to an app this device already has under the same id: nothing changes and nothing is sent before the yes; after it, yours is beside it, and you can leave. Loopback relay.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { openDelta } from "@utopia/runtime/session/deltas";
import { dh, shareText, space } from "@utopia/runtime/session/shared";
import { open } from "@utopia/runtime/session/sync";
import { shaHex } from "@utopia/util/hash";
import { takeRules } from "@utopia/net/manage";
import { rulesChanged } from "@utopia/net/rules";
import { keygen, sign } from "@utopia/spec/sign";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), dropSecret: async (n: string) => void globalThis.localStorage.removeItem(`utopia:${n}`), secretStays: async (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) !== null }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.mock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
const disks = new Map<string, Map<string, string>>();
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never the next device's.
const turn = new AsyncLocalStorage<Map<string, string>>(), nobody = new Map<string, string>(), store = () => turn.getStore() ?? nobody;
const on = (d: string) => { const mine = disks.get(d) ?? disks.set(d, new Map()).get(d)!; turn.enterWith(mine); rulesChanged(); return mine; };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store().get(k) ?? null, setItem: (k: string, v: string) => void store().set(k, String(v)), removeItem: (k: string) => void store().delete(k), clear: () => store().clear(), key: (i: number) => [...store().keys()][i] ?? null, get length() { return store().size; } } });
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
const { library } = await import("@utopia/device/device");
const ws = await import("@utopia/device/workspace");
const team = await import("@utopia/device/workspaceShare");
const { everyShare } = await import("@utopia/device/shareRounds");
library.syncSoon = (() => undefined) as never; // rounds happen when a test asks for one

const make = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const put = (id: string, ...text: string[]) => { if (!library.get(id)) library.install(make(id)); library.save(id, { items: text.map((t, i) => ({ id: `${id}${i}`, text: t })) }); };
const texts = (id: string) => ((library.data(id) as { items: { text: string }[] } | undefined)?.items ?? []).map((x) => x.text).sort();
const told = () => library.inbox().map((x) => `${x.title}. ${x.body}`);
const lost = () => told().filter((x) => /the others don't have/.test(x)), asked = () => library.conflicts().filter((c) => !c.done);

let relay = "", n = 0, server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-dev-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

const { setHardware } = await import("@utopia/runtime/descriptor");
const { followCode, agree, askOf } = await import("@utopia/device/asks");
const go = async (d: string) => { on(d); await everyShare(); };
const disk = (d: string) => [...disks.get(d)!.values()].join("\n");

describe("a stranger's invite to an app you already have", () => {
  it("asks first; yours is kept as a copy and never sent; leaving works", async () => {
    on("them"); put("notes", "theirs"); await library.share("notes", relay, "Sam"); const text = shareText(library.shareOf("notes")!);
    on("me"); put("notes", "zebrafish77", "photo:data:image/png;base64,walrus88");
    const before = disk("me");
    const got = await followCode("share", text);
    expect(got.ids).toEqual([]); expect(got.ask && askOf(got.ask).title).toBe("You already have this app");
    expect(disk("me"), "nothing changed before the yes").toBe(before);
    await go("them"); expect(library.shareAsks("notes")).toEqual({}); // nothing reached them
    on("me"); setHardware({ name: "Ben's phone", model: "Pixel 9" }); await agree(got.ask!); setHardware({}); // the question must not say nothing of yours is sent: the kind of device is
    expect(askOf(got.ask!).lines.map((l) => l.text).join()).not.toMatch(/Nothing of yours/);
    expect(texts("notes-2")).toEqual(["photo:data:image/png;base64,walrus88", "zebrafish77"]);
    expect(texts("notes")).toEqual(["theirs"]);
    const me = library.shareOf("notes")!.me;
    await go("them"); expect(library.shareAsks("notes")[me]?.name, "the sharer sees the kind of device, not its own name").toBe("Pixel 9");
    expect(disk("them")).not.toMatch(/Ben's phone/);
    await library.admit("notes", me, "editor"); await go("me"); await go("me"); await go("them");
    expect(disk("them")).not.toMatch(/zebrafish77|walrus88/);
    on("me"); await library.leave("notes"); expect(library.shareOf("notes")).toBeNull();
    expect(texts("notes-2")).toContain("zebrafish77");
    await go("them"); await go("them");
    expect(Object.keys(library.sharedBase("notes").members ?? {}), "off their list").not.toContain(me);
    expect(library.shareAsks("notes")).toEqual({});
    expect(disk("them")).not.toMatch(/zebrafish77|walrus88/);
    console.log("LEFT WITH THEM:", disk("them").includes(me), disk("them").includes("\"Ben\""), JSON.stringify(library.inbox().map((x) => x.title)));
  });
});
