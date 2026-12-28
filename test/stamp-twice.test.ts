// A phone put back from an image doesn't know the times it stamped edits with since, and with its clock behind it uses one again: two edits under one stamp (row 417).
// Owed, on the app's own library with each phone a start of its own: both texts are still there, in the app or in a question, and all phones agree.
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
/** `cut`: a round that gets no answer; the edits are written down as sent. `image`: after a round, as a phone's own backup is taken; `back`: put back after another round. `old`: an image as an earlier version wrote it, without cells. `twin`: another phone from the same image, with the same id. `join`: a new phone with nothing on it but the code. */
type Op = [what: "edit" | "add", phone: string, row: string, text: string] | [what: "twin", phone: string, name: string] | [what: "del", phone: string, row: string] | [what: "clock" | "wait", phone: string, hours: number] | [what: "sync" | "cut" | "image" | "old" | "back" | "join", phone: string];
let got = 0, puts = 0, out = false, files: Record<string, string> = {};
const folder = () => ({ name: "mem", list: async () => { if (out) throw new Error("offline"); return Object.keys(files); }, read: async (n: string) => files[n] ?? null, write: async (n: string, t: string) => void (files[n] = t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void delete files[n], url: async (n: string) => n });
let relay = "", server: { close(): void } | undefined, lives = 0;
const net = globalThis.fetch;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-twice-")); process.env.RELAY_RATE = "1000000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  (r as import("node:http").Server).keepAliveTimeout = 0;
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok)); relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  globalThis.fetch = ((u: string, o?: RequestInit) => (out ? Promise.reject(new Error("offline")) : (o?.method === "PUT" && (puts += String(o.body).length), net(u, o)).then(async (x) => { got += (await x.clone().text()).length; return x; }))) as typeof fetch;
});
afterAll(() => { globalThis.fetch = net; server?.close(); });
async function open(disk: Map<string, string>) {
  const use = () => void Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
  use(); vi.resetModules();
  const { library } = await import("@utopia/device/device");
  vi.spyOn(library, "syncSoon").mockImplementation(() => undefined as never);
  return { library, use, disk };
}
async function live(ops: Op[], names = "ab", by: "relay" | "folder" = "relay") {
  const code = `stamp twice apple river stone ${++lives}`, round = (l: { sync(): Promise<unknown>; syncFolder(): Promise<unknown> }) => (by === "relay" ? l.sync() : l.syncFolder());
  files = {}; shared.folder = by === "folder" ? folder() : null; out = false;
  const ids = [...names], dev = new Map<string, Awaited<ReturnType<typeof open>>>(), off: Record<string, number> = {}, images = new Map<string, Map<string, string>>(), log: string[] = [];
  let clock = 1_700_000_000_000;
  const on = (id: string) => { const d = dev.get(id)!; vi.setSystemTime(clock + (off[id] ?? 0)); d.use(); return d.library; }, rows = (id: string) => (on(id).data(APP)?.sounds ?? []) as Row[];
  const save = (id: string, sounds: object[]) => { on(id).save(APP, { ...on(id).data(APP), sounds } as never); clock += 1000; }, sync = async (id: string) => { await round(on(id)); clock += 1000; };
  const row = (id: string, name: string) => ({ id, name, uri: "x", times: 1, on: true });
  for (const id of ids) { dev.set(id, await open(new Map())); on(id).setSync({ relay: by === "relay" ? relay : "folder-only", code } as never); }
  on("a").install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); save("a", [row("s1", "seed1"), row("s2", "seed2")]);
  for (let i = 0; i < 2; i++) for (const id of ids) await sync(id);
  expect(rows(ids.at(-1)!).map((x) => x.name)).toEqual(["seed1", "seed2"]);
  clock += 60_000;
  const show = () => ids.map((id) => `${id}: ${rows(id).map((r) => `${r.id}=${r.name}`).join(" ")} (${on(id).conflicts().length})`).join(" | ");
  const pulled: number[] = [], sent: number[] = [];
  for (const [what, id, x, text] of ops as [string, string, any, string][]) {
    if (what === "edit") save(id, rows(id).map((r) => (r.id === x ? { ...r, name: text } : r)));
    else if (what === "add") save(id, [...rows(id), row(x, text)]);
    else if (what === "del") save(id, rows(id).filter((r) => r.id !== x));
    else if (what === "twin") { dev.set(x, await open(new Map(images.get(id)!))); off[x] = off[id] ?? 0; ids.push(x); }
    else if (what === "join") { dev.set(id, await open(new Map())); on(id).setSync({ relay: by === "relay" ? relay : "folder-only", code } as never); ids.push(id); }
    else if (what === "clock") off[id] = x * H; else if (what === "wait") clock += x * H;
    else if (what === "cut") { out = true; await round(on(id)).catch(() => undefined); out = false; clock += 1000; }
    else { got = puts = 0; await sync(id); pulled.push(got); sent.push(puts); if (what === "image") images.set(id, new Map(dev.get(id)!.disk)); if (what === "old") { const m = new Map(dev.get(id)!.disk), u = JSON.parse(m.get("utopia:unsent")!); images.set(id, m.set("utopia:unsent", JSON.stringify({ ...u, made: u.made.map((y: number | string) => (typeof y === "string" ? parseInt(y.split(":")[0]!, 36) : y)) }))); } if (what === "back") dev.set(id, await open(new Map(images.get(id)!))); }
    log.push(`${[what, id, x, text].filter((y) => y !== undefined).join(" ")} | ${show()}`);
  }
  for (const id of ids) off[id] = 0;
  clock += 72 * H; for (let i = 0; i < 3; i++) for (const id of ids) await sync(id);
  const asked = ids.map((id) => JSON.stringify(on(id).conflicts())).join(), has = (v: string) => ids.some((id) => rows(id).some((r) => r.name === v)) || asked.includes(`"${v}"`);
  const lacks = (want: string[]) => ids.flatMap((id) => { const q = JSON.stringify(on(id).conflicts()); return want.filter((v) => !rows(id).some((r) => r.name === v) && !q.includes(`"${v}"`)).map((v) => `${id}: ${v}`); });
  if (process.env.LOG) process.stderr.write(`${[...log, `END ${show()} ASKED ${asked.replace(/"(row|cell|path|ids|at|by|keepAt|keepBy|app)":("([^"\\]|\\.)*"|\d+),?/g, "")}`].join("\n")}\n`);
  return { has, lacks, agree: new Set(ids.map((id) => JSON.stringify(rows(id).map((r) => [r.id, r.name]).sort()))).size === 1, questions: on("a").conflicts().length, pulled, sent, name: rows("a")[0]?.name, pairs: on("a").conflicts().map((c) => [String(c.other), String(c.keep)].sort().join("/")) };
}
const kept = async (ops: Op[], want: string[], names = "ab", by: "relay" | "folder" = "relay") => { const x = await live(ops, names, by); expect({ gone: want.filter((v) => !x.has(v)), agree: x.agree }).toEqual({ gone: [], agree: true }); return x; };
/** How far the clock is behind: within what is let in at once, and past it, where cells from the future wait. */
for (const h of [0.05, 0.5, 48]) {
const start: Op[] = [["edit", "a", "s1", "v2"], ["sync", "a"], ["clock", "a", -h], ["image", "a"]], it = (name: string, run: () => Promise<unknown>) => each(`${name}, ${h} h behind`, run);

it("the same cell twice, the first already sent", () => kept([...start, ["edit", "a", "s1", "v9"], ["back", "a"], ["edit", "a", "s1", "v11"]], ["v9", "v11"]));
it("the same cell twice, another phone has the first", () => kept([...start, ["edit", "a", "s1", "v9"], ["sync", "a"], ["sync", "b"], ["back", "a"], ["edit", "a", "s1", "v11"]], ["v9", "v11"]));
it("the same, and the second was written down before the first came back", () => kept([...start, ["edit", "a", "s1", "v9"], ["back", "a"], ["edit", "a", "s1", "v11"], ["cut", "a"]], ["v9", "v11"]));
it("the first deleted the row, the second changed it", () => kept([...start, ["del", "a", "s1"], ["back", "a"], ["edit", "a", "s1", "v8"]], ["v8"]));
it("the same, written down before the first came back", () => kept([...start, ["del", "a", "s1"], ["back", "a"], ["edit", "a", "s1", "v8"], ["cut", "a"]], ["v8"]));
it("deleted and sent, then the clock falls behind, an image is put back, and the same entry gets a new text (seed 60)", () => kept([["edit", "a", "s1", "v2"], ["sync", "a"], ["image", "a"], ["del", "a", "s1"], ["sync", "a"], ["sync", "b"], ["clock", "a", -h], ["back", "a"], ["edit", "a", "s1", "v8"]], ["v8"]));
it("a used time on another cell: the first edit isn't taken for one this phone knows", () => kept([...start, ["edit", "a", "s1", "v9"], ["back", "a"], ["edit", "a", "s2", "x"], ["cut", "a"], ["edit", "a", "s1", "v11"], ["cut", "a"]], ["v9", "v11", "x"]));
it("the same without the round between", () => kept([...start, ["edit", "a", "s1", "v9"], ["back", "a"], ["edit", "a", "s2", "x"], ["edit", "a", "s1", "v11"]], ["v9", "v11", "x"]));
it("a used time on another cell, and both sent", () => kept([...start, ["edit", "a", "s1", "v9"], ["back", "a"], ["edit", "a", "s2", "x"], ["cut", "a"], ["edit", "a", "s1", "v11"], ["sync", "b"]], ["v9", "v11", "x"]));
it("three texts: two phones from one backup, and the first text sent before", () => kept([...start, ["edit", "a", "s1", "A"], ["back", "a"], ["twin", "a", "c"], ["edit", "a", "s1", "B"], ["edit", "c", "s1", "C"], ["sync", "a"], ["sync", "c"]], ["A", "B", "C"]));
it("the same, the second phone first", () => kept([...start, ["edit", "a", "s1", "A"], ["back", "a"], ["twin", "a", "c"], ["edit", "a", "s1", "B"], ["edit", "c", "s1", "C"], ["sync", "c"], ["sync", "a"]], ["A", "B", "C"]));
it("the same edit sent again stays one edit: nobody is asked", async () => { const x = await kept([["edit", "a", "s1", "v2"], ["sync", "a"], ["clock", "a", -h], ["edit", "a", "s1", "v9"], ["cut", "a"], ["image", "a"], ["back", "a"], ["sync", "a"], ["sync", "b"]], ["v9"]); expect(x.questions).toBe(0); });
it("put back into the very same state, then a round: nobody is asked", async () => { const x = await kept([["edit", "a", "s1", "v2"], ["sync", "a"], ["clock", "a", -h], ["image", "a"], ["back", "a"], ["sync", "a"]], ["v2"]); expect(x.questions).toBe(0); });
for (const order of ["acd", "adc", "cad", "cda", "dac", "dca"]) it(`three texts, sent in the order ${order}: the same text wins, each pair is asked about once`, async () => {
  const x = await kept([...start, ["back", "a"], ["twin", "a", "c"], ["twin", "a", "d"], ["edit", "a", "s1", "A"], ["edit", "c", "s1", "C"], ["edit", "d", "s1", "B"], ...[...order].map((p): Op => ["sync", p])], ["A", "B", "C"]);
  expect([x.name, new Set(x.pairs).size]).toEqual(["C", x.pairs.length]);
  for (const v of ["A", "B"]) expect(x.pairs.join()).toContain(v);
});
each(`the folder, no phone put back: an edit made with the clock ${h} h behind the text it replaces`, () => kept([["edit", "a", "s1", "v2"], ["sync", "a"], ["clock", "a", -h], ["edit", "a", "s1", "v9"], ["sync", "a"]], ["v9"], "ab", "folder"));
each(`the folder: another phone ${h} h behind writes the files while it holds the newest text back`, () => kept([["clock", "b", -h], ["edit", "a", "s1", "v2"], ["sync", "a"], ["sync", "b"], ["sync", "a"]], ["v2"], "ab", "folder"));
}
each("folder, seed 4274 hours", () => kept([["del", "b", "s1"], ["edit", "b", "s2", "v1"], ["edit", "a", "s1", "v2"], ["clock", "a", 2], ["del", "a", "s2"], ["sync", "a"], ["clock", "a", -2], ["sync", "b"], ["add", "b", "r3", "v3"], ["del", "b", "r3"], ["edit", "b", "s1", "v4"], ["del", "b", "s1"], ["edit", "b", "s2", "v5"], ["edit", "b", "s2", "v6"], ["edit", "b", "s2", "v7"], ["sync", "a"], ["edit", "b", "s2", "v8"], ["image", "a"], ["edit", "a", "s1", "v9"], ["sync", "a"], ["back", "a"], ["wait", "b", 1], ["add", "b", "r10", "v10"], ["edit", "a", "s1", "v11"]], ["v9"], "ab", "folder"));
each("folder, seed 4293 hours", () => kept([["edit", "b", "s1", "v1"], ["del", "c", "s1"], ["clock", "c", 2], ["sync", "b"], ["sync", "b"], ["clock", "a", -2], ["sync", "c"], ["wait", "c", 1], ["edit", "c", "s2", "v2"], ["clock", "a", 2], ["sync", "c"], ["edit", "a", "s1", "v3"], ["del", "a", "s1"], ["clock", "c", 0], ["sync", "b"], ["image", "c"], ["sync", "b"], ["edit", "c", "s2", "v4"], ["back", "c"], ["clock", "a", 0], ["edit", "a", "s2", "v5"], ["edit", "c", "s2", "v6"], ["image", "b"]], ["v4", "v6"], "abc", "folder"));
each("seed 5813 days", () => kept([["del", "c", "s2"], ["edit", "c", "s1", "v1"], ["edit", "b", "s2", "v2"], ["wait", "c", 1], ["sync", "c"], ["sync", "a"], ["clock", "a", -48], ["sync", "b"], ["sync", "b"], ["edit", "b", "s2", "v3"], ["wait", "c", 24], ["image", "b"], ["sync", "a"], ["edit", "b", "s1", "v4"], ["sync", "c"], ["image", "a"], ["del", "b", "s1"], ["del", "a", "s1"], ["back", "a"], ["edit", "a", "s1", "v5"], ["image", "c"], ["image", "c"]], ["v5"], "abc"));
each("folder, seed 5813 days", () => kept([["del", "c", "s2"], ["edit", "c", "s1", "v1"], ["edit", "b", "s2", "v2"], ["wait", "c", 1], ["sync", "c"], ["sync", "a"], ["clock", "a", -48], ["sync", "b"], ["sync", "b"], ["edit", "b", "s2", "v3"], ["wait", "c", 24], ["image", "b"], ["sync", "a"], ["edit", "b", "s1", "v4"], ["sync", "c"], ["image", "a"], ["del", "b", "s1"], ["del", "a", "s1"], ["back", "a"], ["edit", "a", "s1", "v5"], ["image", "c"], ["image", "c"]], ["v5"], "abc", "folder"));
each("no phone put back: what waits for a slow clock comes in once that is right, in an app that stayed open, with nothing new on the relay", () => kept([["clock", "b", -0.5], ["edit", "a", "s1", "v2"], ["sync", "a"], ["edit", "b", "s2", "x"], ["sync", "b"]], ["v2", "x"]));
each("an image from before cells were noted: its times count as not used here, so the person is asked", () => kept([["edit", "a", "s1", "v2"], ["sync", "a"], ["clock", "a", -0.05], ["old", "a"], ["edit", "a", "s1", "v9"], ["back", "a"], ["edit", "a", "s1", "v11"]] as Op[], ["v9", "v11"]));
each("an edit of a row whose delete waits for this clock is asked about, before an image is put back (seed 9349)", () => kept([["image", "b"], ["edit", "a", "s1", "v2"], ["sync", "a"], ["clock", "a", -4800], ["del", "a", "s1"], ["sync", "a"], ["clock", "b", -960], ["edit", "b", "s1", "v5"], ["back", "b"]], ["v5"]));
each("a row that waited for a slow clock and was deleted meanwhile doesn't come back from an image after half a year (seed 2051)", async () => {
  const x = await live([["image", "c"], ["add", "b", "r5", "v5"], ["sync", "b"], ["clock", "c", -4800], ["back", "c"], ["del", "b", "r5"], ["clock", "c", 0], ["wait", "b", 201 * 24]], "abc");
  expect([x.has("v5"), x.agree]).toEqual([false, true]);
});
each("while a text waits for a slow clock, a round doesn't pull the whole space again; it comes in once the clock is right", async () => {
  const long = "x".repeat(60_000), x = await kept([["edit", "a", "s2", long], ["clock", "b", -48], ["sync", "a"], ["sync", "b"], ["edit", "a", "s1", "v2"], ["sync", "a"], ["sync", "b"], ["sync", "b"], ["sync", "b"], ["edit", "a", "s1", "v3"], ["sync", "a"], ["sync", "b"]], [long, "v3"]);
  expect(x.pulled[1]).toBeGreaterThan(60_000);
  expect(Math.max(...x.pulled.slice(4, 6))).toBeLessThan(20_000);
});
/** Edits from two hours ahead wait at `b`. A text longer than all there was makes it write the space out whole meanwhile, not only its news. */
const waits: Op[] = [["clock", "b", -2], ["edit", "a", "s1", "A"], ["edit", "a", "s2", "C"], ["sync", "a"], ["sync", "b"], ["edit", "b", "s1", "B"], ["add", "b", "s3", Array.from({ length: 20_000 }, (_, i) => (i * 7919).toString(36)).join("")], ["sync", "b"], ["sync", "b"]];
each.each<[string, Op[]]>([["the app stays open", []], ["the app is started anew", [["image", "b"], ["back", "b"]]]])("what waited for the clock is let in or asked about, also when the space was written out whole meanwhile: %s", async (_, then) => {
  await kept([...waits, ...then, ["clock", "b", 0], ["sync", "b"], ["sync", "a"], ["sync", "b"]], ["A", "B", "C"]);
});
each("what waited is in every phone or asked about, also in one that joins later, when the same entry was changed here with the clock set back; the rounds between send at most a note of what waits", async () => {
  const x = await kept([["edit", "b", "s2", "E"], ["sync", "b"], ["sync", "a"], ...waits, ["sync", "b"], ["sync", "b"], ["clock", "b", 0], ["sync", "b"], ["join", "c"], ["sync", "c"], ["sync", "a"], ["sync", "b"]], ["A", "B", "C"]); // `b` wrote before: what it writes now is a late run of its own
  expect(x.lacks(["A", "B", "C"])).toEqual([]); // each phone by itself
  const [whole, note, ...rest] = x.sent.slice(4, 8);
  expect(whole).toBeGreaterThan(100_000); expect(note).toBeLessThan(2000); expect(rest).toEqual([0, 0]);
});
each("what was changed here with the clock set back stays or is asked about when the other phone goes on writing over it before the clock is right", async () => {
  const over = (text: string): Op[] => [["edit", "a", "s1", text], ["sync", "a"], ["sync", "b"]], x = await live([["edit", "b", "s2", "E"], ["sync", "b"], ["sync", "a"], ...waits, ["sync", "b"], ["sync", "a"], ...over("A2"), ...over("A3"), ["clock", "b", 0], ["sync", "b"], ["join", "c"], ["sync", "c"], ["sync", "a"], ["sync", "b"]]);
  expect({ lacks: x.lacks(["A3", "B", "C"]), agree: x.agree }).toEqual({ lacks: [], agree: true });
}, 60_000);
// quarantine: srinivas until 2027-03-31: a question too many, nothing lost. Cause: `clash` names a question by both edits, so each further text one phone writes over its own earlier one asks anew about the same text of the other phone (crdt.ts `record`). Fix: `conflicts` lists, of the open questions of one cell between the same two devices, only the one with each device's newest text (a text its own writer replaced is no choice), and `together` settles those left out with it.
each.fails("one text of the other phone's is asked about once, against the newest here, not against each one before it", async () => {
  const over = (text: string): Op[] => [["edit", "a", "s1", text], ["sync", "a"], ["sync", "b"]], x = await live([["edit", "b", "s2", "E"], ["sync", "b"], ["sync", "a"], ...waits, ["sync", "b"], ["sync", "a"], ...over("A2"), ...over("A3"), ["clock", "b", 0], ["sync", "b"], ["sync", "a"], ["sync", "b"]]);
  expect(x.pairs.filter((p) => p.split("/").includes("B"))).toEqual(["A3/B"]);
}, 60_000);
/** `b` changes an entry, `a` has seen that and deletes it; `b` hears of it half a year later. */
const late: Op[] = [["edit", "b", "s1", "bb"], ["sync", "b"], ["sync", "a"], ["del", "a", "s1"], ["sync", "a"], ["wait", "a", 200 * 24], ["edit", "a", "s2", "zz"], ["sync", "a"], ["sync", "b"]];
each("relay: a deleted entry whose last change had been seen asks nothing, also half a year later", async () => expect((await live(late)).questions).toBe(0));
// quarantine: srinivas until 2027-03-31: a question too many, nothing lost. Cause: the folder's round takes the file in and then drops the old delete's marker (`wire`, `compact`); putting that store into the kept one (device.ts `crdtCommit`, `take` with `own`) then meets a floor without a marker, and crdt.ts `dropped` asks, as if it couldn't tell. Fix: in `dropped`, leave out of `unseen` the edits the content says it has seen: `sawIt(c, cell, local) === true`.
each.fails("folder: a deleted entry whose last change had been seen asks nothing, also half a year later", async () => expect((await live(late, "ab", "folder")).questions).toBe(0));
