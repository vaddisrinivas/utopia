// The share's rounds that run by themselves (every 20 seconds while the app is open): next to nothing while nothing is new, and nothing seen later for it.
// Loopback relay; every device has a copy of the library and a storage of its own, as separate programs do.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { order, shareText } from "@utopia/runtime/session/shared";
import { newCode } from "@utopia/runtime/session/sync";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), dropSecret: async (n: string) => void globalThis.localStorage.removeItem(`utopia:${n}`), secretStays: async (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) !== null }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.mock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
type Net = (u: string, o?: RequestInit) => Promise<Response> | undefined;
/** `answer`: instead of the relay's. `stays`: a key nothing takes away. `files`: its folder. */
type Dev = { disk: Map<string, string>; prog: Prog; reads: string[]; writes: string[]; asked: string[]; answer?: Net; stays?: string; files?: Map<string, string> };
// Whose turn it is goes with the work itself: what a device still does after its turn reaches its own storage, never the next one's.
const turn = new AsyncLocalStorage<Dev>(), nobody = { disk: new Map(), reads: [], writes: [], asked: [] } as unknown as Dev, me = () => turn.getStore() ?? nobody;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => (me().reads.push(k), me().disk.get(k) ?? null), setItem: (k: string, v: string) => (me().writes.push(k), void me().disk.set(k, String(v))), removeItem: (k: string) => void (k !== me().stays && me().disk.delete(k)), clear: () => me().disk.clear(), key: (i: number) => [...me().disk.keys()][i] ?? null, get length() { return me().disk.size; } } });
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
vi.mock("@utopia/sync/store", async (orig) => ({ ...(await orig<object>()), openFolder: async () => { const f = me().files; return f ? { name: "test", list: async () => [...f.keys()], read: async (k: string) => f.get(k) ?? null, write: async (k: string, t: string) => void f.set(k, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (k: string) => void f.delete(k) } : null; } }));
async function program() {
  vi.resetModules();
  const { library } = await import("@utopia/device/device"), { door } = await import("@utopia/device/shareDoor"), { everyShare, pollShare } = await import("@utopia/device/shareRounds"), { rulesChanged } = await import("@utopia/net/rules");
  library.syncSoon = (() => undefined) as never; // rounds happen when a test asks for one
  return { library, door, everyShare, pollShare, rulesChanged };
}
type Prog = Awaited<ReturnType<typeof program>>;
const progs: Prog[] = [];
/** A new device, running in the `i`-th copy. */
const device = (i: number): Dev => { const d: Dev = { disk: new Map(), prog: progs[i]!, reads: [], writes: [], asked: [] }; turn.run(d, d.prog.rulesChanged); return d; };
const asDevice = <T extends object>(d: Dev, o: T): T => new Proxy(o, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...a: unknown[]) => turn.run(d, () => v.apply(l, a)) : v; } });
/** The device's library and its door, each call as that device. */
const on = (d: Dev) => asDevice(d, d.prog.library), door = (d: Dev) => asDevice(d, d.prog.door);

const make = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const put = (d: Dev, ...text: string[]) => { if (!on(d).get("notes")) on(d).install(make("notes")); on(d).save("notes", { items: text.map((t, i) => ({ id: `notes${i}`, text: t })) }); };
const texts = (d: Dev) => ((on(d).data("notes") as { items: { text: string }[] } | undefined)?.items ?? []).map((x) => x.text).sort();

const real = globalThis.fetch;
globalThis.fetch = (async (u: string, o?: RequestInit) => { const d = me(); d.asked.push(`${o?.method ?? "GET"} ${String(u).replace(/^.*\/s\//, "").replace(/^\w+/, (x) => x.slice(0, 4))}`); return d.answer?.(String(u), o) ?? real(u, o); }) as typeof fetch;
let relay = "", server: { close(): void };
beforeAll(async () => {
  for (let i = 0; i < 3; i++) progs.push(await program());
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-dev-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  (r as unknown as import("node:http").Server).keepAliveTimeout = 0; // a connection closed while the machine is busy is no news about the relay
  server = r;
});
afterAll(() => server.close());

/** An owner and an editor on one shared app, both up to date. */
const pair = async () => {
  const a = device(0), b = device(1);
  put(a, "one"); await on(a).share("notes", relay, "Asha"); await on(b).join(text(a), "Ben"); const m = on(b).shareOf("notes")!.me;
  await go(a); await on(a).admit("notes", m, "editor"); await go(b); await go(b);
  return { a, b, m };
};
const text = (d: Dev) => shareText(on(d).shareOf("notes")!), go = (d: Dev, asked = false) => turn.run(d, () => d.prog.everyShare(asked)), poll = (d: Dev) => turn.run(d, () => Promise.resolve(d.prog.pollShare("notes")));
/** What `f` made `d` read, write and ask for. */
const during = async (d: Dev, f: () => Promise<unknown>) => { d.reads = []; d.writes = []; d.asked = []; await f(); return { writes: d.writes.filter((k) => k !== "utopia:egress"), own: d.reads.filter((k) => /^utopia:(crdt|syncBase|unsent)$/.test(k)), asked: d.asked, whole: d.asked.filter((x) => !x.startsWith("GET") || !x.includes("?since=")) }; };
const KEPT = /shareBase|:data:|crdt|syncBase|unsent|syncRev/, FULL = "utopia:shareBase:notes"; // a round in full writes down what the share holds
/** Everybody has heard everything: the next one by itself finds nothing to do. */
const still = async (...ds: Dev[]) => { for (let i = 0; i < 3; i++) for (const d of ds) await poll(d); for (const d of ds) expect((await during(d, () => poll(d))).writes, "control: it is still").not.toContain(FULL); };

describe("a share's round that runs by itself", () => {
  it("costs one question a space while nothing is new, on the owner's device and on a member's", async () => {
    const { a, b } = await pair(); await still(a, b);
    for (const d of [a, b]) for (const f of [() => poll(d), () => go(d)]) {
      const x = await during(d, f);
      expect(x.writes.filter((k) => KEPT.test(k))).toEqual([]);
      expect(x.asked.length).toBeGreaterThan(0); expect(x.asked.filter((q) => !q.startsWith("GET"))).toEqual([]);
      expect(new Set(x.asked).size).toBe(x.asked.length); // each once
    }
  });
  it("after a round that brought only a changed right the next one is in full too: what was learned may have a second step", async () => {
    const { a, b, m } = await pair(); await still(a, b); await on(a).admit("notes", m, "viewer"); await poll(b); expect(on(b).sharedBase("notes").members?.[m]?.role).toBe("viewer");
    expect((await during(b, () => poll(b))).writes).toContain(FULL);
  });
  it("sends what was typed here with the very next one, and the other device has it with its next", async () => {
    const { a, b } = await pair(); await still(a, b);
    put(b, "one", "two"); await poll(b); await poll(a); expect(texts(a)).toEqual(["one", "two"]);
    put(a, "one", "two", "three"); await poll(a); await poll(b); expect(texts(b)).toEqual(["one", "three", "two"]);
  });
  it("sees somebody asking to join, a changed right, an order and a removal with the very next one", async () => {
    const { a, b, m } = await pair(), c = device(2); await still(a, b);
    await on(c).join(text(a), "Cleo"); const who = on(c).shareOf("notes")!.me; await poll(a); expect(Object.keys(on(a).shareAsks("notes"))).toContain(who);
    await still(a, b); await on(a).admit("notes", m, "viewer"); await poll(b); expect(on(b).sharedBase("notes").members?.[m]?.role).toBe("viewer");
    await still(a, b); const o = on(a).shareOf("notes")!, list = on(a).sharedBase("notes");
    await turn.run(a, () => order(o, list, { id: m, key: list.members![m]!.key }, () => ({ orders: [{ id: "x" }] })));
    expect((await during(b, () => poll(b))).whole.length).toBeGreaterThan(1); // read in full, not only asked about
    await still(a, b); await on(a).removeMember("notes", [m]); await poll(b); expect(on(b).shareOf("notes")).toBeNull();
  });
  describe.each([["the open app's next round", (d: Dev) => poll(d)], ["the round after a sync", (d: Dev) => go(d)], ["Sync now", (d: Dev) => on(d).syncShared("notes")]] as const)("%s", (_, look) => {
    it.each(["just shared", "shared and calm for long", "shared, and the program started anew"])("shows somebody at the door of an app %s, with nobody in it yet", async (when) => {
      const a = device(0), b = device(1); put(a, "one"); await on(a).share("notes", relay, "Asha");
      if (when.includes("calm")) for (let i = 0; i < 6; i++) await poll(a);
      if (when.includes("anew")) { a.prog = progs[2]!; turn.run(a, a.prog.rulesChanged); await poll(a); }
      await on(b).join(text(a), "Ben"); await look(a); expect(Object.keys(on(a).shareAsks("notes"))).toEqual([on(b).shareOf("notes")!.me]);
    });
    it("shows who came while a round was under way, after the door was looked at", async () => {
      const a = device(0), b = device(1); put(a, "one"); await on(a).share("notes", relay, "Asha"); await still(a); put(a, "one", "two"); let came = false;
      a.answer = (u, o) => (o?.method === "PUT" && !came ? ((came = true), turn.run(b, () => on(b).join(text(a), "Ben")).then(() => real(u, o))) : undefined);
      await poll(a); a.answer = undefined; expect(came).toBe(true); await look(a); expect(Object.keys(on(a).shareAsks("notes"))).toEqual([on(b).shareOf("notes")!.me]);
    });
    it("shows a member's first entry, a member who left, and an answer to an offer", async () => {
      const { a, b, m } = await pair(); await still(a, b); put(b, "one", "two"); await on(b).syncShared("notes"); await look(a); expect(texts(a)).toEqual(["one", "two"]);
      await still(a, b); await door(a).offer("notes", m); await poll(b); await still(a, b); const offer = () => on(a).sharedBase("notes").members?.[m]?.offer; expect(offer(), "control: offered").toBeTruthy(); await door(b).answer("notes", false); await look(a); expect(on(a).sharedBase("notes").members?.[m]?.role).toBe("editor"); expect(offer()).toBeUndefined();
      await still(a, b); await on(b).leave("notes"); await look(a); expect(Object.keys(on(a).sharedBase("notes").members ?? {})).not.toContain(m);
    });
  });
  it("never runs twice at once; what is typed while one runs goes with the one after it, and a person's press waits for neither", async () => {
    const { a, b } = await pair(); await still(a, b);
    let free = () => undefined as void, puts = 0; const stuck = new Promise<void>((ok) => (free = ok)); put(b, "one", "two");
    b.answer = (u, o) => (o?.method === "PUT" && !puts++ ? stuck.then(() => real(u, o)) : undefined); // what the first one sends hangs
    const first = poll(b), more = [poll(b), poll(b)]; await vi.waitFor(() => expect(puts).toBe(1), 30_000);
    await new Promise((ok) => setTimeout(ok, 300)); expect(puts).toBe(1);
    await on(b).syncShared("notes"); expect(puts).toBe(2); // pressed: there and back while the first still hangs
    put(b, "one", "two", "three"); free(); await Promise.all([first, ...more]); await poll(a);
    expect(texts(a)).toEqual(["one", "three", "two"]);
  });
  it.each(["the stand-in's claim", "the yes to an offer"])("hears %s as soon as without it: each round asks one of the people named, so with two of them within two", async (what) => {
    const { a, b, m } = await pair(), c = device(2); await on(c).join(text(a), "Cleo"); const who = on(c).shareOf("notes")!.me;
    await poll(a); await on(a).admit("notes", who, "editor"); await door(a).standIn("notes", m); await door(a).offer("notes", who);
    for (let i = 0; i < 5; i++) for (const d of [a, b, c]) await poll(d);
    if (what.includes("claim")) { await door(b).takeOver("notes"); for (let i = 0; i < 2; i++) await poll(a); expect(door(a).standing("notes").claim).toBeTruthy(); }
    else { await door(c).answer("notes", true); for (let i = 0; i < 2; i++) await poll(a); expect(on(a).shareOf("notes")!.role).not.toBe("owner"); }
  });
  it("sees who asks by an invitation, made before all was still, with the very next one", async () => {
    const { a, b } = await pair(), c = device(2), { link } = await door(a).invite("notes"); await still(a, b);
    await on(c).join(link, "Cleo").catch(() => undefined); const who = on(c).shareOf("notes")!.me;
    await poll(a); expect(Object.keys(on(a).shareAsks("notes"))).toContain(who); await on(a).admit("notes", who, "editor"); await poll(c); expect(texts(c)).toEqual(["one"]);
  });
  it.each(["the relay", "a folder"])("sends on with the very next one what came from another device of one's own over %s", async (way) => {
    const { a, b } = await pair(), t = device(2), code = newCode(), files = new Map<string, string>();
    const own = async (d: Dev) => { d.files = way === "a folder" ? files : undefined; await (d.files ? on(d).syncFolder() : on(d).syncRelay()); d.files = undefined; };
    for (const d of [b, t]) { on(d).setSync({ relay, code }); await own(d); }
    for (const d of [b, t, b, t]) await own(d);
    await still(a, b); expect(texts(t)).toEqual(["one"]); put(t, "one", "from the tablet"); await own(t); await own(b);
    await poll(b); await poll(a); expect(texts(a)).toEqual(["from the tablet", "one"]);
    await still(a, b); await own(b); await own(b); expect((await during(b, () => poll(b))).writes.filter((k) => KEPT.test(k))).toEqual([]); // and it is still again
  });
  it("a relay that answers with an error, or with an older state, is not one where nothing changed", async () => {
    const { a, b } = await pair(); await still(a, b); put(a, "one", "two"); await poll(a);
    b.answer = async () => new Response("no", { status: 500 }); await expect(poll(b)).rejects.toThrow(/500/); b.answer = undefined;
    await poll(b); expect(texts(b)).toEqual(["one", "two"]);
    for (const d of [a, b]) { // each space in turn is one behind what was read there
      await still(a, b); const spaces = (await during(d, () => poll(d))).asked.filter((x) => x.includes("?since=")); expect(spaces.length).toBeGreaterThan(0);
      for (const x of spaces) {
        await still(a, b); let once = true; const at = Number(x.split("=")[1]);
        d.answer = (u) => (once && u.includes(`/s/${x.slice(4, 8)}`) ? ((once = false), Promise.resolve(Response.json({ rev: at - 1, deltas: [] }))) : undefined);
        const got = await during(d, () => poll(d).catch(() => undefined)); d.answer = undefined; expect(got.whole.length, x).toBeGreaterThan(0); // in full: what the relay lost is put back by such a round
      }
    }
  });
  it("goes on after a round that learned something: that what was typed here will never be sent is said with the one after", async () => {
    const { a, b, m } = await pair(); await still(a, b); put(b, "one", "two"); await on(a).admit("notes", m, "viewer");
    await poll(b); await poll(b); expect(on(b).inbox().filter((x) => /the others don't have/.test(x.body))).toHaveLength(1); expect(texts(b)).toEqual(["one", "two"]);
  });
  it("runs again when something it sent has had no answer, and as long as that is so", async () => {
    const { a, b } = await pair(); await still(a, b); const out = "utopia:shareOut:notes";
    b.disk.set(out, "{}"); expect((await during(b, () => poll(b))).writes).toContain(FULL);
    await still(a, b); b.stays = out; b.disk.set(out, "{}"); for (let i = 0; i < 3; i++) expect((await during(b, () => poll(b))).writes, `round ${i + 1}`).toContain(FULL);
  });
  it("lets a person's own round finish first: a first upload has none beside it, however often the open app asks meanwhile", async () => {
    const a = device(0); put(a, "one"); let free = () => undefined as void, puts = 0; const stuck = new Promise<void>((ok) => (free = ok));
    a.answer = (u, o) => (o?.method === "PUT" && !puts++ ? stuck.then(() => real(u, o)) : undefined); // the upload takes long
    const mine = on(a).share("notes", relay, "Asha"); await vi.waitFor(() => expect(puts).toBe(1), 30_000); a.asked = [];
    const ticks = Array.from({ length: 5 }, () => poll(a)); await new Promise((ok) => setTimeout(ok, 500)); expect(a.asked).toEqual([]);
    free(); await mine; await Promise.all(ticks); expect(on(a).shareSent("notes")).toBe(true);
  });
  it.each(["is out", "hangs without an answer", "waits for one that hangs"])("sharing another app goes out at once while an automatic round %s", async (what) => {
    const { a, b } = await pair(); await still(a, b); put(b, "one", "two"); await poll(b); on(a).install(make("list")); on(a).save("list", { items: [{ id: "x" }] });
    let free = () => undefined as void, n = 0; const stuck = new Promise<void>((ok) => (free = ok)), space = (await during(a, () => poll(a))).asked.at(-1)!.slice(4, 8);
    put(a, "one", "two", "three"); a.answer = (u, o) => (u.includes(`/s/${space}`) ? (n++, stuck.then(() => real(u, o))) : undefined); // the share there was before
    const auto = [go(a), ...(what.startsWith("waits") ? [go(a), poll(a)] : [])]; await vi.waitFor(() => expect(n).toBeGreaterThan(0), 30_000);
    const t = Date.now(), mine = on(a).share("list", relay, "Asha").then(() => "out"); if (what === "is out") setTimeout(free, 100);
    expect(await Promise.race([mine, new Promise((ok) => setTimeout(() => ok("waits"), 20_000))])).toBe("out"); expect(on(a).shareSent("list")).toBe(true); expect(Date.now() - t).toBeLessThan(20_000);
    free(); await Promise.all(auto); await poll(b); expect(texts(b)).toEqual(["one", "three", "two"]);
  });
  it("a first upload is sent once, not again by the rounds of the open app: nothing is refused", async () => {
    const a = device(0); put(a, "one"); let refused = 0, puts = 0;
    a.answer = (u, o) => (o?.method === "PUT" ? (puts++, new Promise((ok) => setTimeout(ok, 200)).then(() => real(u, o)).then((r) => { if (r.status === 409) refused++; return r; })) : undefined);
    const tick = setInterval(() => void poll(a)?.catch(() => undefined), 20); try { await on(a).share("notes", relay, "Asha"); } finally { clearInterval(tick); } await poll(a);
    expect(refused).toBe(0); expect(puts).toBe(1);
  });
  it("a press runs in full though nothing is new, and so does one by itself after five minutes", async () => {
    const { a, b } = await pair(); await still(a, b);
    expect((await during(b, () => on(b).syncShared("notes"))).writes).toContain(FULL);
    expect((await during(b, () => go(b, true))).writes).toContain(FULL);
    await still(b); const now = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => now + 6 * 60_000);
    try { expect((await during(b, () => poll(b))).writes).toContain(FULL); } finally { vi.restoreAllMocks(); }
  });
});
// The share's space and the person's own hold the same app, each with the fields in an order of its own: the one's round must not count as a change for the other's.
it.each(["the share", "the own devices"])("an app that is shared and also synced to one's own devices comes to rest when %s and the other brought a new field each", async (first) => {
  const { a, b } = await pair(), c = device(2), code = newCode(), add = (d: Dev, o: object) => on(d).save("notes", { ...on(d).data("notes"), ...o } as never);
  const round = async (d: Dev) => { let asked = 0; d.prog.library.syncSoon = (() => void asked++) as never; const kept = on(d).history("notes").length; await on(d).sync(); await new Promise((r) => setTimeout(r, 50)); d.prog.library.syncSoon = (() => undefined) as never; return { asked, kept: on(d).history("notes").length - kept }; };
  on(a).setSync({ relay, code } as never); await round(a); on(c).setSync({ relay, code } as never); await round(c); await round(a); await still(a, b);
  add(b, { zeta: 1, nest: { z: 1 } }); await poll(b); add(c, { omega: 1, nest: { o: 1 } }); await turn.run(c, () => c.prog.library.syncRelay());
  if (first === "the share") await poll(a);
  for (let i = 0; i < 4; i++) await round(a);
  expect(on(a).data("notes")).toMatchObject({ zeta: 1, omega: 1 });
  for (let i = 0; i < 3; i++) expect(await round(a), `round ${i + 1}`).toEqual({ asked: 0, kept: 0 });
});
