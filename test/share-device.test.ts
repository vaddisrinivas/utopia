// ADR 0167 on real devices: what someone may no longer send goes with one sentence and the right number, and nobody else loses anything. Loopback relay, a storage per device.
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
import { setMyName } from "@utopia/util/profile";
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
const { nameForOthers, setHardware } = await import("@utopia/runtime/descriptor"); // once: a case that restarts loads the modules anew
const crdt = await import("@utopia/runtime/session/crdt"), shared = await import("@utopia/runtime/session/shared");
const ws = await import("@utopia/device/workspace");
const team = await import("@utopia/device/workspaceShare");
const { followCode } = await import("@utopia/device/asks");
const { shareCode } = await import("@utopia/device/shareScope");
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

/** An owner and an editor on one shared app, both up to date. */
const pair = async () => {
  const a = `o${++n}`, b = `m${n}`;
  on(a); put("notes", "one"); await library.share("notes", relay, "Asha"); const text = shareText(library.shareOf("notes")!);
  on(b); await library.join(text, "Ben"); const m = library.shareOf("notes")!.me;
  await go(a); await library.admit("notes", m, "editor"); await go(b); await go(b);
  return { a, b, m };
};
const go = async (d: string) => { on(d); await everyShare(); };
const role = async (d: string, m: string, r: "editor" | "viewer") => { on(d); await library.admit("notes", m, r); };
/** The same with a workspace of `apps`. */
const family = async (...apps: string[]) => {
  const a = `o${++n}`, b = `m${n}`;
  on(a); for (const x of apps) put(x, `${x} one`);
  const id = ws.create("Family"), index = team.indexId(id); for (const x of apps) ws.assign(id, x, true);
  await team.share(id, relay); await go(a); const text = shareText(library.shareOf(index)!);
  on(b); await library.join(text, "Ben"); const m = library.shareOf(index)!.me;
  await go(a); await library.admit(index, m, "editor"); await go(a); await go(b); await go(b);
  return { a, b, m, id, index };
};

describe("a request to join", () => {
  /** The next request that writes gets no answer; `arrives`: the relay has it all the same. */
  const cut = (arrives: boolean) => { const real = globalThis.fetch; globalThis.fetch = (async (u: string, o?: RequestInit) => { if ((o?.method ?? "GET") !== "PUT") return real(u, o); globalThis.fetch = real; if (arrives) await real(u, o); throw new TypeError("Load failed"); }) as typeof fetch; };
  it.each([true, false])("the page is left as it is sent: this device stays the one that asked, and is let in (the relay had it: %s)", async (arrives) => {
    const a = `o${++n}`, b = `m${n}`;
    on(a); put("notes", "one"); await library.share("notes", relay, "Asha"); const text = shareText(library.shareOf("notes")!);
    on(b); cut(arrives); await library.join(text, "Ben"); const m = library.shareOf("notes")!.me;
    if (!arrives) await go(b);
    await go(a); expect(Object.keys(library.shareAsks("notes"))).toEqual([m]);
    await library.admit("notes", m, "editor"); await go(b); await go(b); expect(texts("notes")).toEqual(["one"]);
  });
  it("an invite for one person isn't used up by a round that failed", async () => {
    const a = `o${++n}`, b = `m${n}`, { make: invite } = await import("@utopia/runtime/session/invite");
    on(a); put("notes", "one"); await library.share("notes", relay, "Asha"); const text = shareText(library.shareOf("notes")!), secret = keygen().secret;
    const { invite: { id } } = invite({ session: "s", app: "notes", role: "editor", transport: "relay", secret } as never);
    on(b); await library.join(text, "Ben"); const m = library.shareOf("notes")!.me;
    await go(a); const ask = { ...library.shareAsks("notes")[m]!, inv: id }, let_in = () => { localStorage.setItem("utopia:shareAsks:notes", JSON.stringify({ [m]: ask })); return library.admit("notes", m, "editor"); };
    const real = globalThis.fetch; globalThis.fetch = (async () => { throw new TypeError("offline"); }) as typeof fetch;
    await expect(let_in()).rejects.toThrow(); globalThis.fetch = real;
    await let_in();
    expect(Object.keys(library.sharedBase("notes").members ?? {})).toContain(m);
  });
});

describe("made a reader", () => {
  // Until 23 December these wanted what was not sent out of the app and into History. It is the person's own text, so it stays; it reaches nobody else, and the note says so.
  it("what was not sent stays in the app and reaches nobody; it is said once, with the number", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two", "three");
    await role(f.a, f.m, "viewer");
    await go(f.b); expect(texts("notes")).toEqual(["one", "three", "two"]); expect(lost()).toEqual([]);
    for (let i = 0; i < 3; i++) { await go(f.b); expect(texts("notes")).toEqual(["one", "three", "two"]); }
    expect(lost()).toEqual([expect.stringMatching(/^You can only read notes now\..*don't have: 2\. They stay here/)]); expect(asked()).toEqual([]);
    expect(() => put("notes", "x")).toThrow(/You can read notes/);
    await go(f.a); expect(texts("notes")).toEqual(["one"]);
  });
  it("beside it the app goes on following the share, and after leaving everything is still there", async () => {
    const f = await pair();
    on(f.b); library.save("notes", { items: [{ id: "notes0", text: "one" }, { id: "mine", text: "mine" }] } as never);
    await role(f.a, f.m, "viewer"); await go(f.b); await go(f.b);
    for (let i = 0; i < 4; i++) { on(f.a); put("notes", "one", `later ${i}`); await go(f.a); await go(f.b); expect(texts("notes")).toEqual([`later ${i}`, "mine", "one"]); }
    on(f.a); put("notes", "one"); await go(f.a); await go(f.b); expect(texts("notes")).toEqual(["mine", "one"]);
    await library.leave("notes"); expect(texts("notes")).toEqual(["mine", "one"]); await go(f.a); expect(texts("notes")).toEqual(["one"]);
  });
  it("History full: nothing depends on it", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    await role(f.a, f.m, "viewer"); await go(f.b);
    const keep = library.keep; library.keep = () => { throw new Error("full"); };
    await go(f.b); library.keep = keep;
    expect(texts("notes")).toEqual(["one", "two"]); expect(lost()).toHaveLength(1);
  });
  it("two rounds at once: nothing is said twice", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    await role(f.a, f.m, "viewer"); await go(f.b);
    await Promise.all([library.syncShared("notes"), library.syncShared("notes"), library.syncShared("notes")]);
    expect(texts("notes")).toEqual(["one", "two"]); expect(lost()).toHaveLength(1);
  });
  it("somebody else changed the same since: theirs stands, and it is asked about once; what nobody else touched is no question", async () => {
    const f = await pair();
    on(f.a); put("notes", "a", "b", "c"); await go(f.a); await go(f.b);
    on(f.b); put("notes", "a mine", "b mine", "c");
    on(f.a); put("notes", "a", "b hers", "c"); await role(f.a, f.m, "viewer"); await go(f.a);
    for (let i = 0; i < 4; i++) await go(f.b);
    expect(texts("notes")).toEqual(["a mine", "b hers", "c"]);
    expect(asked().map((c) => [c.other, c.keep])).toEqual([["b mine", "b hers"]]);
  });
  it("two rounds at once of someone who may edit lose no edit", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    const first = library.syncShared("notes"); put("notes", "one", "two", "three");
    await Promise.allSettled([first, library.syncShared("notes")]); await go(f.b); await go(f.a);
    expect(texts("notes")).toEqual(["one", "three", "two"]);
  });
  it.each([1, 3])("may edit again after %i rounds as a reader: nothing goes out unasked, each line is asked about once, and a yes or a no is final", async (rounds) => {
    const f = await pair();
    on(f.b); put("notes", "one", "yes", "no");
    await role(f.a, f.m, "viewer"); for (let i = 0; i < rounds; i++) await go(f.b);
    await role(f.a, f.m, "editor"); await go(f.a);
    for (let i = 0; i < 3; i++) { await go(f.b); await go(f.a); expect(texts("notes")).toEqual(["one"]); on(f.b); expect(texts("notes")).toEqual(["one"]); }
    const of = (s: string) => asked().find((c) => c.other === s)!.id!;
    expect(asked().filter((c) => c.cell === "text").map((c) => c.other).sort()).toEqual(["no", "yes"]);
    library.settle(of("yes"), "other"); library.settle(of("no"), "keep"); expect(asked()).toEqual([]);
    for (let i = 0; i < 2; i++) { await go(f.b); await go(f.a); }
    expect(texts("notes")).toEqual(["one", "yes"]); on(f.b); expect(texts("notes")).toEqual(["one", "yes"]); expect(asked()).toEqual([]);
    put("notes", "one", "yes", "new"); await go(f.b); await go(f.a); expect(texts("notes")).toEqual(["new", "one", "yes"]); // from then on as any editor
  });
  it("stopped at any write of the round in which it may edit again: nothing goes out unasked, and nothing is lost", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two"); await role(f.a, f.m, "viewer"); await go(f.b); await go(f.b); await role(f.a, f.m, "editor"); await go(f.a);
    const before = new Map(disks.get(f.b)!); let writes = 0, stop = Infinity;
    const real = globalThis.localStorage.setItem; globalThis.localStorage.setItem = (k, v) => { if (++writes >= stop) throw new Error("stopped"); real(k, v); };
    try {
      await go(f.b); const all = writes; expect(all).toBeGreaterThan(3);
      for (let at = 1; at <= all; at++) {
        disks.set(f.b, new Map(before)); on(f.b); writes = 0; stop = at; await go(f.b).catch(() => undefined); stop = Infinity;
        for (let i = 0; i < 2; i++) await go(f.b);
        expect([at, texts("notes"), asked().filter((c) => c.cell === "text").map((c) => c.other)]).toEqual([at, ["one"], ["two"]]);
        await go(f.a); expect([at, texts("notes")]).toEqual([at, ["one"]]);
      }
    } finally { globalThis.localStorage.setItem = real; }
  });
  it("stopped before saying it: the sentence comes at the next start, once", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    await role(f.a, f.m, "viewer"); await go(f.b);
    const note = library.note; library.note = () => { throw new Error("stopped"); };
    await go(f.b); library.note = note;
    expect(texts("notes")).toEqual(["one", "two"]); expect(lost()).toEqual([]);
    await go(f.b); await go(f.b);
    expect(lost()).toEqual([expect.stringMatching(/don't have: 1\./)]);
  });
  it("an editor's round with the marker of an earlier build: nothing is said and nothing lost", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    store().set("utopia:dropped:notes", JSON.stringify({ n: 1, at: 1, why: "read", app: "notes", from: "" }));
    await go(f.b); await go(f.a);
    expect(texts("notes")).toEqual(["one", "two"]);
    on(f.b); expect(lost()).toEqual([]);
  });
});

describe("removed", () => {
  it("the copy stays with what was not sent, with one sentence", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    on(f.a); await library.removeMember("notes", [f.m]);
    await go(f.b);
    expect(library.shareOf("notes")).toBeNull(); expect(texts("notes")).toEqual(["one", "two"]);
    expect(told()).toEqual([expect.stringMatching(/^You are no longer in notes\..*don't have: 1\./)]);
    put("notes", "mine again"); expect(texts("notes")).toEqual(["mine again"]);
  });
  it("what the owner added since doesn't reach a removed device; a reader gets it, and where both made the same record theirs stands and it is asked about", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    on(f.a); put("notes", "one", "newer"); await library.removeMember("notes", [f.m]); await go(f.a);
    await go(f.b); await go(f.b); expect(library.shareOf("notes")).toBeNull();
    expect(texts("notes")).toEqual(["one", "two"]); expect([...disks.get(f.b)!.values()].join()).not.toContain("newer");
    const r = await pair();
    on(r.b); put("notes", "one", "two");
    on(r.a); put("notes", "one", "newer"); await role(r.a, r.m, "viewer"); await go(r.a);
    await go(r.b); await go(r.b); expect(texts("notes")).toEqual(["newer", "one"]);
    expect(asked().map((c) => [c.other, c.keep])).toEqual([["two", "newer"]]);
  });
  it("the owner ends the share: everyone keeps all they have", async () => {
    const f = await pair();
    on(f.b); put("notes", "one", "two");
    on(f.a); await library.leave("notes"); await go(f.b);
    expect(texts("notes")).toEqual(["one", "two"]); expect(lost()).toEqual([]);
    expect(told()).toEqual([expect.stringContaining("notes isn't shared any more")]);
  });
  it("from a workspace: each app says its own number; own apps and Personal are not touched", async () => {
    const f = await family("notes", "trips");
    on(f.b); put("notes", "notes one", "two"); put("own", "a", "b");
    on(f.a); await library.removeMember(f.index, [f.m]);
    await go(f.b);
    expect([texts("notes"), texts("trips"), texts("own")]).toEqual([["notes one", "two"], ["trips one"], ["a", "b"]]);
    expect(lost()).toEqual([expect.stringMatching(/no longer in Family\. .*don't have: 1\./)]);
    expect(library.get(f.index)).toBeNull();
    expect(store().get("utopia:shareBase:notes")).toBeUndefined();
  });
});

describe("a workspace", () => {
  it("an app taken out: what was not sent stays with whoever typed it, and they are told", async () => {
    const f = await family("notes", "trips");
    on(f.b); put("trips", "trips one", "unsent");
    on(f.a); team.takeOut(f.id, "trips"); await go(f.a); await go(f.b);
    expect(texts("trips")).toEqual(["trips one", "unsent"]);
    expect(lost()).toEqual([expect.stringMatching(/^trips was taken out of Family\..*don't have: 1\./)]);
  });
  it.each<[string, (f: Awaited<ReturnType<typeof family>>) => unknown]>([
    ["made a reader", (f) => library.admit(f.index, f.m, "viewer")],
    ["removed", (f) => library.removeMember(f.index, [f.m])],
    ["the app is taken out", (f) => team.takeOut(f.id, "notes")],
  ])("%s, but the app is also in a workspace where this person may edit: nothing is dropped, and the edit goes there", async (_, end) => {
    const f = await family("notes"), b = f.b;
    const two = `o${++n}`; on(two); put("notes", "notes one"); const id = ws.create("Work"), index = team.indexId(id); ws.assign(id, "notes", true); await team.share(id, relay); await go(two);
    const text = shareText(library.shareOf(index)!);
    on(b); await library.join(text, "Ben"); const m = library.shareOf(index)!.me;
    await go(two); await library.admit(index, m, "editor"); await go(two); await go(b); await go(b);
    ws.assign(id, "notes", true); // as an own device's record does
    on(b); put("notes", "notes one", "unsent");
    on(f.a); await end(f); await go(f.a);
    for (let i = 0; i < 3; i++) await go(b);
    expect(texts("notes")).toContain("unsent"); expect(lost()).toEqual([]);
    await go(two); expect(texts("notes")).toContain("unsent");
  });
  it.each([true, false])("may edit again: in each app nothing goes out unasked, each line is asked about once, a yes or a no is final (the apps' rounds as a reader went through: %s)", async (through) => {
    const f = await family("notes", "trips");
    on(f.b); put("notes", "notes one", "yes", "no"); put("trips", "trips one", "t");
    on(f.a); await library.admit(f.index, f.m, "viewer"); await go(f.a);
    if (through) await go(f.b); else { on(f.b); await library.syncShared(f.index); team.settle(f.index); } // the list came, then the line broke
    on(f.a); await library.admit(f.index, f.m, "editor"); await go(f.a);
    for (let i = 0; i < 3; i++) for (const d of [f.b, f.a]) { await go(d); expect([d, texts("notes"), texts("trips")]).toEqual([d, ["notes one"], ["trips one"]]); }
    on(f.b); const open = asked().filter((c) => c.cell === "text"), of = (s: string) => open.find((c) => c.other === s)!.id!;
    expect(open.map((c) => [c.app, c.other]).sort()).toEqual([["notes", "no"], ["notes", "yes"], ["trips", "t"]]);
    library.settle(of("yes"), "other"); library.settle(of("no"), "keep"); library.settle(of("t"), "other"); expect(asked()).toEqual([]);
    for (let i = 0; i < 2; i++) { await go(f.b); await go(f.a); }
    for (const d of [f.a, f.b]) { on(d); expect([texts("notes"), texts("trips"), asked()]).toEqual([["notes one", "yes"], ["t", "trips one"], []]); }
    on(f.b); put("notes", "notes one", "yes", "new"); await go(f.b); await go(f.a); expect(texts("notes")).toEqual(["new", "notes one", "yes"]); // from then on as any editor
  });
  it("somebody deletes ten rows: the owner is told, and has the state from before", async () => {
    const f = await family("notes");
    on(f.a); put("notes", ...Array.from({ length: 12 }, (_, i) => `row ${i}`)); await go(f.a); await go(f.b);
    on(f.b); put("notes", "row 0"); await go(f.b); await go(f.a);
    expect(texts("notes")).toEqual(["row 0"]);
    expect(told().join()).toMatch(/11 rows were deleted in notes/);
    expect(JSON.stringify(library.history("notes").find((h) => h.why === team.MANY)?.data)).toContain("row 11");
  });
  it("someone removed while the owner's move is cut off after the close: the apps come along by themselves", async () => {
    const f = await family("notes"), c = `x${n}`; on(f.a); const text = shareText(library.shareOf(f.index)!);
    on(c); await library.join(text, "Cara"); const m = library.shareOf(f.index)!.me;
    await go(f.a); await library.admit(f.index, m, "editor"); await go(f.a); await go(c); await go(c);
    put("notes", "notes one", "from Cara"); await go(c);
    on(f.a); const was = library.setShare; library.setShare = () => { throw new Error("app closed"); };
    await library.removeMember(f.index, [f.m]).catch(() => undefined); library.setShare = was;
    await go(f.a); expect(texts("notes")).toEqual(["from Cara", "notes one"]);
    put("notes", "notes one", "from Cara", "after"); await go(f.a); await go(c); await go(c);
    expect(texts("notes")).toEqual(["after", "from Cara", "notes one"]);
    await go(f.b); expect(library.shareOf(f.index)).toBeNull(); expect(JSON.stringify([...store()])).not.toContain("after");
  });
});

describe("a device managed for the workspace (ADR 0172)", () => {
  /** Ben's device takes the workspace's rules: its apps are the workspace's, not his. */
  const managed = async () => {
    const f = await family("notes"), k = keygen(); on(f.b); put("own", "stays");
    expect(takeRules(sign({ v: 1 as const, ws: f.id, wsName: "Family", holds: ["notes", f.index], by: "Asha", to: "me", n: 1, group: "g", name: "G", limits: { scope: "workspace" as const } }, k.secret), k.key, "me")).toBe("");
    put("notes", "notes one", "last words"); return f;
  };
  const nothingOf = (f: { index: string; id: string }) => { expect(library.ids()).toEqual(["own"]); expect(library.shareOf(f.index)).toBeNull(); expect(library.trash()).toEqual([]); expect(ws.known(f.id)).toBe(false); expect(JSON.stringify([...store()])).not.toMatch(/last words|notes one/); expect(texts("own")).toEqual(["stays"]); };
  it("leaving sends what wasn't sent, then the workspace's data goes and his own stays", async () => {
    const f = await managed(); on(f.b); const { eraseWorkspace } = await import("@utopia/native/erase");
    await team.handIn(f.id); expect(await eraseWorkspace(f.id)).toEqual([]); team.drop(f.id);
    nothingOf(f); await go(f.a); expect(texts("notes")).toEqual(["last words", "notes one"]);
  });
  it("without a connection nothing is left or erased", async () => {
    const f = await managed(), real = globalThis.fetch; on(f.b); globalThis.fetch = (async () => { throw new TypeError("offline"); }) as typeof fetch;
    try { await expect(team.handIn(f.id)).rejects.toThrow(); } finally { globalThis.fetch = real; }
    expect(texts("notes")).toEqual(["last words", "notes one"]); expect(library.shareOf(f.index)).toBeTruthy();
  });
  it("removed by the owner: the data goes, unsent changes too, and his own stays", async () => {
    const f = await managed(); on(f.a); await library.removeMember(f.index, [f.m]); await go(f.b); nothingOf(f);
  });
});
// What the front desk asked for before SHARE-text-lost closes. Last in this file: a restart loads the modules anew.
describe("somebody else changed the same text, and this person may only read now", () => {
  const MINE = "My own words, Straße 🌿\nand a second line with \"quotes\": zebrafish77", HERS = "her words: kingfisher88";
  /** The app as it starts again: every module loaded anew over the same storage. */
  const restarted = async (d: string) => { on(d); vi.resetModules(); const { library: l } = await import("@utopia/device/device"); l.syncSoon = (() => undefined) as never; return { l, compare: (await import("@utopia/sync/conflicts")).compare, everyShare: (await import("@utopia/device/shareRounds")).everyShare }; };
  /** Everything the relay holds since `had`, opened with the keys everybody in the share has; one that doesn't open fails the test. */
  const onRelay = (code: string, had: Set<string>, word: { id: string; key: Uint8Array }) => {
    const s = space(code), ask = { id: shaHex(new Uint8Array([...s.key, 2]), 32), key: sha256(new Uint8Array([...s.key, 3])) }, dir = process.env.RELAY_DIR!; // the share's space and its owner's inbox (shared.ts `inbox`); `word`: where the owner tells this member the list
    const files = readdirSync(dir).filter((f) => f.endsWith(".json") && !had.has(f)); expect(files.length).toBeGreaterThan(0);
    return files.flatMap((f) => {
      const at = [s, ask, word].find((x) => f.includes(x.id)); if (!at) throw new Error(`the relay holds ${f}, which is neither the share, its inbox nor the owner's word`);
      const x = JSON.parse(readFileSync(join(dir, f), "utf8")) as { rev: number; blob?: string; snap?: { rev: number; blob: string }; deltas?: { rev: number; blob: string }[] };
      return [x.snap ?? { rev: x.rev, blob: x.blob! }].map((p) => JSON.stringify(open(at.key, p.blob, at.id, p.rev))).concat((x.deltas ?? []).map((p) => JSON.stringify(openDelta(at.key, p.blob, at.id, p.rev))));
    }).join("\n");
  };
  /** Where the owner leaves word for the member whose device is at hand (shared.ts `box`). */
  const wordFor = () => { const c = library.shareOf("notes")!, k = dh(c.key, c.owner); return { id: shaHex(new Uint8Array([...k, 4]), 32), key: sha256(new Uint8Array([...k, 5])) }; };
  const diskOf = (d: string) => [...disks.get(d)!.values()].join("\n");
  const clash = async () => {
    const had = new Set(readdirSync(process.env.RELAY_DIR!)), f = await pair();
    on(f.b); put("notes", MINE); const word = wordFor();
    on(f.a); const { code } = library.shareOf("notes")!; put("notes", HERS); await role(f.a, f.m, "viewer"); await go(f.a);
    return { ...f, code, had, word };
  };
  const kept = (l: typeof library) => l.conflicts().filter((c) => !c.done).map((c) => [c.other, c.keep]);

  it("the own text is whole in Conflicts, also after a restart and more rounds, and reaches neither the other device nor the relay", async () => {
    const f = await clash();
    const nowhere = () => { for (const x of [diskOf(f.a), onRelay(f.code, f.had, f.word)]) { expect(x).toContain("kingfisher88"); expect(x).not.toContain("zebrafish77"); } };
    for (let i = 0; i < 3; i++) { await go(f.b); nowhere(); await go(f.a); nowhere(); }
    on(f.b); expect(texts("notes")).toEqual([HERS]); expect(kept(library)).toEqual([[MINE, HERS]]);
    const { l, compare, everyShare: rounds } = await restarted(f.b);
    expect(l).not.toBe(library); expect(kept(l)).toEqual([[MINE, HERS]]);
    const q = l.conflicts().find((c) => !c.done)!; expect(compare(q).fields.map((x) => [x.keep, x.other])).toEqual([[HERS, MINE]]); // what the Conflicts screen shows
    expect(() => l.settle(q.id!, "other")).toThrow(/You can read notes, not change it/); // a reader looks and copies; nothing goes out by an answer
    for (let i = 0; i < 3; i++) { on(f.b); await rounds(); expect(kept(l)).toEqual([[MINE, HERS]]); nowhere(); await go(f.a); nowhere(); }
  });
  it.each(["the owner leaves, so the share ends", "the member leaves"])("%s, while the member has text that was never sent: it stays with them, also after a restart, and the other never gets it", async (who) => {
    const had = new Set(readdirSync(process.env.RELAY_DIR!)), f = await pair();
    on(f.b); const { code } = library.shareOf("notes")!, word = wordFor(); put("notes", "one", MINE);
    if (who === "the member leaves") { await role(f.a, f.m, "viewer"); await go(f.b); expect(onRelay(code, had, word)).not.toContain("zebrafish77"); await library.leave("notes"); }
    else { on(f.a); await library.leave("notes"); await go(f.b); await go(f.b); }
    expect(library.shareOf("notes")).toBeNull(); expect(texts("notes")).toEqual([MINE, "one"]);
    const { l, everyShare: rounds } = await restarted(f.b); await rounds();
    expect((l.data("notes") as { items: { text: string }[] }).items.map((x) => x.text).sort()).toEqual([MINE, "one"]);
    await go(f.a); expect(texts("notes")).toEqual(["one"]); expect(diskOf(f.a)).not.toContain("zebrafish77"); expect(onRelay(code, had, word)).not.toContain("zebrafish77");
  });
  it("the note says that somebody else changed it and that the own text is in Conflicts, and names no device", async () => {
    const f = await clash(); for (let i = 0; i < 3; i++) await go(f.b);
    const said = told().filter((x) => /changed/.test(x) && !/the others don't have/.test(x)); expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^Somebody else changed .*notes/); expect(said[0]).toMatch(/Yours is kept.*Conflicts/); expect(said[0]).not.toMatch(/device|zebrafish77|kingfisher88/i);
  });
});

describe("the name the others see", () => {
  it("is the one given in Settings › You, not the device's, for a link, a short road and a workspace of one's own", async () => {
    const a = `o${++n}`, b = `m${n}`;
    on(a); setMyName("Asha K"); put("notes", "one"); const id = ws.create("Club"); put("lists", "x"); ws.assign(id, "lists", true); await team.share(id, relay);
    const owner = `p${n}`; on(owner); put("notes", "one"); await library.share("notes", relay); const text = shareText(library.shareOf("notes")!);
    on(b); setMyName("Ben K"); await followCode("share", text);
    expect(library.shareOf("notes")!.name).toBe("Ben K");
    on(a); expect(library.shareOf(team.indexId(id))!.name).toBe("Asha K");
    put("by-code", "y"); await shareCode("by-code", relay); expect(library.shareOf("by-code")!.name).toBe("Asha K");
  });
  it("without one is the kind of device, never the name it has, whoever starts it: a link, a command, Storage", async () => {
    try {
      const a = `o${++n}`, b = `m${n}`; on(a); setHardware({ name: "Asha's own phone", model: "Phone 9" });
      put("notes", "one"); await shareCode("notes", relay); const text = shareText(library.shareOf("notes")!);
      expect(library.shareOf("notes")!.name).toBe("Phone 9");
      on(b); await followCode("share", text);
      expect(library.shareOf("notes")!.name).toBe("Phone 9");
      setHardware({ name: "Asha's own phone" }); expect(nameForOthers()).not.toContain("Asha");
    } finally { setHardware({}); }
  });
  it("goes with the content too, also where an older Utopia said the device's own; one's own devices still see that", async () => {
    try {
      const a = `o${++n}`; on(a); setHardware({ name: "Asha's own phone", model: "Phone 9" });
      put("notes", "one"); await library.share("notes", relay); const c = library.shareOf("notes")!;
      const there = async () => { const s = shared.space(c.code), at = await shared.pull(c.relay, s); return JSON.stringify(at.t); };
      expect(await there()).toContain("Phone 9"); expect(await there()).not.toContain("Asha");
      expect(JSON.stringify(library.nearWire())).toContain("Asha's own phone");
      crdt.identify(localStorage.getItem("utopia:deviceId")!, "Asha's own phone"); // as it was before: one name for all
      const own = vi.spyOn(crdt, "identify").mockImplementation(() => undefined);
      put("notes", "one", "two"); await library.syncShared("notes"); expect(await there()).toContain("Asha");
      own.mockRestore(); library.nearWire(); // nothing is changed here since
      await library.syncShared("notes"); expect(await there()).not.toContain("Asha");
      const before = (await shared.pull(c.relay, shared.space(c.code))).rev; await library.syncShared("notes");
      expect((await shared.pull(c.relay, shared.space(c.code))).rev).toBe(before); // said once
    } finally { vi.restoreAllMocks(); setHardware({}); }
  });
});
