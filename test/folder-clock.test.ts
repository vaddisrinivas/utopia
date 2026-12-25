// One's own devices over a folder, a clock wrong by more than the five minutes a time may be ahead (row 420): the readable files are a copy of what the merge holds, never an edit.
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
let sealed = false; // the files under the sync key, as they are unless the person wants them readable
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => { sealed = false; vi.unstubAllGlobals(); vi.useRealTimers(); });
type Row = { id: string; name: string };

/** With the setting "Keep files readable", so a person can edit them. */
async function phones(...ids: string[]) {
  const media: Record<string, Uint8Array> = {}, holds: Record<string, Record<string, Uint8Array>> = {}, disks: Record<string, Map<string, string>> = {};
  let hook: ((n: string) => Promise<void>) | undefined, now = "";
  const files: Record<string, string> = {}, off: Record<string, number> = {}, dev: Record<string, { library: typeof import("@utopia/device/device").library; held: typeof import("@utopia/sync/hold").heldGroups; use: () => void }> = {};
  let clock = T0;
  shared.folder = { name: "mem", list: async () => [...Object.keys(files), ...Object.keys(media)], read: async (n: string) => files[n] ?? null, write: async (n: string, t: string) => { const h = hook; await h?.(n); files[n] = t; }, readBytes: async (n: string) => media[n] ?? null, writeBytes: async (n: string, b: Uint8Array) => void (media[n] = b), remove: async (n: string) => void (delete files[n], delete media[n]), url: async (n: string) => n };
  vi.stubGlobal("location", { origin: "https://app.test" });
  vi.stubGlobal("caches", { open: async () => ({ match: async (k: string) => { const b = holds[now]![k]; return b && new Response(b as Uint8Array<ArrayBuffer>, { headers: { "content-type": "audio/mpeg" } }); }, put: async (k: string, x: Response) => void (holds[now]![k] = new Uint8Array(await x.arrayBuffer())), delete: async (k: string) => delete holds[now]![k] }) });
  const start = async (id: string) => {
    holds[id] ??= {};
    const disk = (disks[id] ??= new Map<string, string>(sealed ? [] : [["utopia:storePlain", "1"]])), use = () => void Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
    use(); vi.resetModules();
    const { library } = await import("@utopia/device/device");
    vi.spyOn(library, "syncSoon").mockImplementation(() => undefined as never);
    dev[id] = { library, use, held: (await import("@utopia/sync/hold")).heldGroups };
  };
  for (const id of ids) await start(id);
  const on = (id: string) => { clock += 1000; vi.setSystemTime(clock + (off[id] ?? 0)); dev[id]!.use(); now = id; return dev[id]!.library; };
  const row = (id: string, name: string, uri = "x") => ({ id, name, uri, times: 1, on: true }), rows = (id: string) => (on(id).data(APP)?.sounds ?? []) as Row[], put = (id: string, sounds: object[]) => on(id).save(APP, { ...on(id).data(APP), sounds } as never);
  const code = { relay: "folder-only", code: "folder clock apple river stone cloud" };
  const all = {
    row, rows, put, media, texts: (id: string) => rows(id).map((x) => x.name).join(" "), start,
    join: async (id: string) => { await start(id); on(id).setSync(code as never); },
    /** Another phone's whole round, in the middle of the next write of file `n`. */
    during: (n: string, id: string) => { hook = async (x) => { if (x !== n) return; hook = undefined; const back = now; await on(id).syncFolder(); on(back); }; },
    keepMedia: async (id: string, n: string, b: Uint8Array) => { on(id); holds[id]![`https://app.test/__media/${n}`] = b; },
    files, name: (id: string) => ((on(id).data(APP)?.sounds ?? []) as Row[])[0]?.name, held: (id: string) => (on(id), dev[id]!.held().length), asked: (id: string) => JSON.stringify(on(id).conflicts()), wait: (min: number) => { clock += min * MIN; }, clock: (id: string, min: number) => { off[id] = min * MIN; },
    type: (id: string, name: string) => on(id).save(APP, { ...on(id).data(APP), sounds: [{ id: "s1", name, uri: "x", times: 1, on: true }] } as never), sync: (id: string) => on(id).syncFolder(),
  };
  for (const id of ids) on(id).setSync(code as never);
  on(ids[0]!).install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")))); all.type(ids[0]!, "seed");
  for (let i = 0; i < 2; i++) for (const id of ids) await all.sync(id);
  return all;
}

it.each([10, 60, 365 * 24 * 60])("a clock that was %s minutes ahead and is right again: what is typed after stays", async (min) => {
  const p = await phones("a");
  p.clock("a", min); p.type("a", "A"); await p.sync("a");
  p.clock("a", 0); p.type("a", "B"); await p.sync("a"); await p.sync("a");
  expect([p.name("a"), p.asked("a")]).toEqual(["B", "[]"]);
});
it("a phone whose clock is ahead types, another types over what it sees: the later text stands on both", async () => {
  const p = await phones("a", "b");
  p.clock("a", 10); p.type("a", "A"); await p.sync("a"); await p.sync("b"); p.type("b", "B"); await p.sync("b");
  p.wait(30); for (let i = 0; i < 2; i++) { await p.sync("a"); await p.sync("b"); }
  for (const v of ["A", "B"]) expect(p.name("a") === v || p.asked("a").includes(`"${v}"`)).toBe(true);
  expect(p.name("a")).toBe(p.name("b"));
});
it("a phone whose clock is behind syncs in between: it waits with the new text, and the old one doesn't come back over it", async () => {
  const p = await phones("a", "b");
  p.clock("b", -60); p.type("a", "A"); await p.sync("a"); await p.sync("b"); await p.sync("a");
  expect([p.name("a"), p.asked("a")]).toEqual(["A", "[]"]);
  p.clock("b", 0); await p.sync("b"); await p.sync("a");
  expect([p.name("a"), p.name("b"), p.asked("a")]).toEqual(["A", "A", "[]"]);
});
it.each([["right", 0], ["10 minutes ahead at the text before", 10]])("a file edited by hand comes in, clock %s", async (_, min) => {
  const p = await phones("a");
  p.clock("a", min); p.type("a", "A"); await p.sync("a"); p.clock("a", 0);
  p.files[FILE] = p.files[FILE]!.replace('"A"', '"by hand"');
  await p.sync("a"); p.wait(30); await p.sync("a");
  for (const v of ["by hand", ...(min ? ["A"] : [])]) expect(p.name("a") === v || p.asked("a").includes(`"${v}"`), v).toBe(true);
  if (!min) expect(p.name("a")).toBe("by hand");
});
it("a file edited by hand while a phone waits with another's text: it is kept for the person to choose, and the text stays", async () => {
  const p = await phones("a", "b");
  p.clock("b", -60); p.type("a", "A"); await p.sync("a"); await p.sync("b");
  p.files[FILE] = p.files[FILE]!.replace('"A"', '"by hand"');
  await expect(p.sync("b")).rejects.toThrow("still uploading"); // not what the index names: for ten minutes it may be an upload on its way
  p.clock("b", 0); for (let i = 0; i < 3; i++) { p.wait(6); await p.sync("b").catch(() => undefined); }
  await p.sync("a"); await p.sync("b");
  expect([p.name("a"), p.name("b"), p.held("b")]).toEqual(["A", "A", 1]);
});

const DONE = [["edited", "one changed"], ["deleted", "two three"], ["put in another order", "three one two"], ["added", "one two three four"]] as const;
for (const seal of [false, true]) for (const min of [6, 60, 365 * 24 * 60, -60, -365 * 24 * 60]) it.each(DONE)(`a list, clock ${min} minutes off at the text before and right again${seal ? ", files sealed" : ""}: what is %s after stays`, async (what, want) => {
  sealed = seal;
  const p = await phones("a", "b"), [one, two, three] = [p.row("1", "one"), p.row("2", "two"), p.row("3", "three")];
  p.clock("a", min); p.put("a", [one!, two!, three!]); await p.sync("a");
  p.clock("a", 0); p.put("a", what === "edited" ? [p.row("1", "one changed"), two!, three!] : what === "deleted" ? [two!, three!] : what === "added" ? [one!, two!, three!, p.row("4", "four")] : [three!, one!, two!]);
  const now = p.texts("a"); await p.sync("a");
  if (min < 365 * 24 * 60) p.wait(120); // else it stays ahead: the other phone waits with it
  for (let i = 0; i < 2; i++) for (const id of ["a", "b"]) await p.sync(id);
  expect(p.texts("a")).toBe(now); expect(now).toContain(want);
  if (min < 365 * 24 * 60) expect([p.texts("b"), p.asked("a")]).toEqual([now, "[]"]);
});
it("whoever wrote with the fast clock never comes back, and the next writer waits: a third phone gets the text from the folder", async () => {
  const p = await phones("a", "b");
  p.clock("a", 60); p.type("a", "A"); await p.sync("a"); await p.sync("b"); await p.sync("b"); // a is gone from here on
  await p.join("c"); await p.sync("c"); p.wait(120); await p.start("b"); // (closed and opened again)
  for (let i = 0; i < 2; i++) for (const id of ["b", "c"]) await p.sync(id);
  expect([p.name("b"), p.name("c"), p.asked("b")]).toEqual(["A", "A", "[]"]);
});
it.each(["changes", "deletes"])("a slow phone %s the row while it waits with another text: nothing goes in silence, and it stays settled", async (what) => {
  const p = await phones("a", "b");
  p.clock("b", -60); p.type("a", "A"); await p.sync("a"); await p.sync("b");
  p.put("b", what === "deletes" ? [] : [p.row("s1", "B")]); await p.sync("b"); await p.sync("a"); p.clock("b", 0); p.wait(5);
  for (let i = 0; i < 3; i++) for (const id of ["b", "a"]) await p.sync(id);
  for (const v of what === "deletes" ? ["A"] : ["A", "B"]) expect(p.name("a") === v || p.asked("a").includes(`"${v}"`), v).toBe(true);
  expect(p.asked("a")).not.toBe("[]"); expect(p.texts("a")).toBe(p.texts("b"));
  const then = p.texts("a"), files = JSON.stringify(p.files); p.wait(200 * 24 * 60); for (const id of ["a", "b", "a"]) await p.sync(id); // (compaction)
  expect([p.texts("a"), p.texts("b")]).toEqual([then, then]); expect(files).not.toBe("{}");
});
it("two rounds at once, one of a phone that waits: both texts are there after", async () => {
  const p = await phones("a", "b");
  p.clock("b", -60); p.put("a", [p.row("s1", "A")]); await p.sync("a"); await p.sync("b");
  p.put("b", [...p.rows("b"), p.row("s2", "of b")]); p.put("a", [...p.rows("a"), p.row("s3", "of a")]);
  p.during("utopia.crdt.json", "a"); await p.sync("b"); p.clock("b", 0); p.wait(5);
  for (let i = 0; i < 3; i++) for (const id of ["a", "b"]) await p.sync(id);
  for (const id of ["a", "b"]) expect(p.texts(id).split(/ (?=A|of)/).sort()).toEqual(["A", "of a", "of b"]);
});
it("a calm round of a phone that waits writes nothing", async () => {
  const p = await phones("a", "b");
  p.clock("b", -60); p.type("a", "A"); await p.sync("a"); await p.sync("b"); await p.sync("b"); const was = JSON.stringify(p.files); await p.sync("b"); await p.sync("a"); await p.sync("b");
  expect(JSON.stringify(p.files)).toBe(was);
});
it("a sound put in place of another by a phone ahead stays in the folder while a slow one waits with it", async () => {
  const { sum, fileName } = await import("@utopia/sync/folder"), p = await phones("a", "b"), sound = async (id: string, i: number) => { const b = new Uint8Array([i, 2, 3]), n = fileName(APP, sum(b), "mp3"); await p.keepMedia(id, n, b); return n; };
  const [one, two] = [await sound("a", 1), await sound("a", 2)];
  p.put("a", [p.row("s1", "one", `media:${one}`)]); await p.sync("a"); await p.sync("b");
  p.clock("b", -5 * 24 * 60); p.put("a", [p.row("s1", "two", `media:${two}`)]); await p.sync("a");
  for (let i = 0; i < 4; i++) { p.wait(24 * 60); for (const id of ["b", "a"]) await p.sync(id); }
  p.clock("b", 0); for (const id of ["b", "a", "b"]) await p.sync(id);
  expect([p.texts("a"), p.texts("b"), p.asked("a")]).toEqual(["two", "two", "[]"]); expect([...(p.media[two] ?? [])]).toEqual([2, 2, 3]);
});
