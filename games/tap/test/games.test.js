import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTapGame } from "../schema.ts";
import { BOTS, idle, play, WRECKERS } from "./bots.js";

const dir = new URL("../games/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".tap.json"));
const read = (f) => JSON.parse(readFileSync(dir + f, "utf8"));

describe("game files", () => {
  it("ships at least eight games on eight different mechanics", () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
    expect(new Set(files.map((f) => read(f).mode)).size).toBeGreaterThanOrEqual(8);
  });
  it("has original names (none borrowed from a known game)", () => {
    const known = /flappy|piano ?tiles|stack ball|helix jump|color ?switch|crossy|ballz|tower ?blocks?|temple|subway|cut the rope|doodle|magic tiles|geometry dash/i;
    for (const f of files) {
      const g = read(f);
      expect(g.name + g.tagline + g.id).not.toMatch(known);
      expect(g.id + ".tap.json").toBe(f);
    }
    expect(new Set(files.map((f) => read(f).name)).size).toBe(files.length);
  });
  it.each(files)("%s passes the schema and every check", (f) => expect(parseTapGame(read(f))).toMatchObject({ ok: true }));
  it.each(files)("%s can be won: a good player scores, and a lazy one loses", (f) => {
    const g = read(f);
    const good = play(g, 11, BOTS[g.mode], 25);
    expect(good.score, "a good player's score").toBeGreaterThanOrEqual(8);
    const lazy = play(g, 11, WRECKERS[g.mode] ? (S) => (S.t > 2 ? WRECKERS[g.mode](S) : idle(S)) : idle, 120);
    expect(lazy.over, "the game ends when nobody plays it").toBe(true);
    expect(lazy.score).toBeLessThan(good.score);
  });
  it("the goldens are the shipped files", () => {
    for (const f of files) expect(JSON.parse(readFileSync(new URL(`../../../contracts/goldens/game.tap/1.0.0/${f.replace(".tap", "")}`, import.meta.url), "utf8"))).toEqual(read(f));
  });
});

describe("the schema tells an author what is wrong", () => {
  const base = () => read("kite-gust.tap.json");
  const bad = (edit, file) => {
    const g = file ? read(file) : base();
    edit(g);
    const r = parseTapGame(g);
    return r.ok ? "" : r.problems.join(" | ");
  };
  it("rejects code and unknown keys", () => {
    expect(bad((g) => (g.script = "alert(1)"))).toMatch(/script|Unrecognized/i);
    expect(bad((g) => (g.play.onTap = "jump()"))).toMatch(/onTap|Unrecognized/i);
  });
  it("an input that does not fit the mode", () => expect(bad((g) => (g.input.kind = "hold"))).toMatch(/input/));
  it("an unknown mode", () => expect(bad((g) => (g.mode = "pong"))).toMatch(/mode/));
  it("speed that slows down", () => expect(bad((g) => (g.speed = { start: 1.5, max: 1, ramp: 30 }))).toMatch(/slow down/));
  it("a perfect worth less than a hit", () => expect(bad((g) => (g.scoring = { hit: 5, perfect: 2 }))).toMatch(/below scoring.hit/));
  it("a colour that is not #rrggbb", () => expect(bad((g) => (g.theme.dark.accent = "red"))).toMatch(/accent|rrggbb/));
  it("light and dark palettes of different sizes", () => expect(bad((g) => g.theme.light.colors.push("#112233"))).toMatch(/same number/));
  it("more gate colours than the theme has", () => expect(bad((g) => (g.play.colors = 5), "prism-gates.tap.json")).toMatch(/fewer colours/));
  it("a helix with no solid ground", () => expect(bad((g) => ((g.play.gap = 6), (g.play.haz = 6)), "whirlspire.tap.json")).toMatch(/solid segments/));
  it("a swing whose hook distances are backwards", () => expect(bad((g) => (g.play.dx = [8, 5]), "moonvine.tap.json")).toMatch(/dx/));
  it("hoops whose heights are backwards", () => expect(bad((g) => ((g.play.hmin = 3), (g.play.hmax = 2)), "plink-hoops.tap.json")).toMatch(/hmin/));
  it("a perfect window wider than the good one", () => expect(bad((g) => ((g.play.good = 0.2), (g.play.perfect = 0.25)), "lumen-keys.tap.json")).toMatch(/tighter/));
  it("a block so forgiving every drop is perfect", () => expect(bad((g) => (g.play.tol = 1.6), "slab-spire.tap.json")).toMatch(/tol|number/));
});
