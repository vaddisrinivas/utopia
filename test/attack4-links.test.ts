// Ordinary invitation links from before a removal, a hand-over or a take-over (lane ATTACK4). Same set-up as attack4-share.test.ts.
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

describe("an ordinary invitation from before", () => {
  for (const what of ["nothing (control)", "a removal", "a hand-over", "a take-over by the tablet"]) it(`${what}: whoever joins with it gets as far as the owner's list, or is told that it no longer works`, async () => {
    const f = await withTablet(), { door } = await import("@utopia/device/shareDoor"); on(f.a); const { link } = await door.invite("notes"); await go(f.a);
    if (what === "a removal") { on(f.a); await library.removeMember("notes", [f.cara]); await go(f.a, f.b); }
    if (what === "a hand-over") { on(f.a); await library.handOver("notes", f.ben); await go(f.b, f.a, f.b); }
    if (what.startsWith("a take-over")) { removePhone(f); await go(f.t, f.b, f.b); }
    const owner = what === "a hand-over" ? f.b : what.startsWith("a take-over") ? f.t : f.a, dan = `dan${n}`; let error = "";
    on(dan); await library.join(link, "Dan").catch((e) => (error = (e as Error).message)); for (let i = 0; i < 4; i++) await go(dan, owner); on(owner); const asks = Object.values(library.shareAsks("notes")).some((x) => x.name === "Dan");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() }); for (let i = 0; i < 10; i++) { vi.setSystemTime(Date.now() + 864e5); await go(dan, dan); }
    on(dan); const says = [error, told(), JSON.stringify(library.shareOf("notes") ? door.standing("notes") : null)]; say(what, "| the owner is asked:", asks, "| Dan reads:", ...says);
    expect(asks || !!error || !!told() || /stuck/.test(says[2]!)).toBe(true);
  });
});
