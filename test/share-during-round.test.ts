// What lands from a share while the person's own sync is on the network, or between two of its rounds: it stays, on each of their devices, and nobody is asked about what only one person did.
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
type Dev = { name: string; disk: Map<string, string>; files?: Map<string, string>; m: Mods };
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
globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const r = await real(...a); await held(); return r; }) as typeof fetch;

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
afterAll(() => { globalThis.fetch = real; server.close(); });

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

/** Whose id sorts later. What Asha typed before she shared it is on Ben's phone under her id and under the phone's own: the later one stands. */
const LATER = ["the phone's", "Asha's"] as const;
type Later = (typeof LATER)[number];
const idsFor = async (later: Later): Promise<[asha: string, phone: string]> => {
  const { identify, devId } = await import("@utopia/runtime/session/crdt"), client = (id: string) => (identify(id, ""), devId()), [low, high] = ["one-device", "another-device"].sort((x, y) => (client(x) < client(y) ? -1 : 1));
  return later === "Asha's" ? [high, low] : [low, high];
};

for (const road of ["relay", "folder"] as const) describe(`the own sync goes by ${road}`, () => {
  const world = async (later?: Later) => {
    const ids = later && await idsFor(later), disk = (i: 0 | 1) => new Map(ids && [["utopia:deviceId", ids[i]]]), shared = road === "folder" ? new Map<string, string>() : undefined, a = await born("asha", undefined, disk(0)), b = await born("phone", shared, disk(1)), l = await born("laptop", shared), code = `during-${road}-${++n}-abcd-efgh-ijkl`;
    for (const d of [b, l]) as(d, ({ library }) => library.setSync({ relay: road === "relay" ? relay : "", code }));
    put(a, [{ id: "1", text: "of Asha" }]);
    for (const d of [a, b, l]) expect(asks(d), "control: nothing is asked at the start").toEqual([]);
    return { a, b, l };
  };
  type World = Awaited<ReturnType<typeof world>>;
  const own = (d: Dev) => ownRound.run(true, () => as(d, ({ library }) => (road === "relay" ? library.syncRelay() : library.syncFolder())));
  const shares = (d: Dev, ...ids: string[]) => as(d, async ({ library }) => { for (const id of ids) await library.syncShared(id).catch(() => undefined); });
  /** Every device's own round and the share's, in turn. */
  const settle = async (f: World, ids: string[], times = 4, ...only: Dev[]) => { for (let i = 0; i < times; i++) for (const d of only.length ? only : [f.b, f.l, f.a]) { if (d !== f.a) await own(d); await shares(d, ...ids); await pause(); } };
  /** `f` runs while Ben's phone waits for the answer of its own round. */
  const during = async (b: Dev, f: () => Promise<unknown>) => {
    let open: () => void = () => undefined; const shut = new Promise<void>((ok) => { open = ok; }), g = (gate = { of: b, shut, n: 0 }), round = own(b);
    try { await vi.waitUntil(() => g.n > 0, { timeout: 10_000 }); await ownRound.run(false, f); } finally { gate = undefined; open(); }
    await round;
  };
  /** `f` runs while Ben's phone waits for the answer of its own round, and then the program is closed: the answer never comes. */
  const closedIn = async (w: World, f: () => Promise<unknown>) => {
    const g = (gate = { of: w.b, shut: new Promise<void>(() => undefined), n: 0 }); void own(w.b).catch(() => undefined);
    await vi.waitUntil(() => g.n > 0, { timeout: 10_000 }); await ownRound.run(false, f); w.b = await revived(w.b); gate = undefined;
  };
  const single = async (f: World, id = "notes") => as(f.a, async ({ library }) => { await library.share(id, relay, "Asha"); await library.syncShared(id); return shareText(library.shareOf(id)!); });
  const say = (d: Dev, to: string, id = "notes") => put(d, rows(d, id).map((r) => (r.id === "1" ? { ...r, text: to } : r)), id);
  const join = (d: Dev, text: string, mine?: "aside" | "merge") => as(d, ({ library }) => library.join(text, "Ben", mine));
  const letIn = async (f: World, d: Dev, id = "notes") => { const m = as(d, ({ library }) => library.shareOf(id)!.me); await shares(f.a, id); await as(f.a, ({ library }) => library.admit(id, m, "editor")); await shares(f.a, id); await shares(d, id); };
  const remove = (d: Dev) => as(d, async ({ library }) => { await library.leave("notes"); library.remove("notes"); });
  const mine = [{ id: "1", text: "his one" }, { id: "2", text: "his two" }];
  const well = (f: World, want: string[] | "gone", copy?: string[]) => { for (const d of [f.b, f.l]) { expect.soft(texts(d), d.name).toEqual(want); if (copy) expect.soft(texts(d, "notes-2"), `${d.name}, the copy`).toEqual(copy); expect.soft(asks(d), `${d.name} is asked`).toEqual([]); } };

  for (const when of ["between rounds", "during a round begun before", "during a round begun after"] as const) {
    /** The person does `act`, and what it brings lands: outside an own round, or while one is out that began before it or right after its first step. */
    const at = async (f: World, act: () => Promise<unknown>) => { if (when === "between rounds") return act(); if (when === "during a round begun before") return during(f.b, act); const p = act(); return during(f.b, () => p); };
    it.each(["online", "away", "with a newer entry of its own"] as const)(`"keep mine as a copy" of a single app, ${when}; the laptop is %s`, async (laptop) => {
      const f = await world(), late = laptop === "with a newer entry of its own"; put(f.b, mine); await settle(f, [], 2); if (late) add(f.l, "from the laptop"); const text = await single(f);
      await at(f, () => join(f.b, text, "aside")); await letIn(f, f.b); if (laptop === "away") await settle(f, ["notes"], 3, f.b, f.a); await settle(f, ["notes"]);
      if (!late) well(f, ["of Asha"], ["his one", "his two"]); else for (const d of [f.b, f.l]) { expect.soft(texts(d), d.name).not.toBe("gone"); expect.soft(JSON.stringify([texts(d), texts(d, "notes-2"), asks(d)]), `${d.name}: the laptop's entry is somewhere`).toContain("from the laptop"); }
      add(f.a, "later"); await settle(f, ["notes"]); for (const d of [f.a, f.b, f.l]) { expect.soft(texts(d), d.name).toContain("of Asha"); expect.soft(texts(d), d.name).toContain("later"); }
      await remove(f.b); await settle(f, ["notes"]); for (const d of [f.b, f.l]) expect.soft(texts(d), `${d.name}: really removed`).toBe("gone"); expect.soft(texts(f.a)).toContain("later");
    });
    it(`"keep mine as a copy" of a workspace's app, ${when}`, async () => {
      const f = await world(); put(f.b, mine); await settle(f, [], 2);
      const id = as(f.a, ({ ws }) => { const x = ws.create("Family"); ws.assign(x, "notes", true); return x; }), index = `ws-${id}`; await as(f.a, ({ team }) => team.share(id, relay)); await shares(f.a, index, "notes"); const text = as(f.a, ({ library }) => shareText(library.shareOf(index)!));
      await join(f.b, text); await letIn(f, f.b, index); as(f.b, ({ team }) => team.settle(index)); expect(as(f.b, ({ team }) => team.waiting(id)).map((x) => x.id), "control: it waits for the choice").toEqual(["notes"]);
      await at(f, async () => { as(f.b, ({ team }) => team.take(id, "notes", "aside")); await shares(f.b, index, "notes"); }); await settle(f, [index, "notes"]); well(f, ["of Asha"], ["his one", "his two"]);
    });
    it.each([["", false], [", after his other device heard of it", true]] as const)(`the app removed and joined again, ${when}%s`, async (_, heard) => {
      const f = await world(), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); well(f, ["of Asha"]);
      await remove(f.b); if (heard) { await own(f.b); await own(f.l); expect(texts(f.l), "control: it heard").toBe("gone"); } await at(f, () => join(f.b, text)); await letIn(f, f.b); await settle(f, ["notes"]); well(f, ["of Asha"]);
    });
    it(`his merged into hers, ${when}`, async () => {
      const f = await world(); put(f.b, [{ id: "b", text: "his" }]); await settle(f, [], 2); const text = await single(f); await at(f, () => join(f.b, text, "merge")); await letIn(f, f.b); await settle(f, ["notes"]); well(f, ["his", "of Asha"]);
    });
    it.each(LATER)(`an entry changed by Ben and changed back while hers lands, ${when}; %s id sorts later`, async (later) => {
      const f = await world(later), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); add(f.a, "later"); await shares(f.a, "notes");
      await at(f, async () => { say(f.b, "something else"); await pause(); await shares(f.b, "notes"); await pause(); say(f.b, "of Asha"); });
      await settle(f, ["notes"]); well(f, ["later", "of Asha"]); expect.soft(texts(f.a), "Asha").toEqual(["later", "of Asha"]);
    });
    it(`what Ben types while hers lands and takes out again himself is nowhere, ${when}`, async () => {
      const f = await world(), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); add(f.a, "later"); await shares(f.a, "notes");
      await at(f, async () => { add(f.b, "typed"); await shares(f.b, "notes"); await pause(); put(f.b, rows(f.b).filter((r) => r.id !== "typed")); await pause(); }); await settle(f, ["notes"]); well(f, ["later", "of Asha"]); expect.soft(texts(f.a), "Asha").toEqual(["later", "of Asha"]);
    });
    it.each(LATER)(`both change one entry and Ben changes his back while hers lands, ${when}: hers is shown or asked about, the same everywhere; %s id sorts later`, async (later) => {
      const f = await world(later), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); say(f.a, "hers"); await pause(); await shares(f.a, "notes");
      await at(f, async () => { say(f.b, "his"); await pause(); await shares(f.b, "notes"); await pause(); say(f.b, "of Asha"); await pause(); }); await settle(f, ["notes"]);
      for (const d of [f.b, f.l]) { expect.soft(JSON.stringify([texts(d), asks(d)]), d.name).toContain("hers"); expect.soft(texts(d), `${d.name}, as at Asha's`).toEqual(texts(f.a)); }
    });
    it.each(LATER)(`two shares land, each with an entry changed and changed back, ${when}; %s id sorts later`, async (later) => {
      const f = await world(later); put(f.a, [{ id: "1", text: "of Asha" }], "tasks"); for (const id of ["notes", "tasks"]) { await join(f.b, await single(f, id)); await letIn(f, f.b, id); } await settle(f, ["notes", "tasks"]); for (const id of ["notes", "tasks"]) add(f.a, "later", id); await shares(f.a, "notes", "tasks");
      await at(f, async () => { for (const id of ["notes", "tasks"]) { say(f.b, "one", id); await pause(); await shares(f.b, id); await pause(); say(f.b, "two", id); await pause(); await shares(f.b, id); await pause(); } for (const id of ["notes", "tasks"]) say(f.b, "of Asha", id); await pause(); });
      await settle(f, ["notes", "tasks"]); well(f, ["later", "of Asha"]); for (const id of ["notes", "tasks"]) for (const d of [f.a, f.b, f.l]) expect.soft(texts(d, id), `${d.name}, ${id}`).toEqual(["later", "of Asha"]);
    });
    it(`what Ben types while hers lands stays, ${when}`, async () => {
      const f = await world(), text = await single(f), all = ["later", "of Asha", "typed one", "typed two"]; await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); add(f.a, "later"); await shares(f.a, "notes");
      await at(f, async () => { add(f.b, "typed one"); await shares(f.b, "notes"); add(f.b, "typed two"); }); await settle(f, ["notes"]); well(f, all); expect.soft(texts(f.a), "Asha").toEqual(all);
    });
    it(`Asha ends the share, ${when}: his copy stays`, async () => {
      const f = await world(), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); add(f.b, "his"); await at(f, async () => { await as(f.a, ({ library }) => library.leave("notes")); await shares(f.b, "notes"); }); await settle(f, ["notes"]); well(f, ["his", "of Asha"]);
    });
  }
  it.each(LATER.flatMap((later) => [["and changed back", later, ["of Asha"], true], ["and left so", later, ["something else"], false]] as const))("closed in the middle of an own round, an entry changed %s after hers landed: what the person saw last stands; %s id sorts later", async (_, later, last, back) => {
    const f = await world(later), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); add(f.a, "later"); await shares(f.a, "notes");
    await closedIn(f, async () => { say(f.b, "something else"); await pause(); await shares(f.b, "notes"); await pause(); if (back) say(f.b, "of Asha"); await pause(); }); expect(texts(f.b), "control: as it was left").toEqual(["later", ...last]);
    await settle(f, ["notes"]); well(f, ["later", ...last]); expect.soft(texts(f.a), "Asha").toEqual(["later", ...last]);
  });
  it.each(LATER)("Ben changes what Asha had typed before she shared it: no question between that and his own, also after a restart; %s id sorts later", async (later) => {
    const f = await world(later), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]);
    say(f.b, "something else"); await pause(); await own(f.b); await own(f.l); await settle(f, ["notes"]); well(f, ["something else"]);
    f.b = await revived(f.b); f.l = await revived(f.l); await settle(f, ["notes"]); well(f, ["something else"]); expect.soft(texts(f.a), "Asha").toEqual(["something else"]);
  });
  it.each(LATER)("the same when his devices had synced before he joined; %s id sorts later", async (later) => {
    const f = await world(later); put(f.b, [{ id: "z", text: "z" }], "other"); await settle(f, [], 2); const text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]);
    say(f.b, "something else"); await pause(); await settle(f, ["notes"]); f.b = await revived(f.b); f.l = await revived(f.l); await settle(f, ["notes"]); well(f, ["something else"]);
  });
  it.each(LATER)("what Asha changes later in what she typed before sharing reaches both his devices, and nobody is asked; %s id sorts later", async (later) => {
    const f = await world(later), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); say(f.a, "hers"); await pause(); await shares(f.a, "notes"); await settle(f, ["notes"]); well(f, ["hers"]);
  });
  it.each(LATER.flatMap((later) => [[later, "nothing"], [later, "the entry"]] as const))("%s id sorts later; he leaves, Asha changes the entry, he changes %s in his copy, and joins again: no text is gone", async (later, changed) => {
    const f = await world(later), text = await single(f); await join(f.b, text); await letIn(f, f.b); await settle(f, ["notes"]); await as(f.b, ({ library }) => library.leave("notes")); await own(f.b); await own(f.l);
    say(f.a, "hers"); await shares(f.a, "notes"); if (changed === "the entry") say(f.b, "his"); await pause(); await join(f.b, text, "merge"); await letIn(f, f.b); await settle(f, ["notes"]);
    for (const d of [f.b, f.l]) for (const w of changed === "the entry" ? ["hers", "his"] : ["hers"]) expect.soft(JSON.stringify([texts(d), asks(d)]), d.name).toContain(w);
  });
  it("closed in the middle of an own round that a share's app came in: the app is there after it, on both devices", async () => {
    const f = await world(); put(f.b, mine); await settle(f, [], 2); const text = await single(f); await closedIn(f, () => join(f.b, text, "aside")); await letIn(f, f.b); await settle(f, ["notes"]); well(f, ["of Asha"], ["his one", "his two"]);
  });
});
