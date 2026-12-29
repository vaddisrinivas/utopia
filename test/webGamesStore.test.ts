// Sealed web games on a device (docs/decisions/0026-sealed-web-games.md): adding one (fetch mocked), and saves, scores and rooms through hidden apps: two devices, one relay.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bridge, ROOM_PEOPLE } from "../src/games/bridge";
import { joinShare } from "@utopia/runtime/session/shared";
import { gameId, isGameApp, parseEntry } from "@utopia/spec/gameEntry";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
let relay = "";
vi.mock("@utopia/device/bundle", async (orig) => ({ ...(await orig<object>()), defaultRelay: () => relay }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); // no debounced whole-library sync; Date moves only when a test moves it

const devices: Record<string, Map<string, string>> = { a: new Map() };
let store = devices.a;
const on = (d: string) => (store = devices[d] ??= new Map());
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const games = await import("../src/games/store");

// the demo, with a large file made here (a real game's engine or pictures): it is fetched, hash-checked and kept like the rest
const big = Buffer.alloc(750_000, "large game file ");
const demo = JSON.parse(readFileSync("games/demo/entry.json", "utf8"));
const files = new Map(parseEntry(demo).files.map((f) => [f.path, readFileSync(f.path === "utopia-game.js" ? "src/games/utopia-game.js" : `games/demo/files/${f.path}`)])).set("big.js", big);
demo.files.push({ path: "big.js", sha256: createHash("sha256").update(big).digest("hex"), bytes: big.length });
const serve = (tamper?: string) => vi.fn(async (u: string) => {
  const path = decodeURIComponent(u.split(`${demo.commit}/`)[1]);
  const b = new Uint8Array(files.get(path) ?? []);
  if (path === tamper) b[0] ^= 1;
  return { ok: files.has(path), status: files.has(path) ? 200 : 404, arrayBuffer: async () => b.buffer } as unknown as Response;
});
const tick = (ms = 2000) => vi.setSystemTime(Date.now() + ms);

let server: { close(): void }, live = "";
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-games-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = live = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

describe("adding a game", () => {
  it("fetches each file from the pinned commit, keeps them only if every hash matches, and badges it not reviewed", async () => {
    on("a");
    const get = serve();
    const id = await games.addGame(demo, { get });
    expect(get.mock.calls.map((c) => c[0]).sort()).toEqual(demo.files.map((f: { path: string }) => games.sourceUrl(demo, f.path)).sort());
    expect(get.mock.calls[0][0]).toMatch(/^https:\/\/raw\.githubusercontent\.com\/vaddisrinivas\/utopia\/7f625d12[0-9a-f]{32}\//);
    expect(games.gameOf(id)!.reviewed).toBe(false);
    expect(games.installedGames().map((g) => g.id)).toEqual([id]);
    expect(games.filesOf(id).files.size).toBe(5);
    expect(library.ids()).toEqual([]); // files are not an app, and not in synced data
    store.set(`utopia:gamefiles:${id}`, store.get(`utopia:gamefiles:${id}`)!.replace(/"game\.js":"[^"]{8}/, '"game.js":"AAAAAAAA')); // changed on disk afterwards
    expect(() => games.filesOf(id)).toThrow(/game\.js isn't what this game was pinned to/);
  });
  it("adds nothing when a file doesn't match, can't be fetched, or the entry is bad", async () => {
    on("b");
    const other = { ...demo, name: "Orb Dash Two", repo: "https://github.com/someone/else" }, id = gameId(parseEntry(other));
    await expect(games.addGame(other, { get: serve("big.js") })).rejects.toThrow(/big\.js doesn't match the hash/);
    await expect(games.addGame(other, { get: vi.fn(async () => ({ ok: false, status: 404 }) as Response) })).rejects.toThrow(/Couldn't fetch/);
    await expect(games.addGame({ ...other, licence: "GPL-3.0" }, { get: serve() })).rejects.toThrow(/permissive list/);
    expect(games.gameOf(id)).toBeNull();
    expect([...store.keys()]).toEqual([]);
  });
  it("asks again when a game's hosts or needs change", () => {
    on("b");
    const e = parseEntry(demo);
    expect(games.agreed("x", e)).toBeNull();
    games.agree("x", e, { xr: true });
    expect(games.allowFor("x", e)).toBe(""); // the entry doesn't declare xr
    const xr = parseEntry({ ...demo, needs: { xr: true } });
    expect(games.agreed("x", xr)).toBeNull();
    games.agree("x", xr, { xr: true });
    expect(games.allowFor("x", xr)).toBe("xr-spatial-tracking");
    expect(games.allowFor("x", parseEntry({ ...demo, needs: { xr: true }, hosts: ["cdn.example.com"] }))).toBe(""); // new host: asked again
  });
});

const msg = (op: string, rest: object = {}) => ({ utopia: 1, id: 1, op, ...rest });

describe("saves and scores", () => {
  it("keep one slot per game, in hidden apps that sync like any other and stay off the home list", async () => {
    on("a");
    const one = games.backendFor("orb-1"), two = games.backendFor("orb-2");
    one.save({ level: 3 });
    expect(one.load()).toEqual({ level: 3 }); // before it is written
    one.flush();
    two.flush();
    expect(one.load()).toEqual({ level: 3 });
    expect(two.load()).toBeNull(); // another game's slot is not reachable
    two.save({ level: 9 }), two.flush();
    expect(one.load()).toEqual({ level: 3 });
    expect(library.ids().filter(isGameApp).sort()).toEqual(["wg-orb-1", "wg-orb-2"]);
    const { installed } = await import("@utopia/device/home");
    expect(installed().map((p) => p.utopia.id)).toEqual([]); // hidden from home
    expect(library.snapshot().apps["wg-orb-1"]).toBeTruthy(); // but in sync and backup
  });
  it("keep scores per game, best first, each device's own best 20", async () => {
    on("a");
    const one = games.backendFor("orb-1"), two = games.backendFor("orb-2");
    for (const v of [5, 50, 20]) one.score(v);
    two.score(7);
    expect((await one.scores()).map((s) => [s.value, s.me])).toEqual([[50, true], [20, true], [5, true]]);
    expect((await two.scores()).map((s) => s.value)).toEqual([7]);
    for (let i = 0; i < 30; i++) one.score(100 + i);
    const top = await one.scores();
    expect(top).toHaveLength(20);
    expect(top[0].value).toBe(129);
    expect(((library.data("wg-orb-1-scores")!.scores as unknown[]).length)).toBe(20);
  });
  it("only a game's own bridge reaches its data: every message lands in that game", async () => {
    on("a");
    const h1 = bridge(games.backendFor("orb-1")), h2 = bridge(games.backendFor("orb-2"));
    await h1(msg("save", { data: "mine" }));
    await h2(msg("save", { data: "yours" }));
    expect((await h1(msg("load")))?.value).toBe("mine");
    expect((await h2(msg("load")))?.value).toBe("yours");
    await h1(msg("score", { value: 1e6 }));
    expect(((await h2(msg("scores")))?.value as { value: number }[]).map((s) => s.value)).not.toContain(1e6);
  });
});

describe("rooms and shared scores", () => {
  it("need a relay, and say so", async () => {
    on("c");
    relay = "";
    await expect(games.backendFor("orb-1").room.create()).rejects.toThrow(/relay/);
    await expect(games.backendFor("orb-1").link("scores")).rejects.toThrow(/relay/);
    relay = live;
  });
  it("never say saved when the device refused the write: a room rejects, a save is kept and tried again", async () => {
    on("refused");
    const one = games.backendFor("orb-3");
    await one.room.create();
    one.save({ level: 1 }), one.flush();
    const set = localStorage.setItem, full = vi.spyOn(localStorage, "setItem").mockImplementation((k: string, v: string) => { if (k.startsWith("utopia:data:")) throw new Error("quota"); store.set(k, v); });
    try {
      await expect(one.room.set({ x: 1 })).rejects.toThrow("Nothing was saved");
      one.save({ level: 2 }), one.flush();
      expect(one.load()).toEqual({ level: 2 }); // still held
    } finally { full.mockRestore(); localStorage.setItem = set; }
    one.flush();
    expect(library.data("wg-orb-3")).toMatchObject({ slot: { level: 2 } });
  });
  it("a room is a shared space: the host creates it, a friend joins by invite, both read and write its state, and it stays within its game", async () => {
    on("a");
    const A = games.backendFor("orb-1"), invite = await A.room.create();
    expect(invite).toMatch(/^utopia-invite:/);
    const same = (t: string) => { const c = joinShare(t); return `${c.owner}.${c.code}`; };
    expect(same(await A.room.create())).toBe(same(invite)); // one room per game at a time (each invite is freshly signed)
    on("b");
    const B = games.backendFor("orb-1");
    await expect(games.backendFor("orb-2").join("room", invite)).rejects.toThrow(/another game/);
    await expect(B.join("scores", invite)).rejects.toThrow(/another game/);
    await expect(B.join("room", "utopia-share:{}")).rejects.toThrow(/This link has ended/);
    await B.join("room", invite);
    expect(library.get("wg-orb-1-room")!.name).toBe("Game room"); // the app file is ours, whatever came over the relay
    tick();
    expect(await B.room.get()).toMatchObject({ waiting: true, host: false, state: {} });
    await expect(B.room.set({ x: 1 })).rejects.toThrow(/let you in/);
    on("a");
    tick();
    await A.room.set({ board: [1, 2, 3] }); // the host's round lets the friend in
    expect(await A.room.get()).toMatchObject({ host: true, people: 2, state: { board: [1, 2, 3] } });
    on("b");
    tick();
    expect(await B.room.get()).toMatchObject({ waiting: false, people: 2, state: { board: [1, 2, 3] } });
    await B.room.set({ board: [1, 2, 3], theirs: "hi" });
    on("a");
    tick();
    expect((await A.room.get())!.state).toEqual({ board: [1, 2, 3], theirs: "hi" });
    expect(await games.backendFor("orb-2").room.get()).toBeNull(); // another game has no room
    on("b");
    await B.room.leave();
    expect(await B.room.get()).toBeNull();
  });
  it("lets in at most 8 people", async () => {
    on("a");
    const A = games.backendFor("orb-2"), invite = await A.room.create();
    for (let i = 0; i < 9; i++) {
      on(`f${i}`);
      await games.backendFor("orb-2").join("room", invite);
    }
    on("a");
    tick();
    await A.room.set({ go: 1 });
    tick();
    await A.room.set({ go: 2 });
    expect(Object.keys(library.sharedBase("wg-orb-2-room").members!)).toHaveLength(ROOM_PEOPLE);
  });
  it("shares scores with the friends you invite, merged and best first", async () => {
    on("a");
    const A = games.backendFor("orb-1"), invite = await A.link("scores");
    A.score(30);
    on("b");
    const B = games.backendFor("orb-1");
    await B.join("scores", invite);
    B.score(2e6);
    on("a");
    tick();
    await A.scores(); // the host lets the friend in
    on("b");
    tick();
    await B.scores(); // the friend learns they're in
    tick();
    await B.scores(); // and their scores go up
    on("a");
    tick();
    const top = await A.scores();
    expect(top.map((s) => s.value).slice(0, 2)).toEqual([2e6, 1e6]); // best first, across people
    expect(top).toHaveLength(20);
    expect(top[0].me).toBe(false);
    on("b");
    tick();
    expect((await B.scores()).some((s) => s.value === 1e6 && !s.me)).toBe(true);
    on("a");
    expect(library.get("wg-orb-1")).toBeTruthy(); // saves were never shared
    expect(Object.keys(library.shares())).not.toContain("wg-orb-1");
  });
});
