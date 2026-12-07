// Cross-app data: an app reads what another app shares, read-only, and never stores it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, initialData, parsePackage } from "../src/utopia/package";
import { AppRuntime } from "../src/utopia/runtime";

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));

describe("My Day reads Food and Habits", () => {
  const food = initialData(load("food")), habits = initialData(load("habits"));
  const linked = () => ({ food: { meals: food.meals, pantry: food.pantry, shopping: food.shopping }, habits: { habits: habits.habits } }) as never;

  it("computes across apps and keeps the other apps' data out of its own save", () => {
    let saved: Record<string, unknown> = {};
    const rt = new AppRuntime(load("my-day"), undefined, { linked, save: (d) => (saved = d) });
    const total = (habits.habits as unknown[]).length, done = (habits.habits as { done: boolean }[]).filter((h) => h.done).length;
    expect(rt.data.view).toMatchObject({ total, done, toBuy: (food.shopping as { done: boolean }[]).filter((s) => !s.done).length, pantry: (food.pantry as unknown[]).length });
    expect(saved).not.toHaveProperty("$apps");
  });

  it("sees changes in the other app after relink", () => {
    let habitsNow = [{ id: "h1", name: "Stretch", done: false, streak: 1 }];
    const rt = new AppRuntime(load("my-day"), undefined, { linked: () => ({ habits: { habits: habitsNow } }) as never });
    expect(rt.data.view).toMatchObject({ total: 1, done: 0 });
    habitsNow = [{ ...habitsNow[0], done: true }];
    rt.relink();
    expect(rt.data.view).toMatchObject({ total: 1, done: 1 });
  });

  it("works empty when the other apps aren't installed", () => {
    const rt = new AppRuntime(load("my-day"), undefined, { linked: () => ({}) as never });
    expect(rt.failures).toEqual([]);
    expect(rt.data.view).toMatchObject({ total: 0, done: 0 });
  });

  it("refuses apps that try to write into another app's data", () => {
    const pkg = JSON.parse(readFileSync("apps/my-day.utopia.json", "utf8"));
    pkg.utopia.actions.share = [{ set: "/$apps/food/meals", to: [] }];
    pkg.utopia.uses.push("Food/meals!");
    expect(check(pkg)).toEqual(expect.arrayContaining([expect.stringMatching(/read-only/), expect.stringMatching(/must look like/)]));
  });
});
