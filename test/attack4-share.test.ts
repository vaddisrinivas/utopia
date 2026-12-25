// Attack on sharing (lane ATTACK4): each red test here is a finding, see docs/roadmap/reports/ATTACK4/result.md. The library itself on a loopback relay, a storage per device; only the list of own devices is set by hand, as in share-owners.test.ts.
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
const say = (...x: unknown[]) => void process.stderr.write(`SAID ${x.map(String).join(" ")}\n`);
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
const { library } = await import("@utopia/device/device");
const { door, REFUSE_FOR } = await import("@utopia/device/shareDoor");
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
/** Asha's tablet and phone know each other; the tablet has the phone's apps through their own sync. */
async function withTablet() {
  const f = await three(), t = `tablet${n}`, [kp, kt] = [keygen(), keygen()], both = [kp.key, kt.key];
  Object.assign(mine.key, { [f.a]: kp.secret, [t]: kt.secret }); Object.assign(mine.list, { [f.a]: both, [t]: both });
  on(t); put("notes", "one");
  const swap = () => { on(f.a); const x = structuredClone(myNotes()); on(t); const y = structuredClone(myNotes()); takeNotes(x); on(f.a); takeNotes(y); };
  await go(f.a); swap(); await go(t); swap(); await go(f.a, t, t, f.b, f.c, f.b, f.c);
  return { ...f, t, swap, tabletKey: keyOf(kt.secret), phoneKey: keyOf(kp.secret) };
}
const removePhone = (f: { t: string; tabletKey: string }) => { mine.list[f.t] = [f.tabletKey]; };
const rows = (x: Record<string, string>) => library.save("notes", { items: Object.entries(x).map(([id, text]) => ({ id, text })) });
const shows = (d: string) => { on(d); return Object.fromEntries(((library.data("notes") as { items: { id: string; text: string }[] }).items).map((r) => [r.id, r.text])); };
const day = (n: number) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(Date.now() + n * 864e5); };

describe("what somebody changed in a row that was there already", () => {
  it("control: an edit made while waiting for an answer goes along to the tablet", async () => {
    const f = await withTablet();
    on(f.b); rows({ one: "edited by Ben" }); await go(f.b); removePhone(f); await go(f.t, f.b, f.b, f.t);
    expect(shows(f.t)).toEqual({ one: "edited by Ben" });
  });
  it("going back to the owner before keeps an edit and a deletion made meanwhile", async () => {
    const f = await withTablet();
    on(f.b); rows({ one: "one", two: "two" }); await go(f.b, f.a, f.t, f.c);
    removePhone(f); await go(f.t, f.b, f.b); on(f.b); rows({ one: "edited by Ben" }); await go(f.b, f.t); expect(shows(f.t)).toEqual({ one: "edited by Ben" });
    on(f.a); await library.admit("notes", f.cara, "viewer"); await go(f.b, f.b, f.b); on(f.b); expect(share().both).toBeTruthy();
    await door.follow("notes", false); await go(f.b, f.b); on(f.b); say("went back: conflicts", library.conflicts().length, "history has it", JSON.stringify(library.history("notes")).includes("edited by Ben"));
    expect(shows(f.b)).toEqual({ one: "edited by Ben" });
  });
  for (const how of ["ends the share", "removes somebody"]) it(`the old phone ${how} while Ben is being asked: what he had sent there comes along`, async () => {
    const f = await withTablet();
    on(f.a); await library.admit("notes", f.cara, "viewer");
    removePhone(f); await go(f.t); // the tablet takes over
    on(f.b); rows({ one: "edited by Ben" }); await go(f.b, f.b, f.b); on(f.b); expect(share().both).toBeTruthy(); // sent to the old place; now asked
    on(f.a); if (how === "ends the share") await library.leave("notes"); else await library.removeMember("notes", [f.cara]);
    on(f.b); await door.follow("notes", true); await go(f.b, f.b, f.t); on(f.b); say(how, ": conflicts", library.conflicts().length, "history has it", JSON.stringify(library.history("notes")).includes("edited by Ben"));
    expect(shows(f.b)).toEqual({ one: "edited by Ben" }); expect(shows(f.t)).toEqual({ one: "edited by Ben" });
  });
});

describe("who may take over", () => {
  it("a stand-in stays the stand-in when their role is set again", async () => {
    const f = await three();
    on(f.a); await door.standIn("notes", f.ben); await go(f.b); expect(library.sharedBase("notes").members![f.ben].standIn).toBe(true);
    on(f.a); await library.admit("notes", f.ben, "viewer"); await library.admit("notes", f.ben, "editor"); await go(f.b); on(f.b);
    expect(library.sharedBase("notes").members![f.ben].standIn).toBe(true);
  });
  it("a yes counts though this device's clock was ahead when it said no before", async () => {
    const f = await three(), now = Date.now();
    on(f.a); await door.offer("notes", f.ben); await go(f.b);
    day(5); on(f.b); await door.answer("notes", false); vi.setSystemTime(now + 6e4); await go(f.a); on(f.a); expect(library.sharedBase("notes").members![f.ben].offer).toBeUndefined();
    await door.offer("notes", f.ben); await go(f.b); on(f.b); await door.answer("notes", true); await go(f.a, f.a, f.a, f.b, f.b);
    on(f.b); expect(share().role).toBe("owner");
  });
  // This test and "Asha honestly hands over to Cara" below differ from the attacker's text. Theirs wants the tablet to take over by itself here, and to go along with Cara by itself there.
  // Both begin with the same on the tablet: a hand-over signed with the phone's key, and a thief with a helper can do all that Asha did (an offer and its yes included). So the tablet
  // follows nobody and puts nobody out by itself: it keeps its changes and asks "Did you hand it to Cara?" (ADR 0167). Each test gives the answer that is true in its story; everything after that is as it was.
  it("the lost phone hands the share to an accomplice; the tablet takes over: Ben hears both words and is asked", async () => {
    const f = await withTablet();
    on(f.a); await library.handOver("notes", f.cara); // whoever holds the phone needs nobody's yes
    removePhone(f); await go(f.t); on(f.t); expect([share().role, share().both?.handed]).toEqual(["editor", true]); await door.follow("notes", false); expect(share().role).toBe("owner");
    await go(f.c, f.b, f.b, f.b, f.b, f.b, f.b); on(f.b); const cara = (on(f.c), share().owner); on(f.b);
    expect({ asked: !!share().both, withCara: share().owner === cara }).toEqual({ asked: true, withCara: false });
  });
  it("the same, when the tablet synced once before the phone was removed: the look back at least names the hand-over", async () => {
    const f = await withTablet(), { deedsOf } = await import("@utopia/device/deviceDeeds");
    on(f.a); await library.handOver("notes", f.cara); await go(f.c, f.t, f.t); f.swap(); removePhone(f); await go(f.t, f.t); on(f.t);
    const got = await deedsOf(f.phoneKey); say("role", share().role, "told", told(), "deeds", JSON.stringify(got)); expect(JSON.stringify(got.deeds)).toContain("notes");
  });
  it("Asha honestly hands over to Cara, then loses the phone before the tablet synced: what is written on the tablet still reaches the others", async () => {
    const f = await withTablet();
    on(f.a); await door.offer("notes", f.cara); await go(f.c); on(f.c); await door.answer("notes", true); await go(f.a, f.a, f.c, f.b, f.c); on(f.c); expect(share().role).toBe("owner");
    removePhone(f); await go(f.t, f.t); on(f.t); expect(share().both?.handed).toBe(true); await door.follow("notes", true); await go(f.t); on(f.t); expect(share().both).toBeUndefined(); say("tablet is told:", told()); rows({ one: "one", tablet: "written on the tablet" }); on(f.b); rows({ one: "one", ben: "written by Ben" }); await go(f.t, f.b, f.c, f.t, f.b, f.c, f.t, f.b);
    expect.soft(shows(f.b)).toHaveProperty("tablet"); expect(shows(f.t)).toHaveProperty("ben");
  });
  it("two heirs take over at once: Ben is asked, and nothing he wrote is lost whichever he takes", async () => {
    const f = await withTablet(), l = `laptop${n}`, kl = keygen(), all = [f.phoneKey, f.tabletKey, kl.key];
    mine.key[l] = kl.secret; for (const d of [f.a, f.t, l]) mine.list[d] = all;
    const swap3 = () => { const ds = [f.a, f.t, l]; for (const x of ds) { on(x); const notes = structuredClone(myNotes()); for (const y of ds) if (y !== x) { on(y); takeNotes({ ...structuredClone(myNotes()), ...notes }); } } };
    on(l); put("notes", "one"); swap3(); await go(l); swap3(); await go(f.a, l, l, f.t, f.b, f.c);
    on(l); expect(library.sharedBase("notes").members![share().me].heir).toBeTruthy();
    for (const d of [f.t, l]) mine.list[d] = [f.tabletKey, kl.key];
    for (const d of [f.t, l]) { on(d); await door.takeOver("notes"); }
    on(f.b); rows({ one: "edited by Ben" }); await go(f.b, f.b, f.b, f.b, f.b, f.b); on(f.b); expect(share().both).toBeTruthy();
    await door.follow("notes", true); await go(f.b, f.b, f.t, l); expect(shows(f.b)).toEqual({ one: "edited by Ben" });
    expect([shows(f.t).one, shows(l).one]).toContain("edited by Ben");
  });
});

describe("the old owner and time", () => {
  it("the old owner, away for 200 days through a hand-over, comes back with an edit, a deletion and a new row: all arrive", async () => {
    const f = await three();
    on(f.b); rows({ one: "one", two: "two" }); await go(f.b, f.a, f.c);
    on(f.a); await library.handOver("notes", f.ben); rows({ one: "Asha, offline", new: "Asha" }); await go(f.b, f.c);
    day(200); await go(f.b, f.c, f.b); await go(f.a, f.a, f.b, f.c);
    for (const d of [f.a, f.b, f.c]) expect(shows(d)).toEqual({ one: "Asha, offline", new: "Asha" });
  });
  it("Cara was removed while she held an offer and says yes afterwards: nothing is hers", async () => {
    const f = await three();
    on(f.a); await door.offer("notes", f.cara); await go(f.c); on(f.a); await library.removeMember("notes", [f.cara]);
    on(f.c); await door.answer("notes", true); await go(f.a, f.a, f.a, f.b); on(f.a); expect(share().role).toBe("owner"); on(f.a); put("notes", "one", "later"); await go(f.a, f.c, f.c);
    on(f.c); expect(texts("notes")).not.toContain("later");
  });
});

describe("what a link alone shows", () => {
  it("somebody who only has the invitation can't read who else asked", async () => {
    const a = `asha${++n}`, b = `ben${n}`;
    on(a); put("notes", "one"); await library.share("notes", relay, "Asha"); const { link } = await door.invite("notes");
    on(b); await library.join(link, "Ben Private").catch(() => undefined);
    const { joinShare, pull, space } = await import("@utopia/runtime/session/shared"), { shaHex } = await import("@utopia/util/hash"), { sha256 } = await import("@noble/hashes/sha2.js");
    const s = space(joinShare(link).ask!), inbox = { ...s, id: shaHex(new Uint8Array([...s.key, 2]), 32), key: sha256(new Uint8Array([...s.key, 3])) };
    expect(JSON.stringify((await pull(relay, inbox as never)).t ?? null)).not.toContain("Ben Private");
  });
});
