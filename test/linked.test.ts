// Cross-app data: an app reads what another app shares, read-only, and never stores it.
import { compile } from "../scripts/lib/catalog";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { linkProblems, linked } from "@utopia/device/home";
import { forget, links } from "@utopia/runtime/perms";
import { initialData } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

const installed = vi.hoisted(() => new Map<string, unknown>());
const store = vi.hoisted(() => new Map<string, string>());
const dev = vi.hoisted(() => ({ grants: new Set<string>(), datas: new Map<string, unknown>(), saved: new Set<(id: string) => void>() }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
vi.mock("@utopia/device/device", () => ({
  library: {
    get: (id: string) => installed.get(id) ?? null,
    narrow: (p: unknown) => p, // nothing here has asked for more and waits for a yes (427)
    mayUse: (id: string) => installed.get(id) ?? null,
    granted: (id: string) => dev.grants.has(id),
    data: (id: string) => dev.datas.get(id),
    save: (id: string, d: unknown) => (dev.datas.set(id, d), dev.saved.forEach((f) => f(id))),
    onSave: (f: (id: string) => void) => (dev.saved.add(f), () => void dev.saved.delete(f)),
  },
}));
const load = (id: string) => parsePackage(compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));

it("the consent screen says which links would read nothing, and why", () => {
  const food = load("food");
  installed.set("food", { ...food, utopia: { ...food.utopia, shares: ["meals", "shopping"] } });
  const OLD = Object.fromEntries(["todo-inbox-zero/tasks", "todo-daily-focus/tasks", "todo-someday-maybe/ideas", "todo-weekly-reset/chores", "planner-day-blocks/blocks", "plug-reminders/reminders"].map((k) => [k, "install it to connect"])); // My Day reads the apps it replaced, until they are gone
  expect(linkProblems(load("my-day"))).toEqual({ "habits/habits": "install it to connect", "food/pantry": "Food doesn't share it", ...OLD });
  installed.set("food", food).set("habits", load("habits"));
  expect(linkProblems(load("my-day"))).toEqual(OLD);
});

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
    const pkg = compile(JSON.parse(readFileSync("apps/my-day.utopia.json", "utf8")));
    pkg.utopia.actions.share = [{ set: "/$apps/food/meals", to: [] }];
    pkg.utopia.uses.push("Food/meals!");
    expect(check(pkg)).toEqual(expect.arrayContaining([expect.stringMatching(/read-only/), expect.stringMatching(/must look like/)]));
  });
});

describe("link consent and live links", () => {
  const habits = load("habits"), myDay = load("my-day"), HL = "habits/habits";
  const setup = () => {
    store.clear(); dev.grants.clear(); dev.datas.clear(); dev.saved.clear();
    installed.set("habits", { ...habits, utopia: { ...habits.utopia, shares: ["habits"] } }).set("my-day", myDay);
    dev.datas.set("habits", { habits: [{ id: "h1", name: "Stretch", done: false, streak: 1 }] });
  };
  const seen = () => (linked(myDay) as Record<string, Record<string, unknown[]>>).habits?.habits;

  it("shows a link only when the reader is allowed and the link is on", () => {
    setup();
    expect(seen()).toBeUndefined(); // reader not allowed
    dev.grants.add("my-day");
    expect(seen()).toHaveLength(1);
    links.set("my-day", HL, false); // switched off
    expect(linked(myDay)).not.toHaveProperty("habits");
    links.set("my-day", HL, true);
    expect(seen()).toHaveLength(1);
  });

  it("an open reader relinks when the source app saves", () => {
    setup(); dev.grants.add("my-day");
    const rt = new AppRuntime(myDay, undefined, { linked: () => linked(myDay) });
    expect(rt.data.view).toMatchObject({ total: 1, done: 0 });
    const off = (myDay.utopia.uses ?? []).map((u) => u.split("/")[0]);
    const un = (dev.saved.add((id) => off.includes(id) && rt.relink()), () => dev.saved.clear());
    dev.datas.set("habits", { habits: [{ id: "h1", name: "Stretch", done: true, streak: 1 }] });
    dev.saved.forEach((f) => f("habits"));
    expect(rt.data.view).toMatchObject({ total: 1, done: 1 });
    un();
  });

  it("removing an app forgets its link switches", () => {
    setup();
    links.set("my-day", HL, false);
    expect(links.off("my-day")).toEqual([HL]);
    forget("my-day");
    expect(links.off("my-day")).toEqual([]);
    expect(store.has("utopia:nolink:my-day")).toBe(false);
  });
});
