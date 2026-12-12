import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encode, materialize, newModel, snap } from "../src/rules.js";
import { parseBuildKit } from "../schema.ts";

const dir = new URL("../games/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".build.json"));
const read = (f) => JSON.parse(readFileSync(dir + f, "utf8"));
const kit = (id) => read(`${id}.build.json`);
const fresh = (id) => { const m = newModel(kit(id)); m.load(kit(id).build || []); return m; };

describe("kit files", () => {
  it("ships at least five kits", () => expect(files.length).toBeGreaterThanOrEqual(5));
  it.each(files)("%s passes the schema and every check", (f) => expect(parseBuildKit(read(f))).toMatchObject({ ok: true }));
  it("the goldens are the shipped files", () => {
    for (const f of files) expect(JSON.parse(readFileSync(new URL(`../../../contracts/goldens/game.build/1.0.0/${f.replace(".build", "")}`, import.meta.url), "utf8"))).toEqual(read(f));
  });
  it.each(files)("%s starts with a valid build: nothing overlaps, everything is on the plate", (f) => {
    const k = read(f), m = newModel(k), seen = new Set();
    for (const b of k.build || []) {
      expect(m.inPlate(b.brick, b.x, b.z, b.rot || 0)).toBe(true);
      for (const [x, z] of m.cellsOf({ ...b })) for (let l = b.level; l < b.level + k.bricks[b.brick].height; l++) { expect(seen.has(`${x},${z},${l}`)).toBe(false); seen.add(`${x},${z},${l}`); }
    }
  });
});

describe("placing", () => {
  it("bricks land on what is under them, and undo takes them back", () => {
    const m = newModel(kit("open-yard")), a = m.place("2x4", 0, 0, 0, "red");
    expect(m.bricks.get(a).level).toBe(0);
    const b = m.place("2x2", 1, 0, 0, "blue");
    expect(m.bricks.get(b).level).toBe(3); // on top of the first
    expect(m.place("2x4", 100, 0, 0, "red")).toBeNull(); // off the plate
    expect(m.undo()).toEqual({ removed: b });
    expect(m.bricks.size).toBe(1);
    expect(m.height()).toBe(3);
  });
  it("turning swaps the footprint", () => {
    const m = newModel(kit("open-yard"));
    const id = m.place("2x4", 0, 0, 90, "red");
    expect(m.cellsOf(m.bricks.get(id)).map(([x, z]) => `${x},${z}`).sort()).toEqual(["0,0", "0,1", "0,2", "0,3", "1,0", "1,1", "1,2", "1,3"]);
  });
  it("a removed brick can be put back by undo", () => {
    const m = newModel(kit("open-yard")), id = m.place("1x1", 0, 0, 0, "red");
    m.take(id);
    expect(m.bricks.size).toBe(0);
    m.undo();
    expect(m.bricks.size).toBe(1);
  });
  it("snap puts a brick's middle at the pointer and keeps it on the plate", () => {
    const m = newModel(kit("open-yard")), t = { kind: "2x4", color: "red", rot: 0 };
    expect(snap(m, t, 0, 0)).toEqual({ x: -2, z: -1, level: 0 });
    expect(snap(m, t, 99, 99)).toMatchObject({ x: 12, z: 14 });
  });
  it("nothing rests on a hole in the plate", () => {
    const m = newModel(kit("spanwright"));
    expect(m.place("2x2", 0, 0, 0, "stone")).toBeNull(); // in the river
    expect(m.place("2x2", 0, -6, 0, "stone")).not.toBeNull(); // on the bank
  });
});

describe("challenges", () => {
  it("count and height checks follow the build", () => {
    const m = fresh("starhopper"), before = m.checks();
    expect(before.every((c) => !c.done) || before.some((c) => !c.done)).toBe(true);
    m.place("1x1", -2, 6, 0, "thruster");
    m.place("1x1", 1, 6, 0, "thruster");
    m.place("1x1", -7, 2, 0, "nav");
    m.place("1x1", 6, 2, 0, "nav");
    for (let i = 0; i < 4; i++) m.place("1x1", -1, 6, 0, "hull"), m.place("1x1", 3, 8, 0, "hull");
    expect(m.checks().slice(0, 2).every((c) => c.done)).toBe(true);
    const tall = fresh("starhopper");
    for (let i = 0; i < 5; i++) tall.place("2x2", -1, 8, 0, "hull");
    expect(tall.height()).toBeGreaterThanOrEqual(15);
  });
  const bridge = () => fresh("spanwright");
  it("a plank from pier to pier joins the banks but fails the load test", () => {
    const m = bridge();
    expect(m.checks()[0].done).toBe(false);
    expect(m.testLoad().ok).toBe(true); // the starting piers stand on the banks
    const id = m.place("plank", -1, -4, 90, "plank");
    expect(m.bricks.get(id).level).toBe(6); // on top of the piers
    expect(m.checks()[0].done).toBe(true); // it does join the banks
    const test = m.testLoad();
    expect(test.ok).toBe(false); // four studs of river under it; it may hang two
    expect(test.failed).toContain(id);
  });
  it("corbelling out from both sides holds: each course reaches two studs further", () => {
    const m = bridge();
    expect(m.place("2x4", -1, -3, 90, "timber")).not.toBeNull();
    expect(m.place("2x4", -1, -1, 90, "timber")).not.toBeNull();
    expect(m.place("2x4", -1, 1, 90, "timber")).not.toBeNull();
    expect(m.checks()[0].done).toBe(true);
    const r = m.testLoad();
    expect(r.allowed).toBe(2); // reach 4, 4 weights
    expect(r).toMatchObject({ ok: true, failed: [] });
  });
  it("score: a hundred a check, and a bonus for a lean finish", () => {
    const m = fresh("brickyard");
    expect(m.score()).toBe(0);
    for (let i = 0; i < 8; i++) m.place("1x1", -11 + i, 9, 0, "bark");
    for (let i = 0; i < 12; i++) m.place("1x1", -11 + i, 10, 0, "leaf");
    expect(m.checks().every((c) => c.done)).toBe(true);
    expect(m.score()).toBeGreaterThan(200);
  });
});

describe("a shared room never loses a brick", () => {
  const k = kit("open-yard"), part = (id, adds, dels = []) => ({ adds: Object.fromEntries(adds.map(([n, b]) => [n, encode(k, b, b.t)])), dels });
  const b = (brick, x, z, level, color, t) => ({ brick, x, z, level, color, t });
  it("everyone's bricks are in the merge, in any order", () => {
    const a = part("a", [[1, b("2x4", 0, 0, 0, "red", 1)]]), c = part("c", [[1, b("2x2", 6, 6, 0, "blue", 2)]]);
    const one = materialize(k, { a, c }).model.list(), two = materialize(k, { c, a }).model.list();
    expect(one).toHaveLength(2);
    expect(JSON.stringify(one)).toBe(JSON.stringify(two));
  });
  it("two bricks on one spot are stacked, not dropped", () => {
    const a = part("a", [[1, b("2x2", 0, 0, 0, "red", 1)]]), c = part("c", [[1, b("2x2", 0, 0, 0, "blue", 2)]]);
    const r = materialize(k, { a, c });
    expect(r.model.bricks.size).toBe(2);
    expect(r.bumped).toBe(1);
    expect(r.model.list().map((x) => x.level).sort()).toEqual([0, 3]);
  });
  it("a delete by one player removes another's brick (and a kit's own)", () => {
    const a = part("a", [[1, b("2x2", 0, 0, 0, "red", 1)]]), c = { adds: {}, dels: ["a:1"] };
    expect(materialize(k, { a, c }).model.bricks.size).toBe(0);
    const s = kit("brickyard"), first = s.build.length;
    expect(materialize(s, { c: { adds: {}, dels: ["s0"] } }).model.bricks.size).toBe(first - 1);
  });
  it("a room's state stays small", () => expect(JSON.stringify(part("a", Array.from({ length: 500 }, (_, i) => [i, b("2x4", i % 20, 0, 0, "red", i)]))).length).toBeLessThan(32 * 1024));
});

describe("the schema tells an author what is wrong", () => {
  const bad = (edit, id = "brickyard") => { const g = kit(id); edit(g); const r = parseBuildKit(g); return r.ok ? "" : r.problems.join(" | "); };
  it("rejects code and unknown keys", () => expect(bad((g) => (g.script = "alert(1)"))).toMatch(/script|Unrecognized/i));
  it("a build brick that is not in the tray", () => expect(bad((g) => (g.build[0].brick = "9x9"))).toMatch(/not in the bricks/));
  it("a brick off the plate", () => expect(bad((g) => (g.build[0].x = 30))).toMatch(/off the baseplate/));
  it("a link to a zone that does not exist", () => expect(bad((g) => (g.challenge.checks = [{ kind: "link", from: "a", to: "b" }]))).toMatch(/zone/));
  it("a load test with nothing to carry", () => expect(bad((g) => (g.challenge.checks = []), "spanwright")).toMatch(/link check/));
  it("a colour that is not #rrggbb", () => expect(bad((g) => (g.palette.cream = "cream"))).toMatch(/rrggbb|match/i));
});
