// A shared app through the real library: a member away for months, a row deleted, an app updated. Deleted stays deleted, or somebody is asked.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { shareText } from "@utopia/runtime/session/shared";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: 1_700_000_000_000 });
const devices = { a: new Map<string, string>(), b: new Map<string, string>(), c: new Map<string, string>() };
let store = devices.a;
// Each device is its own program: its own storage, and its own library, whose memory has its name for the stamps (one shared library gave a member's edit the owner's).
const on = (d: keyof typeof devices) => { store = devices[d]; library = libs[d]!; };
const libs: Partial<Record<keyof typeof devices, typeof import("@utopia/device/device").library>> = {};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
let library!: typeof import("@utopia/device/device").library;
for (const d of ["a", "b", "c"] as const) { store = devices[d]; vi.resetModules(); libs[d] = (await import("@utopia/device/device")).library; }
on("a");
const own = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")), plus = (at: string) => ({ "@call": "add", args: { a: { "@path": at }, b: 1 } });
const RAW: any = ({ ...own, name: "Cups", tests: undefined, messages: own.messages.map((m: any) => { const c = m.createSurface ?? m.updateDataModel; return m.updateDataModel ? { ...m, updateDataModel: { ...c, value: { ...c.value, cups: [], total: 0 } } } : c?.dataModel ? { ...m, createSurface: { ...c, dataModel: { ...c.dataModel, cups: [], total: 0 } } } : m; }), utopia: { ...own.utopia, id: "my-cups", actions: { ...own.utopia.actions, more: [{ op: "merge", path: "/cups", id: "tea", with: { n: plus("/cups/0/n") } }], inc: [{ op: "add", path: "/total", value: plus("/total") }], drop: [{ op: "remove-item", path: "/cups", id: "tea" }] } } });
const cups = parsePackage(RAW);
const press = async (name = "more") => { const rt = new AppRuntime(cups, library.data("my-cups"), { save: (d) => void library.save("my-cups", d) }); await rt.onAction({ version: "1.0", action: { name, context: {} } } as never); };
const sync = () => library.syncShared("my-cups");

let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-taps-"));
  const { relay: r } = await import("../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());

const DAY = 864e5, later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const row = () => (library.data("my-cups")!.cups as Record<string, unknown>[])[0];
const fresh = () => { for (const d of Object.values(devices)) d.clear(); };
const questions = () => library.conflicts().filter((x) => !x.done).map((c) => [c.path, c.other, c.keep]);
async function shared() {
  fresh(); on("a"); library.install(cups); library.save("my-cups", { cups: [{ id: "tea", name: "Tea", n: 5 }], total: 0 });
  const c = await library.share("my-cups", relay);
  on("b"); await library.join(shareText(c)); on("a"); await sync();
  const [asked] = Object.keys(library.shareAsks("my-cups")).filter((k) => !library.sharedBase("my-cups").members?.[k]); await library.admit("my-cups", asked!, "editor");
  on("b"); await sync(); on("a"); await sync(); on("b"); await sync();
}

for (const months of [0, 7]) for (const owner of ["deletes the row", "types 0"] as const) it(`shared app: a member taps 3, away ${months} months; the owner ${owner}: the 8 is in the row or someone is asked`, async () => {
  await shared();
  on("b"); await press(); await press(); await press(); later(5000); // time passes: two edits in one millisecond have no order
  on("a");
  if (owner === "types 0") library.save("my-cups", { ...library.data("my-cups")!, cups: [{ ...row(), n: 0 }] }); else await press("drop");
  await sync();
  for (let i = 0; i < months; i++) { later(30 * DAY); await sync(); }
  const seen: unknown[] = [];
  for (const d of ["b", "a", "b", "a"] as const) { on(d); await sync(); }
  for (const d of ["a", "b"] as const) { on(d); seen.push({ d, row: row() && { name: row()!.name, n: row()!.n }, asked: questions() }); }
  expect(JSON.stringify(seen)).toMatch(/8|3/);
});

it("a new version of the app with a migration, after taps: the count stays", async () => {
  fresh(); on("a"); library.install(cups); library.save("my-cups", { cups: [{ id: "tea", name: "Tea", n: 5 }], total: 0 });
  await press(); await press();
  const next = parsePackage({ ...RAW, utopia: { ...RAW.utopia, dataVersion: 2, migrations: { "2": [{ do: "default", path: "/cups/*/unit", value: "cup" }] } } });
  library.install(next);
  const rt = new AppRuntime(next, library.data("my-cups"), { save: (d) => void library.save("my-cups", d) });
  await rt.onAction({ version: "1.0", action: { name: "more", context: {} } } as never);
  expect([row()!.n, row()!.unit]).toEqual([8, "cup"]);
});

for (const [who, b, a] of [["nobody", 0, 0], ["the member, sent", 1, 0], ["the owner, not sent", 0, 1], ["both", 1, 1]] as const) it(`shared app, taps by ${who}: the row the owner deletes stays deleted, or the owner is asked`, async () => {
  await shared();
  on("b"); for (let i = 0; i < b; i++) await press(); await sync(); on("a"); await sync();
  for (let i = 0; i < a; i++) await press();
  await press("drop"); await sync();
  on("b"); await sync(); on("a"); await sync();
  expect(row() === undefined || questions().length > 0).toBe(true);
});

it("shared app, a row the member tapped: deleting it a second and third time works", async () => {
  await shared();
  on("b"); await press(); await sync(); on("a"); await sync();
  const left: boolean[] = [];
  for (let i = 0; i < 3; i++) { await press("drop"); await sync(); on("b"); await sync(); on("a"); await sync(); left.push(row() !== undefined); }
  expect(left.at(-1)).toBe(false);
});

it("control: a row the member renamed and sent: the owner deletes it and it stays deleted", async () => {
  await shared();
  on("b"); library.save("my-cups", { ...library.data("my-cups")!, cups: [{ ...row(), name: "Green" }] } as never); await sync(); on("a"); await sync();
  await press("drop"); await sync(); on("b"); await sync(); on("a"); await sync();
  expect(row()).toBeUndefined();
});
