// @no-shell
// A shared app's round writes to the relay when there is something to send, and not again after that: a write makes everybody in the share read all of it. Loopback relay; every device has its own
// library and storage, as separate programs do.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { shareText } from "@utopia/runtime/session/shared";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), dropSecret: async (n: string) => void globalThis.localStorage.removeItem(`utopia:${n}`), secretStays: async (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) !== null }));
type Lib = typeof import("@utopia/device/device").library;
type Dev = { disk: Map<string, string>; lib: Lib; puts: number };
// Whose turn it is goes with the work itself: what a device still does after its turn reaches its own storage, never the next one's.
const turn = new AsyncLocalStorage<Dev>(), nobody = new Map<string, string>(), here = () => turn.getStore()?.disk ?? nobody;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().get(k) ?? null, setItem: (k: string, v: string) => void here().set(k, String(v)), removeItem: (k: string) => void here().delete(k), clear: () => here().clear(), key: (i: number) => [...here().keys()][i] ?? null, get length() { return here().size; } } });
const start = (d: Dev) => turn.run(d, async () => { vi.resetModules(); d.lib = (await import("@utopia/device/device")).library; d.lib.syncSoon = (() => undefined) as never; return d; });
/** The device's library, each call as that device. */
const on = (d: Dev): Lib => new Proxy(d.lib, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...a: unknown[]) => turn.run(d, () => v.apply(l, a)) : v; } });
const app = parseV1({ name: "notes", description: "d", utopia: { v: 1, id: "notes" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const rows = (d: Dev) => ((on(d).data("notes") as { items: { id: string }[] } | undefined)?.items ?? []).map((r) => r.id).sort(), save = (d: Dev, ...ids: string[]) => void on(d).save("notes", { items: ids.map((id) => ({ id, text: id })) });
const go = async (...ds: Dev[]) => { for (const d of ds) await on(d).syncShared("notes"); };

const real = globalThis.fetch;
globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const d = turn.getStore(); if (d && a[1]?.method === "PUT") d.puts++; return real(...a); }) as typeof fetch;
let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-rests-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

/** Asha shares notes; Ben may edit, Cara only read; everybody has the two rows, and nothing is left to send. */
async function three() {
  const [asha, ben, cara] = [0, 1, 2].map(() => ({ disk: new Map(), lib: null as never, puts: 0 }) as Dev); for (const d of [asha, ben, cara]) await start(d);
  on(asha).install(app); save(asha, "one", "two"); await on(asha).share("notes", relay, "Asha"); const text = shareText(on(asha).shareOf("notes")!);
  for (const [d, name, role] of [[ben, "Ben", "editor"], [cara, "Cara", "viewer"]] as const) { await on(d).join(text, name); await go(asha); await on(asha).admit("notes", on(d).shareOf("notes")!.me, role); }
  for (let i = 0; i < 2; i++) await go(asha, ben, cara); expect([asha, ben, cara].map(rows), "control: everybody has it").toEqual([["one", "two"], ["one", "two"], ["one", "two"]]);
  return { asha, ben, cara };
}
/** How often each of them writes in the next rounds. */
const writes = async (ds: Dev[], rounds = 5) => { const n = ds.map((d) => d.puts); for (let i = 0; i < rounds; i++) await go(...ds); return ds.map((d, i) => d.puts - n[i]!); };
const EDITS: [string, string[]][] = [["a row added", ["one", "three", "two"]], ["a row deleted", ["one"]], ["the order changed", ["two", "one"]]];
for (const who of ["the owner", "a member"]) for (const [what, list] of EDITS) it(`${what} by ${who} is written once, and no round after it writes anything`, async () => {
  const { asha, ben, cara } = await three(), all = [asha, ben, cara], d = who === "the owner" ? asha : ben;
  expect(await writes(all, 2), "control: it rests before").toEqual([0, 0, 0]);
  save(d, ...list); const n = d.puts; await go(d); expect(d.puts - n).toBe(1); await go(...all);
  expect(all.map(rows)).toEqual(all.map(() => [...list].sort())); expect(await writes(all)).toEqual([0, 0, 0]);
});
it("two who both edited, one after the other and at once, come to rest, also when their programs are started anew", async () => {
  const { asha, ben, cara } = await three(), all = [asha, ben, cara]; save(asha, "one", "two", "a"); save(ben, "one", "two", "b"); await go(...all, ...all);
  save(ben, "a", "b", "one"); await go(ben, ...all); expect(all.map(rows)).toEqual(all.map(() => ["a", "b", "one"]));
  expect(await writes(all)).toEqual([0, 0, 0]); for (const d of all) await start(d); expect(await writes(all)).toEqual([0, 0, 0]);
});
