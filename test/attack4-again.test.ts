// Second attack on the sharing fixes (lane ATTACK4; needs the code of lane/WSSHARE). Same set-up as attack4-share.test.ts.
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

/** `d`'s round reaches the relay, but the answer to its first write never comes back. */
async function unheard(d: string) {
  const real = globalThis.fetch; let hit = false;
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const r = await real(...a); if (!hit && a[1]?.method === "PUT") { hit = true; throw new TypeError("fetch failed"); } if (hit) throw new TypeError("fetch failed"); return r; }) as typeof fetch;
  try { await go(d); } finally { globalThis.fetch = real; } expect(hit).toBe(true);
}
describe("what a round noted before it left", () => {
  it("control: an edit whose answer was lost, then nothing: Ben's later edits stay", async () => {
    const f = await three(); await go(f.c); on(f.c); rows({ one: "Cara's" }); await unheard(f.c); await go(f.c, f.b); on(f.b); rows({ one: "Ben's first" }); await go(f.b, f.c); on(f.b); rows({ one: "Ben's last" }); await go(f.b, f.c, f.a, f.b, f.c); for (const d of [f.a, f.b, f.c]) expect.soft(shows(d)).toEqual({ one: "Ben's last" });
  });
  it("Cara could only look for a while: their round afterwards, with nothing changed, doesn't undo Ben's edit", async () => {
    const f = await three(); await go(f.c); on(f.c); rows({ one: "Cara's" }); await unheard(f.c);
    on(f.a); await library.admit("notes", f.cara, "viewer"); await go(f.a, f.c, f.c, f.b); on(f.b); rows({ one: "Ben's first" }); await go(f.b, f.c); say("Cara looks at", JSON.stringify(shows(f.c)));
    on(f.a); await library.admit("notes", f.cara, "editor"); await go(f.a, f.b); on(f.b); rows({ one: "Ben's last" }); await go(f.b, f.c, f.c, f.a, f.b, f.c); for (const d of [f.a, f.b, f.c]) say(d, JSON.stringify(shows(d))); for (const d of [f.a, f.b, f.c]) expect.soft(shows(d)).toEqual({ one: "Ben's last" });
  });
  it("control: the same, but no answer was lost", async () => {
    const f = await three(); await go(f.c); on(f.c); rows({ one: "Cara's" }); await go(f.c);
    on(f.a); await library.admit("notes", f.cara, "viewer"); await go(f.a, f.c, f.c, f.b); on(f.b); rows({ one: "Ben's first" }); await go(f.b, f.c); say("Cara looks at", JSON.stringify(shows(f.c)));
    on(f.a); await library.admit("notes", f.cara, "editor"); await go(f.a, f.b); on(f.b); rows({ one: "Ben's last" }); await go(f.b, f.c, f.c, f.a, f.b, f.c); for (const d of [f.a, f.b, f.c]) say(d, JSON.stringify(shows(d))); for (const d of [f.a, f.b, f.c]) expect.soft(shows(d)).toEqual({ one: "Ben's last" });
  });
  it("Cara followed another owner in between: the same", async () => {
    const f = await withTablet(); await go(f.c); on(f.c); rows({ one: "Cara's" }); await unheard(f.c); await go(f.a, f.b, f.t); on(f.b); rows({ one: "Ben's first" }); await go(f.b, f.a, f.t);
    removePhone(f); await go(f.t); on(f.c); const was = share().owner; for (let i = 0; i < 8 && (on(f.c), share().owner === was && !share().both); i++) await everyShare(); on(f.c); if (share().both) await library && (await import("@utopia/device/shareDoor")).door.follow("notes", true); say("Cara, after following:", JSON.stringify(shows(f.c)), "note left:", store.has("utopia:shareOut:notes"));
    for (let i = 0; i < 6; i++) await go(f.b); on(f.b); if (share().both) await (await import("@utopia/device/shareDoor")).door.follow("notes", true); rows({ one: "Ben's last" }); await go(f.b, f.c, f.c, f.t, f.b, f.c); for (const d of [f.t, f.b, f.c]) expect.soft(shows(d)).toEqual({ one: "Ben's last" });
  });
});
describe("the question about a hand-over", () => {
  it("names no date before the tablet last saw the phone own it, whatever clock the thief set", async () => {
    const f = await withTablet(), lost = Date.now(), { door } = await import("@utopia/device/shareDoor"); day(-20); on(f.a); await library.handOver("notes", f.cara); vi.setSystemTime(lost + 6e4);
    removePhone(f); await go(f.t); on(f.t); const text = JSON.stringify((door.standing("notes") as { both?: unknown }).both); say("asked:", text); const old = new Date(lost - 20 * 864e5); expect(text).toMatch(/handed/);
    for (const part of [old.toLocaleDateString(), old.toLocaleDateString("en", { month: "short", day: "numeric" }), old.toLocaleDateString("en", { month: "long", day: "numeric" }), "3 Dec", "Dec 3"]) expect.soft(text).not.toContain(part);
  });
});
