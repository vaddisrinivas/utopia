// ADR 0167: who owns a share when it is handed over, when the owner's devices are lost, and when two say it is theirs (H1, H7). Real devices' code on a loopback relay,
// a storage per device; the list of one's own devices is set by hand here (its own rules: test/devicekeys.test.ts).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { shareText } from "@utopia/runtime/session/shared";
import { keygen, keyOf } from "@utopia/spec/sign";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
const mine = { list: {} as Record<string, string[]>, key: {} as Record<string, string>, me: "" }; // which devices each device has on its list
vi.mock("@utopia/sync/devicesync", async (orig) => ({ ...(await orig<object>()), passRoots: () => mine.list[mine.me] ?? [], passSigner: () => mine.key[mine.me] ?? null }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
const on = (d: string) => { mine.me = d; return (store = disks.get(d) ?? disks.set(d, new Map()).get(d)!); };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
const { library } = await import("@utopia/device/device");
const { door, REFUSE_FOR } = await import("@utopia/device/shareDoor");
const { peopleState } = await import("@utopia/device/sharePeople");
const { everyShare } = await import("@utopia/device/shareRounds");
const { takeNotes, myNotes } = await import("@utopia/device/ownNotes");
const ws = await import("@utopia/device/workspace");
const team = await import("@utopia/device/workspaceShare");
library.syncSoon = (() => undefined) as never;

const make = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const put = (id: string, ...text: string[]) => { if (!library.get(id)) library.install(make(id)); library.save(id, { items: text.map((t) => ({ id: t, text: t })) }); };
const texts = (id: string) => ((library.data(id) as { items: { text: string }[] } | undefined)?.items ?? []).map((x) => x.text).sort();
const add = (id: string, t: string) => put(id, ...texts(id), t);
const told = () => library.inbox().map((x) => x.title).join(" | ");
let relay = "", n = 0, server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-own-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
afterEach(() => vi.useRealTimers());
const go = async (...ds: string[]) => { for (const d of ds) { on(d); await everyShare(); } };
const share = (id = "notes") => library.shareOf(id)!;
/** Asha's phone shares notes; Ben and Cara may edit. */
async function three() {
  const a = `phone${++n}`, b = `ben${n}`, c = `cara${n}`;
  on(a); put("notes", "one"); await library.share("notes", relay, "Asha"); const text = shareText(share());
  const ids: string[] = [];
  for (const [d, name] of [[b, "Ben"], [c, "Cara"]]) { on(d); await library.join(text, name); ids.push(share().me); }
  await go(a); for (const m of ids) await library.admit("notes", m, "editor");
  await go(a, b, c, b, c);
  return { a, b, c, ben: ids[0], cara: ids[1] };
}
it("a member without a name is a device in the person's language, also in the question before removing it", async () => {
  const { hook } = await import("@utopia/util/say"), was = hook.w;
  const { a, ben } = await three();
  on(a);
  const base = library.sharedBase("notes"), of = vi.spyOn(library, "sharedBase").mockReturnValue({ ...base, members: { ...base.members, [ben]: { ...base.members![ben]!, name: "" } } } as never);
  hook.w = (s, v) => was(s.replace("Device {code}", "Gerät {code}"), v);
  try {
    const row = (peopleState({ id: "notes" }).shared[0] as unknown as { members: { m: string; title: string; manage: { title: string }[] }[] }).members.find((x) => x.m === ben)!;
    expect(row.title).toMatch(/^Gerät /);
    expect(row.manage[0]!.title).toMatch(/^Remove Gerät /);
  } finally { hook.w = was; of.mockRestore(); }
});
/** Asha's tablet and phone know each other; the tablet has the phone's apps through their own sync. */
async function withTablet() {
  const f = await three(), t = `tablet${n}`, [kp, kt] = [keygen(), keygen()], both = [kp.key, kt.key];
  Object.assign(mine.key, { [f.a]: kp.secret, [t]: kt.secret }); Object.assign(mine.list, { [f.a]: both, [t]: both });
  on(t); put("notes", "one");
  const swap = () => { on(f.a); const x = structuredClone(myNotes()); on(t); const y = structuredClone(myNotes()); takeNotes(x); on(f.a); takeNotes(y); };
  await go(f.a); swap(); await go(t); swap(); await go(f.a, t, t, f.b, f.c, f.b, f.c);
  return { ...f, t, swap, tabletKey: keyOf(kt.secret), phoneKey: keyOf(kp.secret) };
}
/** Asha removes the phone from her devices, on the tablet. */
const removePhone = (f: { t: string; tabletKey: string }) => { mine.list[f.t] = [f.tabletKey]; };

describe("handing over", () => {
  it("an app: after the yes the new owner decides, everything is there, and the others follow without a link", async () => {
    const f = await three();
    on(f.c); add("notes", "from Cara"); await go(f.c);
    on(f.a); await door.offer("notes", f.ben); await go(f.b);
    const card = () => peopleState({ id: "notes" }).shared[0] as { offered: unknown[]; wait: { text: string }[] };
    expect([card().offered.length, card().wait]).toEqual([1, []]); await door.answer("notes", true);
    expect([card().offered.length, card().wait[0]?.text]).toEqual([0, expect.stringMatching(/when their device has seen/)]);
    await go(f.a, f.b, f.b, f.c, f.a);
    on(f.b); expect(share().role).toBe("owner"); expect(texts("notes")).toEqual(["from Cara", "one"]); add("notes", "new"); await go(f.b, f.c, f.a);
    for (const d of [f.a, f.c]) { on(d); expect(share().role).toBe("editor"); expect(texts("notes")).toEqual(["from Cara", "new", "one"]); expect(told()).toMatch(/Ben owns notes now/); }
  });
  it("a workspace: its apps and their data go along", async () => {
    const f = { a: `o${++n}`, b: `n${n}` };
    on(f.a); put("notes", "one"); const id = ws.create("Family"), index = team.indexId(id); ws.assign(id, "notes", true); await team.share(id, relay); await go(f.a);
    const text = shareText(share(index)); on(f.b); await library.join(text, "Ben"); const ben = share(index).me;
    await go(f.a); await library.admit(index, ben, "editor"); await go(f.a, f.b, f.b); add("notes", "two"); await go(f.b);
    on(f.a); await door.offer(index, ben); await go(f.b); await door.answer(index, true); await go(f.a, f.b, f.b, f.a);
    on(f.b); expect(share(index).role).toBe("owner"); expect(texts("notes")).toEqual(["one", "two"]); add("notes", "three"); await go(f.b, f.a);
    on(f.a); expect(texts("notes")).toEqual(["one", "three", "two"]);
  });
  it("a no, and an offer taken back, change nothing", async () => {
    const f = await three();
    on(f.a); await door.offer("notes", f.ben); await go(f.b); await door.answer("notes", false); await go(f.a);
    expect(share().role).toBe("owner"); expect(library.sharedBase("notes").members![f.ben].offer).toBeUndefined(); expect(told()).toMatch(/doesn't want to own/);
    await door.offer("notes", f.cara); await go(f.c); on(f.a); await door.offer("notes", null);
    on(f.c); await door.answer("notes", true).catch(() => undefined); await go(f.a);
    expect(share().role).toBe("owner");
  });
  it("a yes the owner's device sees only after the offer ran out: it says so, and the offer is gone on both sides", async () => {
    const f = await three(), waits = () => (peopleState({ id: "notes" }).shared[0] as { wait: unknown[] }).wait;
    on(f.a); await door.offer("notes", f.ben); await go(f.b); await door.answer("notes", true); expect(waits()).toHaveLength(1);
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(Date.now() + 8 * 864e5);
    on(f.b); expect(waits()).toEqual([]); // nobody becomes the owner any more
    await go(f.a, f.a); expect(share().role).toBe("owner");
    expect(library.sharedBase("notes").members![f.ben].offer).toBeUndefined(); expect(told()).toMatch(/That offer has ended/); expect(told()).not.toMatch(/doesn't want to own/);
    await go(f.b); expect(library.sharedBase("notes").members![f.ben].offer).toBeUndefined();
  });
});

describe("the stand-in", () => {
  it("nothing happens for 30 days; then each member chooses; the owner who comes back reads who took it", async () => {
    const f = await three();
    on(f.a); await door.standIn("notes", f.ben); await go(f.b, f.c);
    on(f.b); await door.takeOver("notes"); await go(f.c, f.c); expect(door.standing("notes").claim!.ready).toBeUndefined();
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(Date.now() + REFUSE_FOR - 36e5); await go(f.b); expect(share().role).toBe("editor");
    vi.setSystemTime(Date.now() + 2 * 36e5); await go(f.b); expect(share().role).toBe("owner"); add("notes", "Ben as owner"); await go(f.b);
    on(f.c); add("notes", "unsent"); await go(f.c, f.c); expect(share().owner).not.toBe((on(f.b), share().owner));
    on(f.c); expect(door.standing("notes").claim!.ready).toBe(true);
    await door.follow("notes", true); await go(f.c, f.b);
    expect(texts("notes")).toEqual(["Ben as owner", "one", "unsent"]);
    await go(f.a, f.a); expect(door.standing("notes").taken).toMatchObject({ name: "Ben" }); expect(texts("notes")).toContain("one");
  });
  it("H7: a stand-in taken back counts for nothing, whatever date it claims", async () => {
    const f = await three();
    on(f.a); await door.standIn("notes", f.ben); await go(f.b, f.c);
    on(f.b); const before = new Map(store); await door.takeOver("notes"); await go(f.c, f.c);
    on(f.a); await go(f.a, f.a); await door.refuse("notes");
    disks.set(f.b, before); // a changed Utopia: it kept the old list and doesn't wait
    on(f.b); store.set("utopia:shareHeard:notes", JSON.stringify({ mine: { at: Date.now() - 2 * REFUSE_FOR, told: "x" } }));
    const { takeOver } = await import("@utopia/runtime/session/shareVoices"), base = library.sharedBase("notes");
    await takeOver({ ...share() }, { ...base }, base, []);
    await go(f.c, f.c, f.c);
    expect(share().role).toBe("editor"); expect(share().owner).toBe((on(f.a), share().owner));
    on(f.c); expect(door.standing("notes").claim).toBeUndefined(); expect(share().both).toBeUndefined();
  });
});

describe("under attack", () => {
  /** Asha's workspace with notes; Ben and Cara may edit, Ben is the stand-in. */
  async function family() {
    const [a, b, c] = ["wa", "wb", "wc"].map((x) => x + ++n), who: string[] = [];
    on(a); put("notes", "one", "two"); const id = ws.create("Family"), index = team.indexId(id); ws.assign(id, "notes", true); await team.share(id, relay); await go(a);
    const text = shareText(share(index));
    for (const d of [b, c]) { on(d); await library.join(text, d); who.push(share(index).me); }
    await go(a); on(a); for (const w of who) await library.admit(index, w, "editor");
    await go(a, b, c, b, c); on(a); await door.standIn(index, who[0]); await go(a, b, c, b, c);
    for (const d of [a, b, c]) { on(d); expect(texts("notes")).toEqual(["one", "two"]); }
    return { a, b, c, index, cara: who[1] };
  }
  const drop = (gone: string) => put("notes", ...texts("notes").filter((x) => x !== gone));
  it("the stand-in takes over after 30 days: what a member had not sent, a new row and a deletion, goes along; and back again", async () => {
    const f = await family(); on(f.b); await door.takeOver(f.index); await go(f.c, f.c);
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(Date.now() + REFUSE_FOR + 36e5); await go(f.b); on(f.b); expect(share(f.index).role).toBe("owner");
    await go(f.c, f.c); on(f.c); expect(door.standing(f.index).claim!.ready).toBe(true);
    add("notes", "unsent"); drop("two"); await door.follow(f.index, true); await go(f.c, f.c, f.b, f.b);
    for (const d of [f.b, f.c]) { on(d); expect(texts("notes")).toEqual(["one", "unsent"]); }
    vi.setSystemTime(Date.now() + 36e5); on(f.a); await library.admit(f.index, f.cara, "viewer"); await library.admit(f.index, f.cara, "editor"); await go(f.a, f.c, f.c); on(f.c); expect(share(f.index).both).toBeTruthy();
    await door.follow(f.index, false); await go(f.c, f.c, f.a, f.a);
    for (const d of [f.a, f.c]) { on(d); expect(texts("notes")).toEqual(["one", "unsent"]); }
  });
  for (const [what, nth] of [["one app", 1], ["a workspace", 1], ["a workspace", 2]] as const) it(`${what}, the answer to save ${nth} is lost: a row added before and deleted after stays deleted`, async () => {
    const f = await (what === "one app" ? three() : family()), left = what === "one app" ? ["one"] : ["one", "two"], real = globalThis.fetch; let puts = 0, hit = false;
    on(f.c); add("notes", "short-lived");
    if (nth === 2) team.rename((f as { index: string }).index.slice(3), "Our family"); // the list changes too: it is save 1, the app save 2 (what didn't change is not saved again)
    globalThis.fetch = (async (...x: Parameters<typeof fetch>) => { const r = await real(...x); if (x[1]?.method === "PUT" && ++puts === nth) hit = true; if (hit) throw new TypeError("fetch failed"); return r; }) as typeof fetch;
    try { await go(f.c).catch(() => undefined); } finally { globalThis.fetch = real; }
    expect(hit).toBe(true); on(f.c); drop("short-lived"); await go(f.c, f.c, f.a, f.b, f.c, f.a);
    for (const d of [f.a, f.b, f.c]) { on(d); expect(texts("notes")).toEqual(left); }
  });
});

describe("one's own devices as heirs (H1)", () => {
  it("the tablet is named by itself; the phone is removed: it takes over, the others follow, and the phone gets nothing more", async () => {
    const f = await withTablet();
    on(f.a); expect(Object.values(library.sharedBase("notes").members!).filter((m) => m.heir)).toHaveLength(1);
    on(f.b); add("notes", "sent before"); await go(f.b);
    removePhone(f); await go(f.t); on(f.t); expect(share().role).toBe("owner"); expect(texts("notes")).toContain("sent before");
    await go(f.b, f.b, f.c, f.c); on(f.b); expect(share().owner).toBe((on(f.t), share().owner));
    on(f.b); expect(told()).toMatch(/owns notes now/); add("notes", "after"); await go(f.b, f.t, f.c);
    for (const d of [f.t, f.c]) { on(d); expect(texts("notes")).toEqual(["after", "one", "sent before"]); }
    await go(f.a, f.a); expect(texts("notes")).not.toContain("after"); expect(JSON.stringify([...store])).not.toContain("after");
  });
  it("a whole workspace, with the real own sync: the phone is lost, the tablet takes over list and apps, and the phone can remove nobody any more", async () => {
    const a = `phone${++n}`, b = `ben${n}`, t = `tablet${n}`, [kp, kt] = [keygen(), keygen()], both = [kp.key, kt.key];
    Object.assign(mine.key, { [a]: kp.secret, [t]: kt.secret }); Object.assign(mine.list, { [a]: both, [t]: both });
    for (const d of [a, t]) { on(d); library.setSync({ relay, code: `whole-${n}-abcd-efgh-ijkl-mnop` }); }
    const own = async (...ds: string[]) => { for (const d of ds) { on(d); await library.sync(); } };
    on(a); put("notes", "one"); put("trips", "sea"); const id = ws.create("Family"), index = team.indexId(id); for (const x of ["notes", "trips"]) ws.assign(id, x, true); await team.share(id, relay); await go(a);
    const text = shareText(share(index)); on(b); await library.join(text, "Ben"); const ben = share(index).me;
    await go(a); await library.admit(index, ben, "editor"); await go(a, b, b);
    await own(a, t, a, t, t, a, t); // the tablet gets the apps, asks to be named, is named, gets the code
    on(t); expect(share(index).role).toBe("editor"); expect(share(index).code).toBeTruthy(); expect(library.sharedBase(index).members![share(index).me].heir).toBeTruthy();
    on(b); add("notes", "sent before"); await go(b); add("trips", "unsent");
    mine.list[t] = [kt.key]; await go(t); // the phone is taken off the list, on the tablet
    expect(share(index).role).toBe("owner"); expect([texts("notes"), texts("trips")]).toEqual([["one", "sent before"], ["sea"]]);
    await go(b, b, b, t); on(t); add("notes", "after"); await go(t, b);
    for (const d of [t, b]) { on(d); expect([d, texts("notes"), texts("trips")]).toEqual([d, ["after", "one", "sent before"], ["sea", "unsent"]]); }
    on(a); await library.removeMember(index, [ben]).catch(() => undefined); await go(a, b, t, b);
    on(b); expect(share(index)?.role).toBe("editor"); add("notes", "still in"); await go(b, t); on(t); expect(texts("notes")).toContain("still in");
    expect(JSON.stringify([...on(a)])).not.toContain("after");
  });
  it("a member who was away for 60 days, and through the take-over, comes back without a link, and what they had not sent arrives", async () => {
    const f = await withTablet();
    on(f.b); add("notes", "written on the train"); removePhone(f); await go(f.t, f.c, f.c);
    vi.useFakeTimers({ toFake: ["Date"] }); const start = Date.now();
    for (let d = 10; d <= 60; d += 10) { vi.setSystemTime(start + d * 864e5); await go(f.t, f.c); }
    on(f.c); add("notes", "meanwhile"); await go(f.c, f.t);
    await go(f.b, f.b, f.b, f.t, f.c);
    for (const d of [f.b, f.t, f.c]) { on(d); expect(texts("notes")).toEqual(["meanwhile", "one", "written on the train"]); }
    on(f.b); expect(share().owner).toBe((on(f.t), share().owner));
  });
  it("the old key spoke in between: nobody is won over, each is asked, and changes wait", async () => {
    const f = await withTablet();
    on(f.a); await library.admit("notes", f.cara, "viewer"); await go(f.b); // the thief signs a later list, which the tablet hasn't seen
    removePhone(f); on(f.t); const { takeOver } = await import("@utopia/runtime/session/shareVoices"), base = library.sharedBase("notes"), got = await takeOver({ ...share() }, { ...base }, base, []); library.setShare("notes", got.share);
    await go(f.b, f.b); const old = share().owner;
    expect(share().both).toBeTruthy(); expect(told()).toMatch(/Who owns notes\?/);
    add("notes", "waits"); await go(f.b); await go(f.a); expect(texts("notes")).not.toContain("waits");
    on(f.b); await door.follow("notes", true); await go(f.b, f.b, f.t);
    on(f.t); expect(texts("notes")).toContain("waits"); on(f.b); expect(share().owner).not.toBe(old); expect(share().both).toBeUndefined();
  });
  it("the old key speaks after they followed: they are asked again, and can go back with all they have", async () => {
    const f = await withTablet();
    removePhone(f); await go(f.t, f.b, f.b); on(f.b); const now = share().owner; add("notes", "B"); await go(f.b);
    on(f.a); await library.admit("notes", f.cara, "viewer");
    await go(f.b, f.b, f.b); expect(share().both).toBeTruthy(); expect(share().owner).toBe(now);
    await door.follow("notes", false); await go(f.b, f.a); expect(texts("notes")).toContain("B");
    await go(f.b, f.b); expect(share().both).toBeUndefined(); // asked once
  });
  it("a removed tablet is no heir any more, and the share moves on without it", async () => {
    const f = await withTablet();
    on(f.a); const code = share().code; mine.list[f.a] = [f.phoneKey]; await go(f.a);
    expect(share().code).not.toBe(code); expect(Object.values(library.sharedBase("notes").members!).some((m) => m.heir)).toBe(false);
    add("notes", "later"); await go(f.a, f.b, f.t); on(f.t); expect(texts("notes")).not.toContain("later");
    on(f.b); expect(texts("notes")).toContain("later");
  });
  it("a list that can't be read changes nothing", async () => {
    const f = await withTablet();
    on(f.a); const code = share().code; mine.list[f.a] = []; mine.list[f.t] = []; await go(f.a, f.t);
    on(f.a); expect(share()).toMatchObject({ code, role: "owner" }); on(f.t); expect(share().role).toBe("editor");
  });
});

describe("the last two weeks of a removed device", () => {
  it("names what it did, also somebody it didn't write down; each is undone once, and twice does no harm", async () => {
    const { deedsOf, undoDeed } = await import("@utopia/device/deviceDeeds"), f = await withTablet();
    await go(f.t); on(f.b); const text = shareText(share()); const e = `eve${n}`, g = `gil${n}`;
    for (const [d, name] of [[e, "Eve"], [g, "Gil"]]) { on(d); await library.join(text, name); }
    const ids = [e, g].map((d) => (on(d), share().me));
    await go(f.a); await library.admit("notes", ids[0], "editor"); await library.admit("notes", ids[1], "editor");
    const kept = structuredClone(myNotes())!; for (const k of Object.keys(kept)) if (k.endsWith(ids[1])) delete kept[k]; // the thief leaves Gil out
    on(f.t); takeNotes(kept); await go(f.t); removePhone(f); await go(f.t);
    const { deeds, sure } = await deedsOf(f.phoneKey), who = (x: string) => deeds.find((d) => d.who === x)!;
    expect(sure).toBe(true); expect(who("Eve")).toMatchObject({ what: "letIn", undone: false, undo: "yes" }); expect(who("Gil")).toMatchObject({ what: "letIn", undo: "yes" });
    for (const id of ["", "nobody", "in/", "in/x"]) await expect(undoDeed(id)).rejects.toThrow(/look again/);
    expect(await undoDeed(who("Eve").id)).toBe("undone"); expect(await undoDeed(who("Eve").id)).toBe("already"); expect(await undoDeed(who("Gil").id)).toBe("undone");
    expect(Object.values(library.sharedBase("notes").members!).map((m) => m.name)).not.toEqual(expect.arrayContaining(["Eve"]));
    expect(texts("notes")).toContain("one");
  });
  it("counts from when this device first saw it, whatever date it claims", async () => {
    const { deedsOf } = await import("@utopia/device/deviceDeeds"), f = await withTablet();
    on(f.a); put("trips", "Rome"); await library.share("trips", relay, "Asha"); f.swap();
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(Date.now() + 13 * 864e5); on(f.t); expect((await deedsOf(f.phoneKey)).deeds.some((d) => d.what === "share")).toBe(true);
    vi.setSystemTime(Date.now() + 2 * 864e5); expect((await deedsOf(f.phoneKey)).deeds.some((d) => d.what === "share")).toBe(false);
  });
});
