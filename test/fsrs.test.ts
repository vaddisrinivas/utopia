// @no-shell
import { describe, expect, it } from "vitest";
import { fsrs, fsrsNext } from "@utopia/blocks/fsrs";
import { utopiaFunctions as U } from "@utopia/runtime/functions";

const t0 = new Date("2026-12-14T09:00:00Z");

describe("spaced repetition (FSRS)", () => {
  it("schedules a new card by the rating and keeps the fields plain", () => {
    const good = fsrs({ front: "x" }, "good", t0);
    expect(good).toMatchObject({ reps: 1, lapses: 0, state: 1, last_review: "2026-12-14T09:00:00.000Z" });
    expect(typeof good.due).toBe("string");
    expect(new Date(good.due as string).getTime()).toBeGreaterThan(t0.getTime());
    expect(fsrs({}, 3, t0)).toEqual(good);
    expect(fsrs({}, "nonsense", t0)).toEqual({});
  });
  it("grows the interval with each good review and a lapse resets it", () => {
    let c = fsrs({}, "good", t0), now = t0;
    const gaps: number[] = [];
    for (let i = 0; i < 4; i++) { now = new Date(c.due as string); c = fsrs(c, "good", now); gaps.push(Number(c.scheduled_days)); }
    expect(gaps.at(-1)).toBeGreaterThan(gaps[0]);
    expect(gaps.at(-1)).toBeGreaterThan(1);
    const lapsed = fsrs(c, "again", new Date(c.due as string));
    expect(lapsed.lapses).toBe(1);
    expect(Number(lapsed.stability)).toBeLessThan(Number(c.stability));
  });
  it("previews every answer for the buttons, easy after good after hard after again", () => {
    const n = fsrsNext({}, t0) as Record<string, { due: string }>;
    const at = (k: string) => new Date(n[k].due).getTime();
    expect(at("again")).toBeLessThan(at("good"));
    expect(at("good")).toBeLessThanOrEqual(at("easy"));
    expect(Object.keys(n)).toEqual(["again", "hard", "good", "easy"]);
  });
  it("takes a higher wanted retention to review sooner, and runs as a formula", () => {
    const base = { ...fsrs({}, "good", t0), reps: 3 };
    const a = fsrs(base, "good", new Date("2026-12-20T09:00:00Z"), 0.97), b = fsrs(base, "good", new Date("2026-12-20T09:00:00Z"), 0.8);
    expect(Number(a.scheduled_days)).toBeLessThan(Number(b.scheduled_days));
    expect(U.fsrs.run({ card: {}, rating: "easy" }, {} as never)).toMatchObject({ reps: 1 });
    expect(Object.keys(U.fsrsNext.run({ card: {} }, {} as never) as object)).toHaveLength(4);
  });

  it("a blank row (draft zeros) is a new card, not an invalid memory state", () => {
    const blank = { due: "", state: "", reps: 0, stability: 0, difficulty: 0, lapses: 0 };
    expect(fsrs(blank, "good", t0)).toMatchObject({ reps: 1, state: 1 });
    expect(Object.keys(fsrsNext(blank, t0))).toHaveLength(4);
    expect(() => fsrsNext({ reps: 1, stability: 1, difficulty: 0, state: 2 }, t0)).not.toThrow();
  });
});
