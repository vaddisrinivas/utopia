// Attack on hand-over and removal (lane ATTACK4): random histories over a relay that fails, holds back and shows old answers again. Same set-up as attack4-share.test.ts; findings are in docs/roadmap/reports/ATTACK4/result.md.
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

vi.setConfig({ testTimeout: 1_500_000 });
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** An honest relay behind a bad one: `fails` loses requests or their answers, `old` shows an earlier answer again. */
function bad(rnd: () => number) {
  const real = globalThis.fetch, seen = new Map<string, string[]>(), mood = { now: "ok" };
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => {
    const url = String(a[0]), get = (a[1]?.method ?? "GET") === "GET", were = seen.get(url) ?? [];
    if (mood.now === "fails" && rnd() < 0.15) throw new TypeError("fetch failed");
    if (mood.now === "old" && get && were.length && rnd() < 0.4) return new Response(were[Math.floor(rnd() * were.length)], { headers: { "content-type": "application/json" } });
    const r = await real(...a); if (get && r.ok) { were.push(await r.clone().text()); seen.set(url, were); }
    if (mood.now === "fails" && rnd() < 0.15) throw new TypeError("fetch failed");
    return r;
  }) as typeof fetch;
  return { mood, end: () => { globalThis.fetch = real; } };
}
const now = (d: string) => shows(d);
it("40 random histories: all who are in agree in the end, nothing written is missing, nothing deleted is back", async () => {
  const wrong: string[] = [];
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = dice(seed), f = await three(), who = [f.a, f.b, f.c], member: Record<string, string> = { [f.b]: f.ben, [f.c]: f.cara }, log: string[] = [], added = new Set<string>(["one"]), dead = new Set<string>(); let out = "";
    on(f.a); member[f.a] = share().me; const net = bad(rnd);
    try {
      for (let i = 0; i < 26; i++) {
        const d = who[Math.floor(rnd() * who.length)]!, x = rnd(); net.mood.now = ["ok", "ok", "fails", "old"][Math.floor(rnd() * 4)]!; on(d);
        if (d === out) continue;
        if (x < 0.3) { const id = `r${seed}-${i}`; rows({ ...now(d), [id]: id }); added.add(id); log.push(`${d} adds ${id}`); }
        else if (x < 0.38) { const all = now(d), id = Object.keys(all)[Math.floor(rnd() * Object.keys(all).length)]; if (id) { delete all[id]; rows(all); dead.add(id); log.push(`${d} deletes ${id}`); } }
        else if (x < 0.45 && share()?.role === "owner") { const to = who.filter((y) => y !== d && y !== out)[0]!; log.push(`${d} hands over to ${to} (${net.mood.now})`); await library.handOver("notes", member[to]!).catch((e) => log.push(`  ${(e as Error).message}`)); }
        else if (x < 0.49 && share()?.role === "owner" && !out) { const go1 = who.filter((y) => y !== d)[1]!; await go(d, go1, d); net.mood.now = "ok"; on(d); if (share()?.role === "owner") { out = go1; log.push(`${d} removes ${go1}`); await library.removeMember("notes", [member[go1]!]).catch((e) => log.push(`  ${(e as Error).message}`)); } }
        else { log.push(`${d} syncs (${net.mood.now})`); await go(d); }
      }
    } finally { net.end(); }
    const kept = out ? Object.keys(now(out)) : [], left = who.filter((d) => d !== out);
    for (let i = 0; i < 6; i++) await go(...left);
    const ends = left.map((d) => Object.keys(now(d)).sort().join()), shares = left.map((d) => (on(d), share() ? `${share().role}/${share().code.slice(0, 4)}${share().both ? "/asked" : ""}` : "none"));
    const missing = [...added].filter((x) => !dead.has(x) && !(kept.includes(x) && !ends[0]!.split(",").includes(x)) && !ends[0]!.split(",").includes(x)), back = [...dead].filter((x) => ends[0]!.split(",").includes(x) && !kept.includes(x));
    if (new Set(ends).size > 1 || missing.length || back.length || shares.includes("none")) wrong.push(`seed ${seed}: out ${out || "nobody"}, shares ${shares}, missing ${missing}, back ${back}, ends ${new Set(ends).size}\n   ${log.join("\n   ")}`);
  }
  say("histories that went wrong:", wrong.length, "\n" + wrong.slice(0, 4).join("\n")); expect(wrong.map((w) => w.split("\n")[0])).toEqual([]);
});
for (const how of ["the answer to one request is lost", "one request never leaves", "one read shows the answer before"]) it(`a row added, synced while ${how}, then deleted, doesn't come back`, async () => {
  const back: string[] = []; let most = 60;
  for (let k = 1; k <= most; k++) {
    const f = await three(); await go(f.c, f.a, f.b); const real = globalThis.fetch, were = new Map<string, string>(); let n = 0, on1 = false, what = "";
    globalThis.fetch = (async (...a: Parameters<typeof fetch>) => {
      const url = String(a[0]), way = a[1]?.method ?? "GET", hit = on1 && ++n === k; if (hit) what = `${way} ${url.replace(/^http:\/\/[^/]+/, "").replace(/[0-9a-f]{12,}/g, "*")}`;
      if (hit && how.includes("leaves")) throw new TypeError("fetch failed");
      if (hit && how.includes("before") && way === "GET" && were.has(url)) return new Response(were.get(url), { headers: { "content-type": "application/json" } });
      const r = await real(...a); if (way === "GET" && r.ok && !on1) were.set(url, await r.clone().text());
      if (hit && how.includes("lost")) throw new TypeError("fetch failed");
      return r;
    }) as typeof fetch;
    try {
      await go(f.c, f.a, f.c); on(f.c); rows({ ...shows(f.c), x: "x" }); on1 = true; await go(f.c); on1 = false; if (n < k) most = 0;
      const all = shows(f.c); delete all.x; rows(all);
    } finally { globalThis.fetch = real; }
    for (let i = 0; i < 4; i++) await go(f.c, f.a, f.b);
    const has = [f.a, f.b, f.c].filter((d) => "x" in shows(d)); if (has.length) back.push(`request ${k} (${what}): back at ${has}`);
  }
  expect(back).toEqual([]);
});
for (const how of ["the answer to one request is lost", "one request never leaves"]) it(`on one's own devices: a row added, synced while ${how}, then deleted, doesn't come back`, async () => {
  const back: string[] = []; let most = 60, tried = 0;
  for (let k = 1; k <= most; k++) {
    const p = `own-p${k}${how.length}`, q = `own-q${k}${how.length}`, code = `own-code-${k}-${how.length}-abcd-efgh-ijkl`, real = globalThis.fetch; let n = 0, on1 = false, what = "";
    const pair = async () => { for (const d of [p, q, p, q]) { on(d); await library.syncRelay().catch(() => false); } };
    for (const d of [p, q]) { on(d); library.setSync({ relay, code }); } on(p); library.install(make("notes")); rows({ one: "one" }); await pair(); on(q); expect(shows(q)).toEqual({ one: "one" });
    globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { const hit = on1 && ++n === k; if (hit) what = `${a[1]?.method ?? "GET"} ${String(a[0]).replace(/^http:\/\/[^/]+/, "").replace(/[0-9a-f]{12,}/g, "*")}`; if (hit && how.includes("leaves")) throw new TypeError("fetch failed"); const r = await real(...a); if (hit) throw new TypeError("fetch failed"); return r; }) as typeof fetch;
    try { on(p); rows({ ...shows(p), x: "x" }); on1 = true; await library.syncRelay().catch(() => false); on1 = false; tried = n; if (n < k) most = 0; on(p); const all = shows(p); delete all.x; rows(all); } finally { globalThis.fetch = real; }
    await pair(); const has = [p, q].filter((d) => (on(d), "x" in shows(d))); if (has.length) back.push(`request ${k} (${what}): back at ${has}`);
  }
  say("requests in the round:", tried); expect(tried).toBeGreaterThan(0); expect(back).toEqual([]);
});
