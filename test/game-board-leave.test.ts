// Board's room adapter (games/board/src/bridge.js) inside Utopia: its save slot, and a room that was left stops listening and writing, so it cannot write over the next one.
import { expect, it, vi } from "vitest";

it("a left room neither listens nor writes any more", async () => {
  let state: unknown = null, stopped = 0;
  const set = vi.fn(async (s: unknown) => void (state = s));
  const room = { create: async () => "invite", join: async () => {}, get: async () => ({ state }), set, leave: async () => {}, subscribe: () => () => void stopped++ };
  vi.stubGlobal("window", { utopia: { room }, parent: {} });
  const { openRoom } = await import("../games/board/src/bridge.js");
  const one = await openRoom("A", { id: "A", status: "lobby", max: 2, players: [] }, { id: "me", name: "Me" });
  await one.leave();
  expect(stopped).toBe(1);
  vi.unstubAllGlobals();
});

it("a save keeps what a sync brought meanwhile, and never mixes two unfinished games", async () => {
  vi.resetModules();
  let slot: any = { v: 1, profile: { rating: 1000, per: { chess: { best: 1 } } }, solo: { seed: 1, moves: [] } };
  vi.stubGlobal("window", { utopia: { load: async () => structuredClone(slot), save: async (d: unknown) => void (slot = d) }, parent: {} });
  const { load, save } = await import("../games/board/src/bridge.js");
  const mine = await load();
  slot = { v: 1, profile: { rating: 1000, per: { chess: { best: 1 }, go: { best: 7 } } }, solo: { seed: 2, moves: [] } };
  mine.profile.rating = 990;
  mine.profile.per.chess.best = 2;
  mine.solo.moves = [[4]];
  await save(mine);
  expect(slot).toEqual({ v: 1, profile: { rating: 990, per: { chess: { best: 2 }, go: { best: 7 } } }, solo: { seed: 1, moves: [[4]] } });
  vi.unstubAllGlobals();
});
it("nothing is saved over a slot that could not be read", async () => {
  vi.resetModules();
  const written = vi.fn(async () => {});
  vi.stubGlobal("window", { utopia: { load: async () => { throw new Error("no"); }, save: written }, parent: {} });
  const { load, save } = await import("../games/board/src/bridge.js");
  expect(await load()).toBeNull();
  await save({ v: 1 });
  expect(written).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
