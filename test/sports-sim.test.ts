// @no-shell
// SC4: the three sports as games (real planck): a flick that aims right scores, a weak or wild one does not, and a game is the same every run.
import { describe, expect, it } from "vitest";
import { Game } from "@utopia/blocks/game";
import { readFileSync } from "node:fs";
import "@utopia/runtime/functions"; // registers the functions the game engine reads through its port (ADR 0097)

type Surf = { createSurface: { surfaceId: string; components: { component: string; game?: object }[] } };
const def = (id: string) => () => (JSON.parse(readFileSync("apps/ar-sports.utopia.json", "utf8")).messages as Surf[]).find((m) => m.createSurface.surfaceId === id)!.createSurface.components.find((c) => c.component === "Game")!.game!;
const [hoop, putt, darts] = ["hoop", "putt", "darts"].map(def);

const run = (def: object, at: [number, number][], ticks = 240) => {
  const g = new Game(def as never); g.start();
  for (const p of at) { g.pulse("swipe:up", p); for (let i = 0; i < ticks; i++) g.step(); }
  return g;
};
describe("hoop", () => {
  it("some flick scores a clean 3 or a rim 2, a tiny one nothing", () => {
    const best = [150, 170, 190, 200, 210, 230, 250].map((y) => run(hoop(), [[160, y]]).score);
    expect(Math.max(...best)).toBeGreaterThanOrEqual(2);
    expect(run(hoop(), [[160, 400]]).score).toBe(0);
  });
  it("five balls end the round", () => { const g = run(hoop(), Array(5).fill([160, 400]) as [number, number][], 200); expect(g.status).toBe("won"); });
});
describe("putt", () => {
  it("a straight flick sinks the first hole", () => {
    const r = [200, 215, 230, 240, 250, 260, 270, 280].map((y) => { const g = run(putt(), [[160, y]], 400); return [y, g.score, g.level]; });
    expect(r.some(([, s]) => s > 0)).toBe(true);
  });
});
describe("darts", () => {
  it("a flick at the bull is worth most, a wild one nothing; six darts end it", () => {
    const g = run(darts(), [[160, 160]], 60);
    expect(g.score).toBeGreaterThanOrEqual(10);
    expect(run(darts(), [[20, 460]], 60).score).toBe(0);
    expect(run(darts(), Array(6).fill([160, 160]) as [number, number][], 60).status).toBe("won");
  });
  it("is the same every run", () => expect(run(darts(), [[150, 170], [170, 150]], 60).score).toBe(run(darts(), [[150, 170], [170, 150]], 60).score));
});
