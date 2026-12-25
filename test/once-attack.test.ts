// Attack on "whoever replaced it had it, and asked then" (one round takes in all its pieces at once).
// A phone put back from an image doesn't know the times it stamped edits with since, and with its clock behind it uses one again: two edits under one stamp (row 417).
// Owed, on the app's own library with each phone a start of its own: both texts are still there, in the app or in a question, and all phones agree.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it as each, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
const shared = vi.hoisted(() => ({ folder: null as unknown }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), secretsReady: async () => undefined }));
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => shared.folder }));
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_000_000 }));
afterEach(() => void vi.useRealTimers());

const APP = "audio-loop", H = 3600e3;
type Row = { id: string; name: string };
/** `cut`: a round that gets no answer; the edits are written down as sent. `image`: after a round, as a phone's own backup is taken; `back`: put back after another round. `old`: an image as an earlier version wrote it, without cells. `twin`: another phone from the same image, with the same id. */
type Op = [what: "inside", phone: string, row: string, text: string] | [what: "nopush" | "lostpush", phone: string] | [what: "answer", phone: string, how: "keep" | "other"] | [what: "edit" | "add", phone: string, row: string, text: string] | [what: "twin", phone: string, name: string] | [what: "del", phone: string, row: string] | [what: "clock" | "wait", phone: string, hours: number] | [what: "sync" | "cut" | "image" | "old" | "back", phone: string];
/** `before`: what is pushed never leaves; `after`: it is stored and the answer is lost. `held`: the next answer waits. */
let cut: "" | "before" | "after" = "", held: { wait: Promise<void>; caught(): void } | undefined;
let got = 0, out = false, files: Record<string, string> = {};
const folder = () => ({ name: "mem", list: async () => { if (out) throw new Error("offline"); return Object.keys(files); }, read: async (n: string) => files[n] ?? null, write: async (n: string, t: string) => void (files[n] = t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void delete files[n], url: async (n: string) => n });
let relay = "", server: { close(): void } | undefined, lives = 0;
const net = globalThis.fetch;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-twice-")); process.env.RELAY_RATE = "1000000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  (r as import("node:http").Server).keepAliveTimeout = 0;
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok)); relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  globalThis.fetch = (async (u: string, o?: RequestInit) => { const push = !!o?.method && o.method !== "GET"; if (push && cut === "before") throw new Error("offline"); const x = await real(u, o); if (push && cut === "after") throw new Error("offline"); if (!push && held) { const h = held; held = undefined; h.caught(); await h.wait; } return x; }) as typeof fetch;
  const real = ((u: string, o?: RequestInit) => (out ? Promise.reject(new Error("offline")) : net(u, o).then(async (x) => { got += (await x.clone().text()).length; return x; }))) as typeof fetch;
});
afterAll(() => { globalThis.fetch = net; server?.close(); });
// Whose turn it is goes with the work itself: what a device still does after its turn reaches its own storage, never the next one's.
const turn = new AsyncLocalStorage<Map<string, string>>(), mine = () => { const d = turn.getStore(); if (!d) throw new Error("nobody's turn"); return d; };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mine().get(k) ?? null, setItem: (k: string, v: string) => void mine().set(k, String(v)), removeItem: (k: string) => void mine().delete(k), key: (i: number) => [...mine().keys()][i] ?? null, get length() { return mine().size; } } });
const open = (disk: Map<string, string>) => turn.run(disk, async () => {
  vi.resetModules();
  const { library: real } = await import("@utopia/device/device");
  vi.spyOn(real, "syncSoon").mockImplementation(() => undefined as never);
  const library = new Proxy(real, { get: (l, k) => { const v = Reflect.get(l, k) as unknown; return typeof v === "function" ? (...x: unknown[]) => turn.run(disk, () => v.apply(l, x)) : v; } }); // each call as that device
  return { library, disk };
});
async function live(ops: Op[], names = "ab", by: "relay" | "folder" = "relay") {
  const code = `stamp twice apple river stone ${++lives}`, round = (l: { sync(): Promise<unknown>; syncFolder(): Promise<unknown> }) => (by === "relay" ? l.sync() : l.syncFolder());
  files = {}; shared.folder = by === "folder" ? folder() : null; out = false;
  const ids = [...names], dev = new Map<string, Awaited<ReturnType<typeof open>>>(), off: Record<string, number> = {}, images = new Map<string, Map<string, string>>(), log: string[] = [];
  let clock = 1_700_000_000_000;
  const on = (id: string) => { const d = dev.get(id)!; vi.setSystemTime(clock + (off[id] ?? 0)); return d.library; }, rows = (id: string) => (on(id).data(APP)?.sounds ?? []) as Row[];
  const save = (id: string, sounds: object[]) => { on(id).save(APP, { ...on(id).data(APP), sounds } as never); clock += 1000; }, sync = async (id: string) => { await round(on(id)); clock += 1000; };
  const row = (id: string, name: string) => ({ id, name, uri: "x", times: 1, on: true });
  for (const id of ids) { dev.set(id, await open(new Map())); expect(on(id).conflicts(), "nothing to ask at the start").toEqual([]); on(id).setSync({ relay: by === "relay" ? relay : "folder-only", code } as never); }
  on("a").install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); save("a", [row("s1", "seed1"), row("s2", "seed2")]);
  for (let i = 0; i < 2; i++) for (const id of ids) await sync(id);
  expect(rows(ids.at(-1)!).map((x) => x.name)).toEqual(["seed1", "seed2"]);
  clock += 60_000;
  const show = () => ids.map((id) => `${id}: ${rows(id).map((r) => `${r.id}=${r.name}`).join(" ")} (${on(id).conflicts().length})`).join(" | ");
  const pulled: number[] = [];
  for (const [what, id, x, text] of ops as [string, string, any, string][]) {
    if (what === "edit") save(id, rows(id).map((r) => (r.id === x ? { ...r, name: text } : r)));
    else if (what === "add") save(id, [...rows(id), row(x, text)]);
    else if (what === "del") save(id, rows(id).filter((r) => r.id !== x));
    else if (what === "twin") { dev.set(x, await open(new Map(images.get(id)!))); off[x] = off[id] ?? 0; ids.push(x); }
    else if (what === "clock") off[id] = x * H; else if (what === "wait") clock += x * H;
    else if (what === "nopush" || what === "lostpush") { cut = what === "nopush" ? "before" : "after"; await round(on(id)).catch(() => undefined); cut = ""; clock += 1000; }
    else if (what === "inside") { // [inside, phone, row, text]: typed after the round has its answer and before it takes it in
      let go = () => {}, caught = () => {}; const at = new Promise<void>((ok) => { caught = ok; }); held = { wait: new Promise<void>((ok) => { go = ok; }), caught };
      const r = round(on(id)); await Promise.race([at, r]); held = undefined; save(id, rows(id).map((y) => (y.id === x ? { ...y, name: text } : y))); go(); await r; clock += 1000;
    } else if (what === "answer") { for (const c of on(id).conflicts()) on(id).settle(c.id!, x); clock += 1000; }
    else if (what === "cut") { out = true; await round(on(id)).catch(() => undefined); out = false; clock += 1000; }
    else { got = 0; await sync(id); pulled.push(got); if (what === "image") images.set(id, new Map(dev.get(id)!.disk)); if (what === "old") { const m = new Map(dev.get(id)!.disk), u = JSON.parse(m.get("utopia:unsent")!); images.set(id, m.set("utopia:unsent", JSON.stringify({ ...u, made: u.made.map((y: number | string) => (typeof y === "string" ? parseInt(y.split(":")[0]!, 36) : y)) }))); } if (what === "back") dev.set(id, await open(new Map(images.get(id)!))); }
    log.push(`${[what, id, x, text].filter((y) => y !== undefined).join(" ")} | ${show()}`);
  }
  for (const id of ids) off[id] = 0;
  clock += 72 * H; for (let i = 0; i < 3; i++) for (const id of ids) await sync(id);
  const texts = ops.flatMap((o) => (["edit", "add", "inside"].includes(o[0]) ? [String((o as unknown[])[3])] : []));
  const asked = ids.map((id) => JSON.stringify(on(id).conflicts())).join(), has = (v: string) => ids.some((id) => rows(id).some((r) => r.name === v)) || asked.includes(`"${v}"`);
  if (process.env.LOG) process.stderr.write(`${[...log, `END ${show()} ASKED ${asked.replace(/"(row|cell|path|ids|at|by|keepAt|keepBy|app)":("([^"\\]|\\.)*"|\d+),?/g, "")}`].join("\n")}\n`);
  return { has, texts: texts.filter(has), agree: new Set(ids.map((id) => JSON.stringify(rows(id).map((r) => [r.id, r.name]).sort()))).size === 1, questions: on("a").conflicts().length, open: on("a").conflicts().filter((c) => !c.done).length, pulled, name: rows("a")[0]?.name, pairs: on("a").conflicts().map((c) => [String(c.other), String(c.keep)].sort().join("/")) };
}
const kept = async (ops: Op[], want: string[], names = "ab", by: "relay" | "folder" = "relay") => { const x = await live(ops, names, by); expect({ gone: want.filter((v) => !x.has(v)), agree: x.agree }).toEqual({ gone: [], agree: true }); return x; };

import { appendFileSync } from "node:fs";
const E = (p: string, t: string, r = "s1"): Op => ["edit", p, r, t], S = (p: string): Op => ["sync", p];
const CASES: [string, Op[], string[]][] = [
  ["asked by the one who replaced", [E("a", "X"), E("b", "Y"), S("a"), S("b")], ["X", "Y"]],
  ["typed after the pull, pushed with it", [E("a", "X"), S("a"), ["inside", "b", "s1", "Y"]], ["X", "Y"]],
  ["typed before, and again after the pull", [E("b", "Y0"), E("a", "X"), S("a"), ["inside", "b", "s1", "Y"]], ["X", "Y"]],
  ["broken off between taking in and pushing", [E("b", "Y"), E("a", "X"), S("a"), ["nopush", "b"], S("b")], ["X", "Y"]],
  ["the same, typed again before the next round", [E("b", "Y0"), E("a", "X"), S("a"), ["nopush", "b"], E("b", "Y"), S("b")], ["X", "Y"]],
  ["the push arrived, its answer didn't", [E("b", "Y"), E("a", "X"), S("a"), ["lostpush", "b"], S("b")], ["X", "Y"]],
  ["the push arrived, its answer didn't, typed again", [E("b", "Y0"), E("a", "X"), S("a"), ["lostpush", "b"], E("b", "Y"), S("b")], ["X", "Y"]],
  ["two rounds in between, each its piece", [E("a", "X"), S("a"), E("b", "Y"), S("b"), E("a", "Z"), S("a"), S("b")], ["Z"]],
  ["replaced by a phone put back from an image", [["image", "b"], E("a", "X"), S("a"), S("b"), ["back", "b"], E("b", "Y"), S("b")], ["Y"]],
  ["replaced by a phone put back, without a round first", [["image", "b"], E("a", "X"), S("a"), S("b"), ["back", "b"], E("b", "Y"), ["nopush", "b"], S("b")], ["Y"]],
  ["deleted, then the same entry new", [["del", "a", "s1"], S("a"), ["add", "a", "s1", "NEW"], S("a")], ["NEW"]],
  ["deleted by one, changed by the other", [["del", "a", "s1"], S("a"), E("b", "Y"), S("b")], ["Y"]],
  ["changed there, then deleted here unseen", [E("a", "X"), S("a"), ["del", "b", "s1"], S("b")], ["X"]],
  ["three texts of three", [E("a", "X"), E("b", "Y"), S("a"), S("b"), E("a", "X2"), S("a")], ["X2", "Y"]],
];
const OWN: [string, Op[], string[]][] = [["", [], []], ["c has its own edit of it", [E("c", "MINE")], ["MINE"]], ["c edited it last", [], ["MINE"]], ["c put back from an image", [["back", "c"]], []], ["c deleted it", [["del", "c", "s1"]], []]];
const CLOCKS: [string, Op[]][] = [["", []], ["b an hour ahead", [["clock", "b", 1]]], ["a an hour ahead", [["clock", "a", 1]]], ["c an hour behind", [["clock", "c", -1]]], ["b two days behind", [["clock", "b", -48]]], ["after half a year", [["wait", "a", 201 * 24], ["sync", "a"]]]];
const OUT = process.env.OUT, only = process.env.CLOCK, tell = (o: object) => OUT && appendFileSync(OUT, `${JSON.stringify(o)}\n`);
for (const [when, first] of CLOCKS.filter(([n]) => only === undefined || only === n)) for (const [name, ops, want] of CASES) for (const [mine, extra, more] of OWN) each([when, name, mine].filter(Boolean).join(", "), async () => {
  const all = [["image", "c"] as Op, ...first, ...(mine === "c edited it last" ? [...ops, E("c", "MINE")] : [...extra, ...ops]), S("c")], x = await live(all, "abc"), gone = [...want, ...more].filter((v) => !x.has(v));
  tell({ case: [when, name, mine].join("|"), gone, agree: x.agree, found: x.texts, questions: x.questions });
  expect({ gone, agree: x.agree }).toEqual({ gone: [], agree: true });
}, 60_000);
each("the question is answered before the others hear of it: all the same, and none is left open", async () => {
  // a round that gets no answer shows no question to answer (the log: 0 asked after it), so b's round goes through first
  for (const how of ["keep", "other"] as const) { const x = await live([E("a", "X"), E("b", "Y"), S("a"), S("b"), ["answer", "b", how], S("b"), S("c")], "abc"); expect([x.agree, x.open]).toEqual([true, 0]); } // an answered question stays listed as done
}, 60_000);
each("lives by chance, for a comparison between two versions", async () => {
  const from = Number(process.env.FROM ?? 1), n = Number(process.env.N ?? 0);
  for (let seed = from; seed < from + n; seed++) {
    let q = seed * 7919; const r = () => { q = (q + 0x6d2b79f5) | 0; let t = Math.imul(q ^ (q >>> 15), 1 | q); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!, ops: Op[] = [["image", "a"], ["image", "b"], ["image", "c"]]; let t = 0;
    for (let i = 0; i < 14; i++) { const p = pick(["a", "a", "b", "b", "c"]), k = r(); ops.push(k < 0.34 ? E(p, `t${++t}`, pick(["s1", "s1", "s2"])) : k < 0.66 ? S(p) : k < 0.71 ? ["nopush", p] : k < 0.76 ? ["lostpush", p] : k < 0.82 ? ["inside", p, "s1", `t${++t}`] : k < 0.87 ? ["del", p, "s1"] : k < 0.91 ? ["image", p] : k < 0.94 ? ["back", p] : ["clock", p, pick([0, 0, 1, -1])]); }
    const x = await live(ops, "abc").catch((e: Error) => ({ error: e.message.slice(0, 200) }) as never as Awaited<ReturnType<typeof live>>);
    tell({ case: `seed ${seed}`, agree: x.agree, found: x.texts, questions: x.questions, error: (x as { error?: string }).error, ops });
  }
}, 3_600_000);
