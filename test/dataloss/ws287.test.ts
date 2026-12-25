// WS-apps-gone: 2.8.8 took every id beginning with "ws-" for a workspace's hidden list, though 2.8.7 shipped templates named so. Data from the released 2.8.7 library, then this version.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { library287 } from "../support/library287";
import * as v287 from "../fixtures/v287/sync.mjs";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

type Dev = { disk: Map<string, string>; keys: Map<string, string>; lib: any };
let cur: Dev;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async () => "" };
let folderOn = false;
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => (folderOn ? folder : null) }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.disk.get(k) ?? null, setItem: (k: string, v: string) => void cur.disk.set(k, String(v)), removeItem: (k: string) => void cur.disk.delete(k), key: (i: number) => [...cur.disk.keys()][i] ?? null, get length() { return cur.disk.size; } } });

let old: Awaited<ReturnType<typeof library287>>, relay = "", server: { close(): void } | undefined, now: any;
const boot: Dev = { disk: new Map(), keys: new Map(), lib: null };
beforeAll(async () => {
  cur = boot;
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-287-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  old = await library287("a", "b");
  now = { ...(await import("@utopia/device/device")), ...(await import("@utopia/device/shareDoor")), rounds: await import("@utopia/device/shareRounds"), move: await import("@utopia/device/shareMove"), home: await import("@utopia/device/home"), search: await import("@utopia/runtime/search"), asks: await import("@utopia/device/asks"), applock: await import("@utopia/sync/applock"), backup: await import("@utopia/device/backup") };
  for (const l of [...old.libs, now]) l.library.syncSoon = () => undefined;
}, 120_000);
afterAll(() => { server?.close(); old?.done(); });

const on = (d: Dev) => { cur = d; d.lib.applock.relock(); return d.lib.library; };
const TPL = JSON.parse(readFileSync("templates/workspace/ws-date-title.utopia.json", "utf8")), day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const names = (d: Dev, id: string) => ((on(d).data(id)?.records ?? []) as { name: string }[]).map((r) => r.name).sort();
const put = (d: Dev, id: string, ...all: string[]) => void on(d).save(id, { ...on(d).data(id), records: all.map((name) => ({ id: name, name, date: day(1) })) });
const go = async (d: Dev) => { on(d); if (d.lib === now) await now.rounds.everyShare(); else await d.lib.library.syncShared(d.disk.get("app")!).catch(() => undefined); };
const seen = (d: Dev, id: string) => {
  on(d); const mine = now.home.installed();
  return { home: mine.some((a: any) => a.utopia.id === id), search: now.search.buildIndex().filter((x: any) => x.appId === id).map((x: any) => x.title), soon: now.home.comingUp(mine).filter((x: any) => x.app.utopia.id === id).length, snapshot: (on(d).pinned().includes(id) || on(d).pin(id), now.home.widgetSnapshot().apps.some((x: any) => x.id === id)), link: now.asks.routeTo([id]), opens: !!on(d).get(id) };
};
const all = (id: string, name: string) => ({ home: true, search: [name], soon: 1, snapshot: true, link: `/app/${id}`, opens: true });

for (const [id, name] of [["ws-date-title", TPL.name], ["ws-my-trips", "My trips"]] as const) it(`${id}, with data from 2.8.7: Home, search, coming up, its link, a backup and back, sharing`, async () => {
  const dev = (lib: any): Dev => ({ disk: new Map([["app", id]]), keys: new Map(), lib }), [A, B] = old.libs.map(dev) as [Dev, Dev], pkg = (await import("@utopia/runtime/package")).parsePackage({ ...TPL, name, utopia: { ...TPL.utopia, id } });
  on(A).install(pkg); on(A).grant(id); put(A, id, "Dentist");
  A.lib = now; expect(seen(A, id)).toMatchObject(all(id, "Dentist"));

  on(A); const file = now.backup.backupText(), C = dev(now); on(C); now.backup.restoreBackup(now.backup.parseBackup(file), "replace"); on(C).grant(id);
  expect(names(C, id)).toEqual(["Dentist"]); expect(seen(C, id)).toMatchObject(all(id, "Dentist"));

  await on(A).share(id, relay, "Asha"); const { shareText } = await import("@utopia/runtime/session/shared"), text = shareText(on(A).shareOf(id));
  B.lib = now; await on(B).join(text, "Ben"); const m = on(B).shareOf(id).me; await go(A); await on(A).admit(id, m, "editor"); await go(B); await go(B);
  put(B, id, "Dentist", "Train"); await go(B); await go(A); expect(names(A, id)).toEqual(["Dentist", "Train"]); expect(seen(B, id).home).toBe(true);
}, 60_000);
it("shared on 2.8.7 already: after both updated and Move now it is still an app, and edits go both ways", async () => {
  const id = "ws-date-title", dev = (lib: any): Dev => ({ disk: new Map([["app", id]]), keys: new Map(), lib }), [A, B] = old.libs.map(dev) as [Dev, Dev];
  on(A).install((await import("@utopia/runtime/package")).parsePackage(TPL)); on(A).grant(id); put(A, id, "Dentist"); await on(A).share(id, relay, "Asha"); const text = v287.shared.shareText(on(A).shareOf(id));
  await on(B).join(text, "Ben"); const m = on(B).shareOf(id).me; await go(A); await on(A).admit(id, m, "editor"); await go(B); await go(B); expect(names(B, id)).toEqual(["Dentist"]); put(B, id, "Dentist", "Train");
  A.lib = now; await go(A); expect(await now.move.moveNow()).toBe(0); B.lib = now; await go(B); await go(B); await go(A);
  for (const d of [A, B]) { expect(names(d, id)).toEqual(["Dentist", "Train"]); expect(seen(d, id).home).toBe(true); }
}, 60_000);
it("a list imported under the name WS orders is an app of its own", async () => {
  const { proposeApp } = await import("@utopia/import/propose"), { isGameApp } = await import("@utopia/spec/gameEntry"), { spec } = proposeApp("Item,Qty\nTea,2", "WS orders");
  expect(spec.id).toBe("ws-orders"); expect(isGameApp(spec.id)).toBe(false); expect(isGameApp("ws-0123456789abcdef")).toBe(true);
});
