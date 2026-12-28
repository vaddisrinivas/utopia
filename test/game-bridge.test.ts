// The bridge Build, Move and Stack share (games/shared/bridge.js) against a frame that answers late or not at all.
import { afterEach, describe, expect, it, vi } from "vitest";

/** A fresh copy of the module, inside a frame whose `window.utopia` is this one. */
async function sealed(utopia: object) {
  vi.resetModules();
  vi.stubGlobal("window", { utopia, parent: {} });
  vi.stubGlobal("location", { search: "" });
  const { bridge, me } = await import("../games/shared/bridge.js");
  return { b: bridge("x"), me: me.id as string };
}
afterEach(() => vi.unstubAllGlobals());

it("of two parts written close together the newer one stays, in whatever order they reach the room", async () => {
  let state: Record<string, unknown> = {};
  const waits = [40, 1], room = { get: async () => (await new Promise((r) => setTimeout(r, waits.shift())), { state }), set: async (s: typeof state) => void (state = s) };
  const { b, me } = await sealed({ room });
  await Promise.all([b.put({ bricks: 1 }), b.put({ bricks: 2, over: true })]);
  expect(state[me]).toEqual({ bricks: 2, over: true });
});

const load = (...answers: unknown[]) => vi.fn(async () => { const a = answers.length > 1 ? answers.shift() : answers[0]; if (a instanceof Error) throw a; return a; });
const no = new Error("Too many messages");

it("a load that failed once is tried again", async () => {
  const { b } = await sealed({ load: load(no, { best: { a: 9 } }), save: vi.fn() });
  expect(await b.load()).toEqual({ best: { a: 9 } });
});
it("nothing is written over a slot that could not be read", async () => {
  const save = vi.fn(async () => {}), { b } = await sealed({ load: load(no), save });
  expect(await b.load()).toBeNull();
  await b.save({ best: { a: 1 } });
  expect(save).not.toHaveBeenCalled();
});
it("what a sync brought while the game was open stays, next to what the player did", async () => {
  let slot: any = { builds: { yard: ["one"], keep: ["old"] }, best: { a: 5, b: 1 } };
  const { b } = await sealed({ load: async () => structuredClone(slot), save: async (d: unknown) => void (slot = d) });
  const mine = (await b.load()) as any;
  slot = { builds: { yard: ["one"], keep: ["synced"], span: ["new"] }, best: { a: 50, b: 1 } };
  mine.builds.yard = ["one", "two"];
  mine.best.a = 6;
  await b.save(mine);
  const after = { builds: { yard: ["one", "two"], keep: ["synced"], span: ["new"] }, best: { a: 50, b: 1 } };
  expect(slot).toEqual(after);
  mine.best.b = 2;
  void b.save(mine);
  mine.builds.yard = ["three"];
  await b.save(mine); // two saves at once: neither undoes the other
  expect(slot).toEqual({ builds: { ...after.builds, yard: ["three"] }, best: { a: 50, b: 2 } });
});

describe("Tap's bests", () => {
  async function tap(utopia: object) {
    vi.resetModules();
    vi.stubGlobal("window", { utopia: { score: async () => {}, ...utopia } });
    return import("../games/tap/src/bridge.js");
  }
  it("are not replaced by one score when they could not be read, and that score is kept for later", async () => {
    const save = vi.fn(async () => {}), t = await tap({ load: load(no, no, { bests: { gust: 90, spire: 4 } }), save });
    await t.loadBests();
    await t.finish("moonvine", 7);
    expect(save).not.toHaveBeenCalled();
    expect(await t.finish("gust", 10)).toBe(false);
    expect(save).toHaveBeenCalledWith({ bests: { gust: 90, spire: 4, moonvine: 7 } });
  });
  it("keep a higher best that a sync brought while playing", async () => {
    const save = vi.fn(async () => {}), t = await tap({ load: load({ bests: { gust: 1 } }, { bests: { gust: 1, spire: 40 } }), save });
    await t.loadBests();
    await t.finish("gust", 10);
    expect(save).toHaveBeenCalledWith({ bests: { gust: 10, spire: 40 } });
  });
});
