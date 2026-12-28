// Two people tap the same number at once (a feed, a vote, a star, one used from the shelf), each on a device without a connection: both
// taps count, whichever syncs first. The +1 is an entry (parts/counted.json); the number shown is worked out from all of them. The same with
// one device on 2.8.7's own app file, and with what 2.8.7 saved.
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { apart, startClock } from "./support/apart";
import { open, shipped } from "./support/families";

type App = ReturnType<typeof open>;
type Part = { id: string; component: string; child?: string; children?: string[] | { path?: string; componentId?: string }; item?: { view?: string } };
const old = (id: string) => parsePackage(JSON.parse(execFileSync("git", ["show", `v2.8.7:apps/${id}.utopia.json`], { encoding: "utf8", maxBuffer: 1e8 })), true);
beforeEach(startClock);
afterEach(() => { vi.useRealTimers(); });

/** app, its list, the number, what a tap does to it, the button's action where it isn't the usual one. */
const TAPS: [string, string, string, number, string?][] = [
  ["loyalty-stamps", "customers", "stamps", 1], ["no-spend-days", "weeks", "days", 1], ["stall-sales", "sales", "sold", 1], ["streak-daily-habits", "habits", "days", 1],
  ["protein-tracker", "meals", "grams", 1], ["tackle-box", "tackle", "qty", 1], ["yarn-stash", "yarns", "skeins", 1], ["staple-stock", "staples", "have", -1],
  ["baby-diaper-tally", "changes", "count", 1], ["baby-feeds", "feeds", "feeds", 1], ["diaper-count", "days", "changes", 1], ["fit-active-minutes", "sessions", "mins", 1], ["preg-kick-counts", "kicks", "kicks", 1], ["water-bottle-refills", "refills", "ml", 1], ["water-glass-counter", "glasses", "glasses", 1], ["water-intake", "drinks", "glasses", 1],
  ["chorechamps-stars", "stars", "stars", 1], ["class-schedule", "classes", "attendees", 1], ["clubpage-votes", "candidates", "votes", 1], ["insect-survey", "counts", "count", 1], ["pickleball-ladder", "players", "wins", 1], ["raffle-tickets", "sellers", "sold", 1], ["reelnote-nightpicks", "picks", "votes", 1], ["reward-chart", "stars", "stars", 1], ["trivia-night", "teams", "pts", 1], ["walk-ins", "hours", "count", 1],
  ["chess-puzzles", "sets", "solved", 1], ["doodlespark-challenge", "days", "drawings", 1], ["drawing-skills", "drills", "pages", 1], ["free-throws", "sessions", "made", 1], ["jump-rope", "rounds", "tens", 1], ["pullup-tracker", "sessions", "reps", 1], ["reelnote-episodes-left", "seriess", "left", 1], ["solecase-wears", "wears", "wears", 1], ["squat-challenge", "days", "reps", 1],
  ["recallcards-review", "review days", "cards", 1], ["scalebook-streak", "practice days", "mins", 1], ["lingolane-streak", "lesson days", "lessons", 1], ["focus-pomo-rounds", "tasks", "rounds", 1], ["breathwork", "rounds", "rounds", 1], ["pushup-counter", "sets", "reps", 1, "bump_set"],
];
describe.each(TAPS)("%s", (id, list, field, by, button = by < 0 ? "stock_use" : "bump") => {
  const pkg = shipped(id);
  const row = { ...open(pkg).rows(list)[0], id: "a", [field]: 7 }, start = { [list]: [row] };
  const has = (a: App) => (a.rows("view/counted")[0] ?? a.rows(list)[0])[field];
  const tap = (a: App) => a.act(button, { id: "a", v: has(a), [field]: has(a), by: 1 });
  const type = (n: number) => async (a: App) => { await a.act("edit", a.rows("view/counted")[0] ?? a.rows(list)[0]); await a.set(`/draft/${field}`, n); await a.act("save"); };
  it("two taps apart both count, whichever syncs first", async () => { for (const first of [0, 1] as const) expect(await apart(pkg, start, [[0, tap], [0, tap], [1, tap]], (a, o) => [has(a), o.length], first)).toEqual([[7 + 3 * by, 0], [7 + 3 * by, 0]]); });
  it("no list on a screen shows the stored number, which no tap moves", () => {
    const parts = Object.values(pkg.messages.flatMap((m) => { const c = (m as { createSurface?: { components?: object } }).createSurface?.components ?? []; return Array.isArray(c) ? c : Object.values(c); })) as Part[];
    const under = (p: Part | string | undefined): string => { const c = typeof p === "string" ? parts.find((x) => x.id === p) : p; return c ? JSON.stringify(c) + [c.child, ...(Array.isArray(c.children) ? c.children : [c.children?.componentId]), c.item?.view].map(under).join("") : ""; };
    const lists = parts.filter((c) => c.component === "List" && !Array.isArray(c.children) && c.children?.path && under(c).includes(`"${field}"`)).map((c) => (c.children as { path: string }).path);
    expect(lists.length).toBeGreaterThan(0); expect(lists).not.toContain(`/${list}`);
  });
  it("a number typed over it stands, and taps go on from there; the buttons say nothing went wrong", async () => {
    const a = open(pkg, structuredClone(start)); await tap(a); expect(has(a)).toBe(7 + by); vi.setSystemTime(Date.now() + 60_000); await type(20)(a); expect(has(a)).toBe(20); vi.setSystemTime(Date.now() + 60_000); await tap(a); expect([has(a), a.rt.failures]).toEqual([20 + by, []]);
    await a.act("edit", { id: "a" }); await a.act("save"); expect(has(a)).toBe(20 + by);
  });
  it("what 2.8.7 counted is where it goes on; with one device still on 2.8.7 both taps count", async () => {
    const was = (a: App) => (old(id).utopia.actions?.[button] ? tap(a) : type(7 + by)(a)); // two of these buttons are new
    const b = open(old(id), structuredClone(start)); await was(b); const a = open(pkg, structuredClone(b.rt.data)); expect(has(a)).toBe(7 + by); await tap(a); expect(has(a)).toBe(7 + 2 * by);
    for (const first of [0, 1] as const) expect(await apart(pkg, start, [[0, tap], [1, was]], (x) => [has(x), x.rows("view/apart").length], first, [pkg, old(id)])).toEqual([[7 + 2 * by, 0], [7 + 2 * by, 0]]);
  });
});

it("breathwork: the row on the Round tally moves with each tap, and Edit and Save there lose none", async () => {
  const pkg = shipped("breathwork"), a = open(pkg, { rounds: [{ id: "a", pattern: "Box", type: "Calm", rounds: 7 }] });
  const list = (pkg.messages as { createSurface?: { components: { id: string; children?: { path?: string } }[] } }[]).flatMap((m) => m.createSurface?.components ?? []).find((c) => c.id === "tally")!.children!.path!.slice(1);
  const row = () => a.rows(list)[0];
  for (let i = 0; i < 3; i++) await a.act("bump", { id: row().id, v: row().rounds });
  expect(row().rounds).toBe(10);
  await a.act("edit", row()); expect(a.at("draft/rounds")).toBe(10);
  await a.set("/draft/rounds", 11); await a.act("save"); expect([row().rounds, a.rt.failures]).toEqual([11, []]);
});
