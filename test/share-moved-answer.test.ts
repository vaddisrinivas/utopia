// @no-shell
// A share moves to a new code when it is handed over or somebody is taken out. Whoever was away follows with the next round, and that round sends what was typed meanwhile. When its answer never
// comes, or the program is closed before it does, what others deleted since stays deleted. Loopback relay; every device has its own library and storage, as separate programs do.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { shareText } from "@utopia/runtime/session/shared";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), dropSecret: async (n: string) => void globalThis.localStorage.removeItem(`utopia:${n}`), secretStays: async (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) !== null }));
type Lib = typeof import("@utopia/device/device").library;
type Dev = { disk: Map<string, string>; lib: Lib; puts?: (r: Response) => Promise<Response> };
// Whose turn it is goes with the work itself: what a device still does after its turn reaches its own storage, never the next one's.
const turn = new AsyncLocalStorage<Dev>(), nobody = new Map<string, string>(), here = () => turn.getStore()?.disk ?? nobody;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().get(k) ?? null, setItem: (k: string, v: string) => void here().set(k, String(v)), removeItem: (k: string) => void here().delete(k), clear: () => here().clear(), key: (i: number) => [...here().keys()][i] ?? null, get length() { return here().size; } } });
const start = (d: Dev) => turn.run(d, async () => { vi.resetModules(); d.lib = (await import("@utopia/device/device")).library; d.lib.syncSoon = (() => undefined) as never; return d; });
/** The device's library, each call as that device. */
const on = (d: Dev): Lib => new Proxy(d.lib, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...a: unknown[]) => turn.run(d, () => v.apply(l, a)) : v; } });
const app = parseV1({ name: "notes", description: "d", utopia: { v: 1, id: "notes" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const rows = (d: Dev) => ((on(d).data("notes") as { items: { id: string }[] } | undefined)?.items ?? []).map((r) => r.id).sort(), save = (d: Dev, ...ids: string[]) => void on(d).save("notes", { items: ids.map((id) => ({ id, text: id })) });
const go = async (...ds: Dev[]) => { for (const d of ds) await on(d).syncShared("notes").catch(() => undefined); };

const real = globalThis.fetch;
globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const d = turn.getStore(), r = await real(...a); return d?.puts && a[1]?.method === "PUT" && r.ok ? d.puts(r) : r; }) as typeof fetch;
let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-moved-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

/** Asha shares notes; Ben and Cara may edit, and everybody has the one row. */
async function three() {
  const [asha, ben, cara] = await Promise.all([0, 1, 2].map(() => ({ disk: new Map(), lib: null as never }) as Dev)); for (const d of [asha, ben, cara]) await start(d);
  on(asha).install(app); save(asha, "one"); await on(asha).share("notes", relay, "Asha"); const text = shareText(on(asha).shareOf("notes")!), id: string[] = [];
  for (const [d, name] of [[ben, "Ben"], [cara, "Cara"]] as const) { await on(d).join(text, name); id.push(on(d).shareOf("notes")!.me); }
  await go(asha); for (const m of id) await on(asha).admit("notes", m, "editor");
  await go(asha, ben, cara, ben, cara); expect([asha, ben, cara].map(rows), "control: everybody has it").toEqual([["one"], ["one"], ["one"]]);
  return { asha, ben, cara, id: { asha: on(asha).shareOf("notes")!.me, ben: id[0], cara: id[1] } };
}
type Three = Awaited<ReturnType<typeof three>>;
/** One round of `d` whose first answer to what it sent never comes: the connection ends, or the program does (and is started anew). */
async function cut(d: Dev, how: string) {
  let reached = () => undefined as void, n = 0; const there = new Promise<void>((ok) => (reached = ok));
  d.puts = (r) => (n++ ? Promise.resolve(r) : (reached(), how === "closed" ? new Promise(() => undefined) : Promise.reject(new TypeError("fetch failed"))));
  const round = go(d); await there; if (how === "closed") await start(d); else await round; d.puts = undefined;
}
const MOVES: [string, (f: Three) => [Dev, Dev], (f: Three) => Promise<unknown>][] = [
  ["handed over to the one who typed", (f) => [f.ben, f.cara], (f) => on(f.asha).handOver("notes", f.id.ben)],
  ["handed over to somebody else", (f) => [f.cara, f.ben], (f) => on(f.asha).handOver("notes", f.id.ben)],
  ["moved since somebody was taken out", (f) => [f.ben, f.asha], (f) => on(f.asha).removeMember("notes", [f.id.cara])],
  ["moved twice: somebody taken out, then handed over to the one who typed", (f) => [f.ben, f.asha], async (f) => { await on(f.asha).removeMember("notes", [f.id.cara]); await on(f.asha).handOver("notes", f.id.ben); }],
  ["moved twice: handed over, and back", (f) => [f.cara, f.asha], async (f) => { await on(f.asha).handOver("notes", f.id.ben); await go(f.ben, f.asha, f.ben, f.asha); await on(f.ben).handOver("notes", f.id.asha); await go(f.asha); }],
];
for (const [move, who, run] of MOVES) describe(`a share ${move}`, () => {
  for (const how of ["lost", "closed"]) for (const when of ["after", "before"]) it(`a row typed before that and sent ${when} it, ${how === "lost" ? "the answer lost" : "the program closed before the answer"}: deleted by somebody else, it stays deleted`, async () => {
    const f = await three(), [d, other] = who(f); save(d, "one", "x");
    if (when === "before") { await cut(d, how); await go(f.asha); await run(f); } else { await run(f); await cut(d, how); }
    await go(other, other); expect(rows(other), "control: it had arrived").toContain("x"); save(other, "one"); await go(other);
    const all = [f.asha, f.ben, f.cara].filter((y) => on(y).shareOf("notes")); expect(all).toContain(d); for (let i = 0; i < 4; i++) await go(d, other, ...all);
    const now = [f.asha, f.ben, f.cara].filter((y) => on(y).shareOf("notes")); expect(now.length).toBeGreaterThan(1); expect(now.map(rows)).toEqual(now.map(() => ["one"]));
  });
});
