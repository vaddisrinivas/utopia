// Is a tapped row that comes back the same fault as a row that comes back after a lost answer? Set-up from attack3-counts2.test.ts (lane ATTACK4).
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
const { runHeadless } = await import("@utopia/runner/headless");
const { withRemoved } = await import("@utopia/device/rowUndo") as never as { withRemoved(now: any, before: any, after: any): any };
const own = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")), plus = (at: string) => ({ "@call": "add", args: { a: { "@path": at }, b: 1 } });
const RAW: any = ({ ...own, name: "Cups", tests: undefined, messages: own.messages.map((m: any) => { const c = m.createSurface ?? m.updateDataModel; return m.updateDataModel ? { ...m, updateDataModel: { ...c, value: { ...c.value, cups: [], total: 0 } } } : c?.dataModel ? { ...m, createSurface: { ...c, dataModel: { ...c.dataModel, cups: [], total: 0 } } } : m; }), utopia: { ...own.utopia, id: "my-cups", actions: { ...own.utopia.actions, more: [{ op: "merge", path: "/cups", id: "tea", with: { n: plus("/cups/0/n") } }], inc: [{ op: "add", path: "/total", value: plus("/total") }], drop: [{ op: "remove-item", path: "/cups", id: "tea" }] } } });
const cups = parsePackage(RAW);
const press = async (name = "more") => { const rt = new AppRuntime(cups, library.data("my-cups"), { save: (d) => void library.save("my-cups", d) }); await rt.onAction({ version: "1.0", action: { name, context: {} } } as never); };
const n = () => (library.data("my-cups")!.cups as { n: number }[])[0]!.n, sync = () => library.syncShared("my-cups");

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

for (const [what, ms] of [["taps", 0], ["renames", 0], ["taps", 6e4], ["renames", 6e4]] as const) it(`${ms ? "a minute between the steps" : "all in one millisecond"}: the member ${what} and syncs, the owner syncs, deletes the row and syncs: it stays deleted`, async () => {
  await shared(); on("b"); if (what === "taps") await press(); else library.save("my-cups", { ...library.data("my-cups")!, cups: [{ ...row(), name: "Green" }] });
  later(ms); await sync(); later(ms); on("a"); await sync(); later(ms);
  await press("drop"); later(ms); await sync();
  for (const d of ["b", "a", "b", "a"] as const) { later(ms); on(d); await sync(); } expect(row()).toBeUndefined(); on("b"); expect(row()).toBeUndefined();
});
/** What each did in turn, the owner's clock `behind` minutes behind the member's; both sync after every step, so the owner has seen it all. */
for (const behind of [0, 5, -5]) for (const what of ["taps", "renames"] as const) for (const then of ["deletes the row", "renames it"] as const) it(`the owner's clock is ${behind} minutes behind: the member ${what}, the owner has seen it and ${then}: that stands`, async () => {
  await shared(); const t0 = Date.now(); let real = 0; const go = async (d: "a" | "b", f: () => unknown = () => undefined) => { real += 2e4; vi.setSystemTime(t0 + 36e5 + real - (d === "a" ? behind * 6e4 : 0)); on(d); await f(); await sync(); };
  const name = (x: string) => library.save("my-cups", { ...library.data("my-cups")!, cups: [{ ...row(), name: x }] });
  await go("a"); await go("b"); await go("b", () => (what === "taps" ? press() : name("Green"))); await go("a"); const saw = row()!; expect(what === "taps" ? saw.n : saw.name).toBe(what === "taps" ? 6 : "Green");
  await go("a", () => (then === "renames it" ? name("Black") : press("drop"))); for (let i = 0; i < 2; i++) { await go("b"); await go("a"); }
  for (const d of ["a", "b"] as const) { on(d); process.stderr.write(`SAID ${behind} ${what} ${then} ${d} ${JSON.stringify([row()?.name ?? null, row()?.n, questions()])}\n`); }
  for (const d of ["a", "b"] as const) { on(d); expect.soft(row()?.name).toBe(then === "renames it" ? "Black" : undefined); }
});
