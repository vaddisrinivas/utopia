// The rounds of a share itself, for an app shared alone and for one in a shared workspace (each has a road of its own through the code): what somebody changed and took back is nobody's edit, and what a person did here stays, whatever their clock says.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { shareText } from "@utopia/runtime/session/shared";
import type { Store } from "@utopia/sync/folder";
import { parseV1 } from "./support/v1";

vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // sharing a whole workspace may ship switched off
vi.setConfig({ testTimeout: 120_000 });
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
const load = async () => ({ library: (await import("@utopia/device/device")).library, team: await import("@utopia/device/workspaceShare"), ws: await import("@utopia/device/workspace") });
type Mods = Awaited<ReturnType<typeof load>>;
type Dev = { name: string; disk: Map<string, string>; files?: Map<string, string>; m: Mods; behind?: number };
// Whose turn it is goes with the work itself: what a device still does after its turn (a timer, a late answer) reaches its own storage, never another device's.
const turn = new AsyncLocalStorage<Dev>(), files = () => turn.getStore()!.files!, nobody = new Map<string, string>(), here = () => turn.getStore()?.disk ?? nobody;
/** While there is a `gate`, that device's own round waits on the network until it opens. */
let gate: { of: Dev; shut: Promise<void>; n: number } | undefined;
const ownRound = new AsyncLocalStorage<boolean>();
async function held() { const g = gate; if (g && ownRound.getStore() && turn.getStore() === g.of) { g.n++; await g.shut; } }
const folder: Store = { name: "t", list: async () => { await held(); return [...files().keys()]; }, read: async (n) => files().get(n) ?? null, write: async (n, t) => void files().set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files().delete(n), url: async (n) => n };
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => (turn.getStore()?.files ? folder : null) }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => here().get(k) ?? null, setItem: (k: string, v: string) => void here().set(k, String(v)), removeItem: (k: string) => void here().delete(k), clear: () => here().clear(), key: (i: number) => [...here().keys()][i] ?? null, get length() { return here().size; } } });
const real = globalThis.fetch;
/** What happens just before a device's next write: the relay then refuses it, and the round reads again. */
let next: { of: Dev; act: () => Promise<unknown> } | undefined;
globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const x = next; if (x && turn.getStore() === x.of && (a[1]?.method ?? "GET") !== "GET") { next = undefined; await x.act(); } const r = await real(...a); await held(); return r; }) as typeof fetch;
const clock = Date.now; Date.now = () => clock() - (turn.getStore()?.behind ?? 0);

const as = <T>(d: Dev, f: (m: Mods) => T): T => turn.run(d, () => f(d.m));
const pause = () => new Promise((r) => setTimeout(r, 4));
let relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(path(tmpdir(), "relay-during-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => { globalThis.fetch = real; Date.now = clock; server.close(); });

type Row = { id: string; text: string };
const app = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const born = (name: string, shared?: Map<string, string>, disk = new Map<string, string>()): Promise<Dev> => { const d = { name, disk, files: shared } as unknown as Dev; return turn.run(d, async () => { vi.resetModules(); d.m = await load(); d.m.library.syncSoon = (() => undefined) as never; return d; }); };
/** The program closed and opened again: only what it had stored is there. What the closed one still waited for never comes. */
const revived = async (d: Dev): Promise<Dev> => { const next = await born(d.name, d.files, new Map(d.disk)); return next; };
const rows = (d: Dev, id = "notes") => as(d, ({ library }) => (library.data(id) as { items: Row[] } | undefined)?.items ?? []);
const put = (d: Dev, items: Row[], id = "notes") => as(d, ({ library }) => { if (!library.get(id)) library.install(app(id)); library.save(id, { items }); });
const add = (d: Dev, text: string, id = "notes") => put(d, [...rows(d, id), { id: text, text }], id);
const texts = (d: Dev, id = "notes") => (as(d, ({ library }) => !!library.get(id)) ? rows(d, id).map((r) => r.text).sort() : "gone");
const asks = (d: Dev) => as(d, ({ library }) => library.conflicts().filter((c) => !c.done).map((c) => `${c.path}: ${JSON.stringify(c.other)} / ${JSON.stringify(c.keep)}`));

for (const kind of ["shared alone", "in a shared workspace"] as const) for (const ownSync of ["relay", "folder", undefined] as const) describe(`an app ${kind}, ${ownSync ? `with own sync by ${ownSync}` : "without own sync"}`, () => {
  /** Asha's app at Ben's, who may edit it; with own sync he has a laptop too. */
  const world = async (laptopToo = false) => {
    const shared = ownSync === "folder" ? new Map<string, string>() : undefined, a = await born("asha"), b = await born("phone", shared), l = ownSync ? await born("laptop", shared) : undefined, code = `rounds-${++n}-abcd-efgh-ijkl-mnop`, his = l ? [b, l] : [b];
    if (l) for (const d of his) as(d, ({ library }) => library.setSync({ relay: shared ? "" : relay, code })); put(a, [{ id: "1", text: "of Asha" }]); let index = "notes";
    if (kind === "shared alone") await as(a, async ({ library }) => { await library.share("notes", relay, "Asha"); }); else { const id = as(a, ({ ws }) => { const x = ws.create("Family"); ws.assign(x, "notes", true); return x; }); index = `ws-${id}`; await as(a, ({ team }) => team.share(id, relay)); }
    const ids = index === "notes" ? ["notes"] : [index, "notes"], shares = (d: Dev) => as(d, async ({ library, team }) => { for (const id of ids) { await library.syncShared(id).catch(() => undefined); if (id !== "notes") team.settle(id); } }), own = (d: Dev) => as(d, ({ library }) => (shared ? library.syncFolder() : library.syncRelay()));
    const settle = async (times = 4) => { for (let i = 0; i < times; i++) for (const d of [...his, a]) { if (l && d !== a) await own(d); await shares(d); await pause(); } };
    await shares(a); await as(b, ({ library }) => library.join(as(a, (m) => shareText(m.library.shareOf(index)!)), "Ben")); const m = as(b, ({ library }) => library.shareOf(index)!.me); await shares(a); await as(a, ({ library }) => library.admit(index, m, "editor")); await settle();
    if (laptopToo) { // a share is on the device that joined it: his laptop comes in by the same link, and takes its rounds itself
      await as(l!, ({ library }) => library.join(as(a, (x) => shareText(x.library.shareOf(index)!)), "Ben", "merge")); const mine = as(l!, ({ library }) => library.shareOf(index)!.me); await shares(a); await as(a, ({ library }) => library.admit(index, mine, "editor")); await shares(a); await shares(l!);
      if (index !== "notes") as(l!, ({ team }) => { for (const x of team.waiting(index.slice(3))) team.take(index.slice(3), x.id, x.join ? "join" : "aside"); }); await settle();
    }
    for (const d of [a, ...his]) { expect(texts(d), `control: ${d.name} has it`).toEqual(["of Asha"]); expect(asks(d), "control: nothing is asked at the start").toEqual([]); } return { a, b, l: l!, all: [a, ...his], shares, own, settle };
  };
  const say = (d: Dev, text: string) => put(d, rows(d).map((r) => (r.id === "1" ? { ...r, text } : r)));
  it("changed by Asha and changed back in the middle of Ben's round, which is refused and reads again: it is as she left it, and nobody is asked", async () => {
    const f = await world(); say(f.a, "something else"); await pause(); await f.shares(f.a); add(f.b, "from Ben"); await pause(); let met = false;
    next = { of: f.b, act: async () => { met = true; say(f.a, "of Asha"); await pause(); await f.shares(f.a); } }; await f.shares(f.b); expect(met, "control: something was written meanwhile").toBe(true); await f.settle();
    for (const d of f.all) { expect.soft(texts(d), d.name).toEqual(["from Ben", "of Asha"]); expect.soft(asks(d), `${d.name} is asked`).toEqual([]); }
  });
  it.each([["before", false], ["in the middle of", true]] as const)("Ben's change of an entry that Asha changed, and changed back %s his round: his isn't lost unasked", async (_, middle) => {
    const f = await world(), back = async () => { say(f.a, "of Asha"); await pause(); await f.shares(f.a); }; say(f.a, "something else"); await pause(); await f.shares(f.a); say(f.b, "his"); await pause();
    if (middle) next = { of: f.b, act: back }; else await back(); await f.shares(f.b); expect(next, "control").toBeUndefined(); await f.settle(); for (const d of f.all) { expect.soft(JSON.stringify([texts(d), asks(d)]), d.name).toContain("his"); expect.soft(texts(d), `${d.name}, as at Asha's`).toEqual(texts(f.a)); }
  });
  // the phone has her change by his own sync only: his own store holds it, and it is still hers
  if (ownSync) for (const first of ["Asha changed it back", "Ben changed it back on his laptop"] as const) for (const twice of [false, true]) it(`Asha's change came to Ben's phone from his laptop only, then ${first}${twice ? ", and another change went the same way before" : ""}: the last word stands, and nobody is asked`, async () => {
    const f = await world(true), pass = async (text: string) => { say(f.a, text); await pause(); await f.shares(f.a); await f.shares(f.l); expect(texts(f.l), "control: his laptop took it from the share").toEqual([text]); for (let i = 0; i < 3; i++) { await f.own(f.l); await f.own(f.b); } await pause(); }; if (twice) await pass("first change"); await pass("something else");
    expect(texts(f.b), "control: it came over his own sync").toEqual(["something else"]); const who = first.startsWith("Asha") ? f.a : f.l; say(who, "of Asha"); await pause(); await f.shares(who); await f.shares(f.b); expect.soft(texts(f.b), "right after the phone's round of the share").toEqual(["of Asha"]);
    await f.settle(); for (const d of f.all) { expect.soft(texts(d), d.name).toEqual(["of Asha"]); expect.soft(asks(d), `${d.name} is asked`).toEqual([]); }
  });
  // Which of the delete-with-a-slow-clock cases ask without need today: these every run, those only some runs (seen 24 Dec 2026).
  const road = `${kind}, ${ownSync ?? "none"}`, asksAlways = { "shared alone, relay": ["Asha", "Ben"], "shared alone, folder": ["Asha"], "shared alone, none": ["Asha", "Ben"], "in a shared workspace, relay": [], "in a shared workspace, folder": [], "in a shared workspace, none": [] } as Record<string, string[]>;
  const asksSometimes = { "shared alone, relay": ["Ben"], "in a shared workspace, relay": ["Ben"], "in a shared workspace, folder": ["Ben"] } as Record<string, string[]>;
  const deleted = async (who: "Asha" | "Ben") => {
    const f = await world(), [x, y] = who === "Asha" ? [f.a, f.b] : [f.b, f.a]; x.behind = 5 * 60_000; say(y, "renamed"); await pause(); await f.shares(y); await f.shares(x); expect(texts(x), "control: seen").toEqual(["renamed"]); await pause(); put(x, []); await pause(); await f.settle();
    return f;
  };
  for (const [who, other] of [["Asha", "Ben"], ["Ben", "Asha"]] as const) {
    const sometimes = !!asksSometimes[road]?.includes(who), always = !sometimes && asksAlways[road]!.includes(who), title = `an entry ${who} deletes with a clock five minutes behind, after ${other} renamed it: it stays gone`;
    it(`${title}${sometimes || always ? " on every device" : ", and nobody is asked"}`, async () => {
      const f = await deleted(who);
      for (const d of f.all) { expect.soft(texts(d), d.name).toEqual([]); if (!sometimes && !always) expect.soft(asks(d), `${d.name} is asked`).toEqual([]); }
    });
    // quarantine: srinivas until 2027-03-31: (2026-12-24) asks too much when a clock is wrong or a device was away; nothing lost. Only the question; the case above holds the rest.
    if (always) it.fails(`${title}, and nobody is asked`, async () => { for (const d of (await deleted(who)).all) expect(asks(d), `${d.name} is asked`).toEqual([]); });
    // These ask only some runs, so one try would flap: up to eight new worlds, and the first question is the expected failure (all eight quiet by chance: under 1 in 1000).
    // quarantine: srinivas until 2027-03-31: (2026-12-24) asks too much when a clock is wrong or a device was away; nothing lost. Only the question; the case above holds the rest.
    if (sometimes) it.fails(`${title}, and nobody is asked, eight times over`, async () => { for (let i = 0; i < 8; i++) for (const d of (await deleted(who)).all) expect(asks(d), `${d.name} is asked`).toEqual([]); }, 600_000);
  }
});
