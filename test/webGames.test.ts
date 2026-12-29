// Sealed web games (docs/decisions/0026-sealed-web-games.md): the entry contract, the sandbox strings, hash checks, the bridge's validation and limits.
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bridge, fromFrame, ROOM_MAX, SAVE_MAX, type Backend } from "../src/games/bridge";
import { asks, gameId, hex, isGameApp, LICENCES, MAX_BYTES, parseEntry } from "@utopia/spec/gameEntry";
import { allowOf, csp, frameDoc, SANDBOX, verifyFiles } from "../src/games/sandbox";
import { readGames } from "../scripts/lib/games";

const demo = JSON.parse(readFileSync("games/demo/entry.json", "utf8"));
const bad = (patch: object) => () => parseEntry({ ...demo, ...patch });

describe("the entry contract", () => {
  it("reads the demo and gives it defaults, an id and its permission lines", () => {
    const e = parseEntry(JSON.stringify(demo));
    expect(e.hosts).toEqual([]);
    expect(gameId(e)).toMatch(/^orb-dash-[0-9a-f]{6}$/);
    expect(asks(e)[0]).toBe("Stay offline: no network at all");
    expect(isGameApp(`wg-${gameId(e)}`)).toBe(true);
  });
  it("mirrors the demo exactly (a changed file fails the publish)", () => {
    expect(readGames().map((g) => g.id)).toEqual(["board", "build", "demo", "move", "party", "stack", "tap"]);
    for (const g of ["demo", "board"]) expect(readFileSync(`games/${g}/files/utopia-game.js`, "utf8")).toBe(readFileSync("src/games/utopia-game.js", "utf8")); // the shim a game includes is the shim documented
  });
  it("the demo draws with plain WebGL: a frame puts 14 squares and the orb on the screen", () => {
    const drawn: number[][] = [], frames: ((t: number) => void)[] = [], el = () => ({ getContext: () => gl, width: 0, height: 0 });
    let at: number[] = [];
    const gl = new Proxy({ bufferData: (_: unknown, p: Float32Array) => (at = [...p]), drawArrays: () => drawn.push(at) } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({})) });
    const els: Record<string, object> = {};
    runInNewContext(readFileSync("games/demo/files/game.js", "utf8"), { document: { getElementById: (id: string) => (els[id] ??= el()) }, innerWidth: 800, innerHeight: 600, addEventListener: () => undefined, performance: { now: () => 0 }, requestAnimationFrame: (f: (t: number) => void) => frames.push(f), window: { utopia: { load: async () => null, room: { subscribe: () => undefined } } } });
    frames.shift()!(16);
    expect(drawn).toHaveLength(15);
    expect(drawn[14]).toEqual([0, -0]); // the orb, in the middle
    expect(drawn.flat().every((v) => Math.abs(v) <= 1)).toBe(true); // all of it on the screen
  });
  it("refuses a licence off the permissive list, and takes every one on it", () => {
    for (const l of ["GPL-3.0", "AGPL-3.0", "CC-BY-NC-4.0", "proprietary", "MIT OR GPL-2.0", ""]) expect(bad({ licence: l }), l).toThrow(/permissive list/);
    for (const l of LICENCES) expect(bad({ licence: l }), l).not.toThrow();
  });
  it("refuses more than 64 MB in all, a short commit, a path out of the folder, a wildcard host and a missing entry", () => {
    const f = (bytes: number, path = "a.js") => ({ path, sha256: "0".repeat(64), bytes });
    expect(bad({ files: [{ ...demo.files[0], path: "index.html", bytes: MAX_BYTES }, f(1, "thumb.svg")] })).toThrow(/64 MB/);
    expect(bad({ commit: "main" })).toThrow(/commit/);
    for (const p of ["../x.js", "/etc/passwd", "a/../../b", "a\\b", "https://x/y.js"]) expect(bad({ files: [...demo.files, f(1, p)] }), p).toThrow();
    for (const h of ["*.example.com", "https://cdn.example.com", "cdn.example.com:8080", "localhost"]) expect(bad({ hosts: [h] }), h).toThrow();
    expect(bad({ entry: "nope.html" })).toThrow(/entry isn't one of the files/);
    expect(bad({ repo: "http://evil.example/x/y" })).toThrow(/repo/);
    expect(() => parseEntry("{nope")).toThrow(/isn't JSON/);
  });
});

describe("the sealed frame", () => {
  it("sandboxes with allow-scripts and nothing else, never allow-same-origin", () => {
    expect(SANDBOX).toBe("allow-scripts");
    for (const f of ["src/games/Frame.dom.tsx", "src/games/sandbox.ts", "src/app/game/[id].tsx"]) expect(readFileSync(f, "utf8"), f).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups|allow-forms|allow-modals/);
    expect(readFileSync("src/games/Frame.dom.tsx", "utf8")).toContain("sandbox={SANDBOX}");
  });
  it("gives the page no network without declared hosts, and only those with them", () => {
    expect(csp([])).toBe("default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline' blob:; img-src blob: data:; media-src blob: data:; font-src blob: data:; connect-src 'none'; worker-src blob:; frame-src 'none'; form-action 'none'; base-uri 'none'");
    const c = csp(["cdn.example.com", "api.example.org"]);
    expect(c).toContain("connect-src https://cdn.example.com https://api.example.org;");
    expect(c.match(/https:\/\/[a-z.]+/g)!.every((u) => ["https://cdn.example.com", "https://api.example.org"].includes(u))).toBe(true);
    expect(c).not.toMatch(/\*|http:|ws:|frame-src [^']|default-src [^']/);
  });
  it("turns on xr, motion and fullscreen only when declared and agreed", () => {
    expect(allowOf({}, { xr: true, motion: true, fullscreen: true })).toBe("");
    expect(allowOf({ xr: true, motion: true, fullscreen: true }, {})).toBe("");
    expect(allowOf({ xr: true, motion: true, fullscreen: true }, { xr: true })).toBe("xr-spatial-tracking");
    expect(allowOf({ motion: true, fullscreen: true }, { motion: true, fullscreen: true })).toBe("gyroscope; accelerometer; fullscreen");
    expect(allowOf({ xr: true }, { xr: true, motion: true })).not.toMatch(/camera|microphone|geolocation/);
  });
  it("puts the policy first in the page, and the files in it", () => {
    const e = parseEntry(demo), files = new Map(e.files.map((f) => [f.path, new TextEncoder().encode(`// ${f.path}`)]));
    const doc = frameDoc(e, files);
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<script"));
    expect(doc).toContain("connect-src 'none'");
    expect(doc).toContain('id="utopia-files"');
  });
  it("refuses to run a file that doesn't match its hash, or a missing or extra one", () => {
    const e = parseEntry(demo), files = new Map(e.files.map((f) => [f.path, readFileSync(f.path === "utopia-game.js" ? "src/games/utopia-game.js" : `games/demo/files/${f.path}`)]));
    expect(() => verifyFiles(e, files)).not.toThrow();
    const bytes = new Uint8Array(files.get("game.js")!);
    bytes[0] ^= 1;
    expect(() => verifyFiles(e, new Map([...files, ["game.js", bytes]]))).toThrow(/game\.js isn't what this game was pinned to/);
    const without = new Map(files);
    without.delete("thumb.svg");
    expect(() => verifyFiles(e, without)).toThrow(/thumb\.svg is missing/);
    expect(() => verifyFiles(e, new Map([...files, ["evil.js", new Uint8Array(1)]]))).toThrow(/wasn't pinned with/);
    expect(hex(files.get("game.js")!)).toBe(e.files.find((f) => f.path === "game.js")!.sha256);
  });
});

/** A backend that only records what reaches it. */
const spy = () => {
  const calls: string[] = [];
  const b: Backend = {
    save: (d) => void calls.push(`save ${JSON.stringify(d)?.length}`), load: () => null, score: (v) => void calls.push(`score ${v}`), scores: () => [], link: async () => "",
    join: async (k, i) => void calls.push(`join ${k} ${i}`),
    room: { create: async () => "invite", get: async () => null, set: async (s) => void calls.push(`room.set ${JSON.stringify(s).length}`), leave: async () => undefined },
  };
  return { calls, b };
};
const msg = (op: string, rest: object = {}, id = 1) => ({ utopia: 1, id, op, ...rest });

describe("the bridge", () => {
  it("answers a good message and echoes its id", async () => {
    const { b, calls } = spy(), h = bridge(b);
    expect(await h(msg("save", { data: { level: 3 } }, 7))).toEqual({ utopia: 1, id: 7, value: null });
    expect(await h(msg("score", { value: 42 }, 8))).toEqual({ utopia: 1, id: 8, value: null });
    expect(await h(msg("room.create", {}, 9))).toEqual({ utopia: 1, id: 9, value: "invite" });
    expect(calls).toEqual(["save 11", "score 42"]);
  });
  it("ignores what isn't a Utopia message and refuses what is malformed, without reaching the backend", async () => {
    const { b, calls } = spy(), h = bridge(b);
    for (const m of [null, "hi", 5, {}, { utopia: 2, id: 1, op: "save" }, { utopia: 1, op: "save" }, { utopia: 1, id: "1", op: "save" }]) expect(await h(m), JSON.stringify(m)).toBeNull();
    for (const m of [msg("nope"), msg("save"), msg("score", { value: "9" }), msg("score", { value: NaN }), msg("score", { value: Infinity }), msg("score", { value: 1, extra: 1 }), msg("join", { kind: "other", invite: "x" }), msg("join", { kind: "room", invite: "" }), msg("room.set", { state: [1] }), msg("room.set", { state: "x" }), msg("save", { data: () => 1 })]) {
      const r = await h(m);
      expect(r?.error, JSON.stringify(m)).toBeTruthy();
    }
    expect(calls).toEqual([]);
  });
  it("refuses a save over 1 MB and room state over 64 KB", async () => {
    const { b, calls } = spy(), h = bridge(b, 1000);
    expect((await h(msg("save", { data: "x".repeat(SAVE_MAX + 1) })))?.error).toMatch(/too big|over 1 MB/);
    expect((await h(msg("save", { data: "x".repeat(SAVE_MAX - 100) })))?.error).toBeUndefined();
    expect((await h(msg("room.set", { state: { a: "x".repeat(ROOM_MAX) } })))?.error).toMatch(/64 KB/);
    expect((await h(msg("room.set", { state: { a: "x".repeat(ROOM_MAX - 100) } })))?.error).toBeUndefined();
    expect(calls).toHaveLength(2);
  });
  it("rate-limits: a burst passes, a flood is refused, and it recovers", async () => {
    let t = 0;
    const { b, calls } = spy(), h = bridge(b, 10, () => t);
    const results = await Promise.all(Array.from({ length: 50 }, (_, i) => h(msg("score", { value: i }, i))));
    expect(results.filter((r) => !r?.error)).toHaveLength(20); // twice the per-second limit
    expect(results.find((r) => r?.error)?.error).toMatch(/Too many/);
    expect(calls).toHaveLength(20);
    t += 1000;
    expect((await h(msg("score", { value: 1 })))?.error).toBeUndefined(); // ten a second come back
  });
  it("turns a backend failure into a one-line error, never a throw", async () => {
    const { b } = spy();
    b.room.get = async () => { throw new Error("Relay down\nstack…"); };
    expect(await bridge(b)(msg("room.get"))).toEqual({ utopia: 1, id: 1, error: "Relay down" });
  });
  it("counts a message only from its own frame with the opaque origin", () => {
    const frame = {}, other = {};
    expect(fromFrame({ source: frame, origin: "null" }, frame)).toBe(true);
    expect(fromFrame({ source: other, origin: "null" }, frame)).toBe(false);
    expect(fromFrame({ source: frame, origin: "https://evil.example" }, frame)).toBe(false);
    expect(fromFrame({ source: frame, origin: "null" }, undefined)).toBe(false);
  });
});
