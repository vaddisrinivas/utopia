// A TV remote (docs/decisions/0034-tv.md): which control an arrow reaches, which keys a phone remote sends, and what counts as a TV.
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { Platform } from "react-native";
import { isTV, isTVOS, nearest, type Box } from "../packages/device/tv";
import { asKey, canHost, hostRoom, registerHost, REMOTE_LAYOUT } from "../packages/device/tvRoom";

const box = (x: number, y: number, w = 100, h = 60): Box => ({ x, y, w, h });
// a grid of three by two tiles: ids 0 1 2 / 3 4 5
const grid = [0, 1].flatMap((row) => [0, 1, 2].map((col) => box(col * 120, row * 80)));

describe("nearest", () => {
  it("moves along a row and down a column of a grid", () => {
    const rest = (i: number) => grid.filter((_, j) => j !== i);
    expect(grid.indexOf(rest(1)[nearest(grid[1], rest(1), "right")])).toBe(2);
    expect(grid.indexOf(rest(1)[nearest(grid[1], rest(1), "left")])).toBe(0);
    expect(grid.indexOf(rest(1)[nearest(grid[1], rest(1), "down")])).toBe(4);
    expect(grid.indexOf(rest(4)[nearest(grid[4], rest(4), "up")])).toBe(1);
  });
  it("finds nothing past the edge, and ignores what lies behind or overlaps", () => {
    expect(nearest(grid[0], [grid[1], grid[3]], "left")).toBe(-1);
    expect(nearest(grid[0], [grid[1], grid[3]], "up")).toBe(-1);
    expect(nearest(box(0, 0), [box(50, 10)], "right")).toBe(-1); // overlaps: it isn't "to the right"
  });
  it("keeps a row a row: a near box in another row loses to a farther one in line", () => {
    expect(nearest(box(0, 0), [box(110, 70), box(400, 0)], "right")).toBe(1);
  });
  it("with nothing in line, takes the closest, counting drift double", () => {
    expect(nearest(box(0, 0), [box(110, 300), box(500, 70)], "right")).toBe(1);
    expect(nearest(box(500, 0), [box(0, 120), box(430, 400)], "down")).toBe(1);
  });
});

describe("a phone as the remote", () => {
  it("maps a pressed d-pad or button to a key, and nothing else", () => {
    expect(asKey({ k: "btn", id: "up", down: true })).toBe("up");
    expect(asKey({ k: "btn", id: "r" })).toBe("right");
    expect(asKey({ k: "btn", id: "ok" })).toBe("ok");
    expect(asKey({ k: "btn", id: "menu", down: true })).toBe("menu");
    expect(asKey({ k: "btn", id: "up", down: false })).toBeNull(); // a release
    expect(asKey({ k: "tilt", id: "up" })).toBeNull();
    expect(asKey({ k: "btn", id: "fire" })).toBeNull();
    expect(asKey(null)).toBeNull();
    expect(asKey("up")).toBeNull();
  });
  it("hosts a room only once the live-play host is registered, with remote controllers", async () => {
    expect(canHost()).toBe(false);
    await expect(hostRoom()).rejects.toThrow(/isn't on this build/);
    const host = vi.fn().mockResolvedValue({ code: "ABCDEFGHJKMN", link: "utopia-live:x#ABCDEFGHJKMN" });
    registerHost(host);
    expect(canHost()).toBe(true);
    await hostRoom(4);
    expect(host).toHaveBeenCalledWith({ layout: REMOTE_LAYOUT, max: 4 });
    registerHost(null);
  });
});

describe("isTV", () => {
  const was = Platform.OS;
  afterEach(() => { Object.defineProperty(Platform, "OS", { value: was }); vi.unstubAllGlobals(); });
  it("is false on a phone or desktop, true for a TV user agent, and ?tv=1 or ?tv=0 decide", () => {
    expect(isTV()).toBe(false);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) SmartTV" });
    expect(isTV()).toBe(true);
    Object.defineProperty(Platform, "OS", { value: "web" });
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal("location", { search: "?tv=0" });
    expect(isTV()).toBe(false); // ?tv=0 wins over the user agent, and is kept
    vi.stubGlobal("location", { search: "" });
    expect(isTV()).toBe(false);
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh)" });
    vi.stubGlobal("location", { search: "?tv=1" });
    expect(isTV()).toBe(true);
    vi.stubGlobal("location", { search: "" });
    expect(isTV()).toBe(true); // kept
  });
});

describe("the TV build (ADR 0055)", () => {
  it("tells Apple TV from Android TV by the iOS build of react-native-tvos", () => {
    const os = Platform.OS, tvFlag = Platform.isTV;
    Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
    Object.defineProperty(Platform, "isTV", { value: true, configurable: true });
    expect(isTVOS()).toBe(true);
    Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
    expect(isTVOS()).toBe(false);
    Object.defineProperty(Platform, "OS", { value: os, configurable: true });
    Object.defineProperty(Platform, "isTV", { value: tvFlag, configurable: true });
  });
  it("leaves out only libraries and plugins that exist, and keeps phone builds on stock react-native", async () => {
    // @ts-expect-error tsx-only script path
    const { DROP, TVOS, UNLINK, env } = await import("../scripts/tv.mts");
    const app = JSON.parse(readFileSync("app.json", "utf8")).expo.plugins.map((p: string | string[]) => (Array.isArray(p) ? p[0] : p)) as string[];
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    const off = JSON.parse(readFileSync("scripts/tvos-off.json", "utf8")) as string[];
    for (const d of DROP) expect(app).toContain(d);
    for (const o of off) expect(pkg.dependencies[o], o).toBeDefined();
    expect(app).toContain("@react-native-tvos/config-tv");
    expect(pkg.devDependencies["@react-native-tvos/config-tv"]).toBeDefined();
    expect(pkg.dependencies["react-native"]).toMatch(/^\d/); // the tvos fork is swapped in a copy (scripts/tv.mts), never here
    expect(TVOS.split("@")[1].startsWith(pkg.dependencies["react-native"].replace(/\.\d+$/, ""))).toBe(true); // same react-native minor
    expect(UNLINK.every((u) => DROP.includes(u) && off.includes(u))).toBe(true); // a module left unlinked is also unconfigured and stubbed
    expect(env("ios").EXPO_TV).toBe("1");
    expect(JSON.parse(env("ios").UTOPIA_DROP)).toEqual(DROP);
    expect(env("android").UTOPIA_DROP).toBeUndefined();
  });
});
