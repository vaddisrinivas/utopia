// Spec-first covers 3D, AR and game apps: each hand-written spec (no model) composes into an app that passes check(), opens and has the block.
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { autofix } from "../packages/ai/autofix";
import { compose, families, type Variant } from "../packages/ai/family";
import { staticScore } from "../packages/ai/appEval";
import { check } from "../packages/runtime/package";
import { loadTypes } from "../packages/runtime/typefns";

const BLOCK: Record<string, string> = { scene: "Scene3D", ar: "ARScene", game: "Game" };
const specs = Object.keys(BLOCK).flatMap((f) => readdirSync(`catalog/variants/${f}`).map((n) => JSON.parse(readFileSync(`catalog/variants/${f}/${n}`, "utf8")) as Variant));
const kinds = (p: unknown) => new Set([...JSON.stringify(p).matchAll(/"component":"([A-Za-z0-9]+)"/g)].map((m) => m[1]));

// The apps EV3's spec-first fell back on that are plain lists, logs or toys: hand specs on the existing families and the new game family.
const F = (family: string, id: string, name: string, item: string, items: string, fields: Variant["fields"], seed: Variant["seed"]): Variant => ({ family, id, name, icon: "star", color: "#6366f1", desc: name, item, items, fields, seed });
const text = (key: string, label: string) => ({ key, label, type: "text" as const }), num = (key: string, label: string, unit?: string) => ({ key, label, type: "number" as const, unit }), day = (key: string, label: string) => ({ key, label, type: "date" as const });
const FELL_BACK = [
  F("health", "eye-rests", "Eye Rests", "break", "breaks", [text("note", "Where"), num("seconds", "Seconds", "s"), day("day", "Day")], [{ note: "Window", seconds: 20, day: "2026-12-10" }]),
  F("tasks", "reward-chart", "Reward Chart", "star", "stars", [text("habit", "Habit"), { key: "done", label: "Earned", type: "bool" }], [{ habit: "Tidy room", done: true }]),
  F("health", "fluid-check", "Fluid Check", "check", "checks", [text("fluid", "Fluid"), { key: "level", label: "Level", type: "choice", options: ["Full", "Low", "Empty"] }, day("day", "Day")], [{ fluid: "Oil", level: "Full", day: "2026-12-10" }]),
  F("health", "preg-appointments", "Pregnancy Appointments", "appointment", "appointments", [text("what", "What"), day("when", "When"), text("who", "With")], [{ what: "Scan", when: "2027-01-10", who: "Clinic" }]),
  F("world", "world-haptics", "Haptic Patterns", "pattern", "patterns", [text("name", "Pattern"), num("beats", "Beats")], [{ name: "Heartbeat", beats: 2 }]),
  F("game", "world-toys", "Physics Toys", "toy", "toys", [text("name", "Toy"), num("score", "Score", "pts")], [{ name: "Bounce", score: 40 }]),
];

describe("3D, AR and game families", () => {
  beforeAll(async () => { await loadTypes(); });
  it("are in the bundled catalog", () => { for (const f of Object.keys(BLOCK)) expect(families()).toContain(f); });
  for (const v of [...specs, ...FELL_BACK]) it(`${v.family}/${v.id} composes, checks and opens`, async () => {
    const { pkg } = autofix(compose(v));
    expect(check(pkg, false, true)).toEqual([]);
    if (BLOCK[v.family]) expect(kinds(pkg).has(BLOCK[v.family])).toBe(true);
    const s = await staticScore(pkg);
    expect(s.problems).toEqual([]);
    expect({ runs: s.runs, open: s.notes.filter((n) => n.startsWith("open:")) }).toEqual({ runs: "pass", open: [] });
  });
  it("covers a few specs per family", () => { for (const f of Object.keys(BLOCK)) expect(specs.filter((v) => v.family === f).length).toBeGreaterThanOrEqual(2); });
});
