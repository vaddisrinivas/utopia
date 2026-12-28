// Attack on row 420's fix (lane ATTACK3). Harness from test/folder-clock.test.ts. One's own devices over a folder, a clock wrong by more than the five minutes a time may be ahead (row 420): the readable files are a copy of what the merge holds, never an edit.
// Run on the app's own library, each phone a start of its own.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { quickPrimitives } from "./helpers/quickPrimitives";
quickPrimitives();
const shared = vi.hoisted(() => ({ folder: null as unknown }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)), secretsReady: async () => undefined }));
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => shared.folder }));
const T0 = 1_700_000_000_000, MIN = 60_000, APP = "audio-loop", FILE = `${APP}.data.json`;
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());
type Row = { id: string; name: string };

/** With the setting "Keep files readable", so a person can edit them. */
async function phones(...ids: string[]) {
  return set("folder-only", ...ids);
}
async function set(relay: string, ...ids: string[]) {
  const files: Record<string, string> = {}, off: Record<string, number> = {}, dev: Record<string, { library: typeof import("@utopia/device/device").library; held: typeof import("@utopia/sync/hold").heldGroups; use: () => void }> = {};
  let clock = T0;
  shared.folder = { name: "mem", list: async () => Object.keys(files), read: async (n: string) => files[n] ?? null, write: async (n: string, t: string) => void (files[n] = t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void delete files[n], url: async (n: string) => n };
  for (const id of ids) {
    const disk = new Map<string, string>([["utopia:storePlain", "1"]]), use = () => void Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
    use(); vi.resetModules();
    const { library } = await import("@utopia/device/device");
    vi.spyOn(library, "syncSoon").mockImplementation(() => undefined as never);
    dev[id] = { library, use, held: (await import("@utopia/sync/hold")).heldGroups };
  }
  const on = (id: string) => { clock += 1000; vi.setSystemTime(clock + (off[id] ?? 0)); dev[id]!.use(); return dev[id]!.library; };
  const all = {
    files, name: (id: string) => ((on(id).data(APP)?.sounds ?? []) as Row[])[0]?.name, held: (id: string) => (on(id), dev[id]!.held().length), asked: (id: string) => JSON.stringify(on(id).conflicts()), wait: (min: number) => { clock += min * MIN; }, clock: (id: string, min: number) => { off[id] = min * MIN; },
    round: (id: string) => on(id).sync(), type: (id: string, name: string) => on(id).save(APP, { ...on(id).data(APP), sounds: [{ id: "s1", name, uri: "x", times: 1, on: true }] } as never), sync: (id: string) => on(id).syncFolder(), busy: (id: string) => on(id).folderBusy,
    names: (id: string) => ((on(id).data(APP)?.sounds ?? []) as Row[]).map((r) => r.name),
    add: (id: string, name: string) => { const l = on(id), d = l.data(APP); l.save(APP, { ...d, sounds: [...((d?.sounds ?? []) as Row[]), { id: name, name, uri: "x", times: 1, on: true }] } as never); },
  };
  for (const id of ids) on(id).setSync({ relay, code: "folder clock apple river stone cloud" } as never);
  on(ids[0]!).install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); all.type(ids[0]!, "seed");
  for (let i = 0; i < 2; i++) for (const id of ids) await all.sync(id);
  return all;
}

const say = (...x: unknown[]) => void process.stderr.write(`SAID ${x.map((y) => (typeof y === "string" ? y : JSON.stringify(y))).join(" ")}\n`);
type P = Awaited<ReturnType<typeof phones>>;
const see = (p: P, ...ids: string[]) => ids.map((id) => ({ id, name: p.name(id), held: p.held(id), asked: (p.asked(id).match(/by hand|"A"|"B"|seed/g) ?? []).join() }));
/** "by hand" is somewhere the person finds it. */
const kept = (p: P, id: string) => p.name(id) === "by hand" || p.asked(id).includes('"by hand"') || p.held(id) > 0;
const hand = (p: P, from: RegExp, to = '"by hand"') => { expect(p.files[FILE]).toMatch(from); p.files[FILE] = p.files[FILE]!.replace(from, to); };
const settle = async (p: P, ...ids: string[]) => { for (let i = 0; i < 4; i++) { p.wait(6); for (const id of ids) await p.sync(id).catch((e: Error) => say("sync", id, e.message.slice(0, 60))); } };

for (const [name, min] of [["10 minutes", 10], ["a year", 365 * 24 * 60]] as const) {
  it(`hand edit while the other phone waits, the fast one syncs first (ahead ${name})`, async () => {
    const p = await phones("a", "b");
    p.clock("a", min); p.type("a", "A"); await p.sync("a"); p.clock("a", 0); await p.sync("b");
    hand(p, /"A"/); await settle(p, "a", "b");
    say("fast first", name, see(p, "a", "b"), p.files[FILE]!.slice(0, 120));
    expect([kept(p, "a") || kept(p, "b"), p.name("a") === p.name("b") || p.asked("b").includes('"A"') || min > 10]).toEqual([true, true]);
  });
  it(`hand edit while the other phone waits, the waiting one syncs first (ahead ${name})`, async () => {
    const p = await phones("a", "b");
    p.clock("a", min); p.type("a", "A"); await p.sync("a"); p.clock("a", 0); await p.sync("b");
    hand(p, /"A"/); await settle(p, "b", "a");
    say("waiting first", name, see(p, "a", "b"), p.files[FILE]!.slice(0, 120));
    expect(kept(p, "a") || kept(p, "b")).toBe(true);
    if (min === 10) { p.wait(30); await settle(p, "b", "a"); say("waited out", see(p, "a", "b")); expect(kept(p, "a") || kept(p, "b")).toBe(true); }
  });
}
it("hand edit by a person whose only other phone is gone: b waits, edits the file, the file and b keep it", async () => {
  const p = await phones("a", "b");
  p.clock("a", 60); p.type("a", "A"); await p.sync("a"); await p.sync("b");
  hand(p, /"A"/); await settle(p, "b"); say("b alone", see(p, "b"), p.files[FILE]!.slice(0, 120));
  expect(kept(p, "b")).toBe(true); p.wait(120); await settle(p, "b"); say("b alone later", see(p, "b"));
  expect(kept(p, "b")).toBe(true);
});
/** Somebody edits the file while b's round, with an edit of its own, is under way: as soon as `at` is read or written. */
async function meanwhile(op: "read" | "write", at: string) {
  const p = await phones("a", "b");
  p.type("a", "A"); await p.sync("a"); await p.sync("b"); p.type("b", "B");
  const folder = shared.folder as { read(n: string): Promise<string | null>; write(n: string, t: string): Promise<void> }, { read, write } = folder;
  let done = false;
  const once = (n: string) => { if (!done && n === at) { done = true; hand(p, /"A"/); } };
  if (op === "read") folder.read = async (n) => { const t = await read(n); once(n); return t; };
  else folder.write = async (n, t) => { once(n); return write(n, t); };
  await p.sync("b").catch((e: Error) => say("mid", e.message.slice(0, 80))); Object.assign(folder, { read, write });
  expect(done).toBe(true);
  await settle(p, "b", "a"); say("mid-round", op, see(p, "a", "b"));
  return kept(p, "a") || kept(p, "b");
}
it("the file changes after a round read it and before it writes it: the change is not written over", async () => {
  expect(await meanwhile("read", "utopia.crdt.json")).toBe(true);
});
it("the file changes again before every write: the round ends without an error, nothing is written over, and the next one takes the change in", async () => {
  const p = await phones("a", "b");
  p.type("a", "A"); await p.sync("a"); await p.sync("b"); p.add("b", "of b"); // b has something to write, whatever the file says
  const folder = shared.folder as { read(n: string): Promise<string | null> }, read = folder.read;
  let n = 0;
  folder.read = async (x) => { if (x === FILE && n < 40) p.files[FILE] = p.files[FILE]!.replace(/"name": "[^"]*"/, `"name": "by hand${++n % 2 ? " " : ""}"`); return read(x); };
  const said = await p.sync("b").catch((e: Error) => e.message); folder.read = read;
  say("changes on and on", said, "reads of the file", n, p.files[FILE]!.slice(0, 120));
  expect([said, n < 40, p.busy("b")]).toEqual([false, true, true]); expect(p.files[FILE]).toContain('"by hand');
  p.files[FILE] = p.files[FILE]!.replace('"by hand "', '"by hand"'); await settle(p, "b", "a"); say("afterwards", see(p, "a", "b"));
  expect([kept(p, "a") || kept(p, "b"), p.busy("b")]).toEqual([true, false]);
  for (const id of ["a", "b"]) expect(p.names(id)).toContain("of b");
});
// Known limit where a folder has no way to say "write only if nobody changed it since" (a WebDAV server with ETags has: ADR 0181, test/folder.test.ts): what is saved between the round's last look at the file and its write, a moment later, is lost.
// quarantine: srinivas until 2027-03-31: known limit, a folder has no write-only-if-unchanged; passes only while the limit is there
it.fails("the file changes between a round's last look and its write: the change is not written over", async () => {
  expect(await meanwhile("write", FILE)).toBe(true);
});

/* ---- the relay: the mirror of what it holds now has the values from the future too ---- */
it("relay: while a phone waits, rounds add no question and nothing is lost; the value arrives when the clock reaches it", async () => {
  const { mkdtempSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path");
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-420-")); process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(r.address() as { port: number }).port}`, real = globalThis.fetch;
  let writes = 0;
  globalThis.fetch = ((u: never, o?: RequestInit) => { if (o?.method && o.method !== "GET") writes++; return real(u, o); }) as typeof fetch;
  const p = await set(url, "a", "b");
  for (let i = 0; i < 2; i++) for (const id of ["a", "b"]) await p.round(id);
  p.clock("a", 60); p.type("a", "A"); await p.round("a"); p.clock("a", 0);
  writes = 0; const seen: number[] = [];
  for (let i = 0; i < 4; i++) { await p.round("b"); await p.round("a"); seen.push(writes); }
  say("relay waiting: writes after each pair", seen, see(p, "a", "b"), "a asked", p.asked("a").slice(0, 200), "b asked", p.asked("b").slice(0, 200));
  expect([p.name("a"), p.asked("a"), p.asked("b")]).toEqual(["A", "[]", "[]"]);
  p.wait(90); for (let i = 0; i < 2; i++) { await p.round("b"); await p.round("a"); }
  say("relay later", see(p, "a", "b"));
  expect([p.name("a"), p.name("b"), p.asked("a"), p.asked("b")]).toEqual(["A", "A", "[]", "[]"]);
  globalThis.fetch = real; r.close();
});
