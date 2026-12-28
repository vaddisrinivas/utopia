// Typing in a field works out only the formulas that read it; every formula still shows what it would show if all were worked out.
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { A2UI_VERSION } from "@utopia/a2ui";
import { initialData, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { inputsOf } from "@utopia/runtime/inputs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
afterEach(() => vi.useRealTimers());

const app = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
type Inside = { compute(path: string, expr: unknown): unknown; processor: { process(m: unknown): void }; current: string; data: Record<string, unknown> };
const open = (pkg: UtopiaPackage) => {
  const rt = new AppRuntime(pkg, initialData(pkg), {}) as unknown as Inside, ran: string[] = [], compute = rt.compute.bind(rt);
  rt.compute = (path, expr) => { ran.push(path); return compute(path, expr); };
  return { rt, ran, type: (path: string, value: unknown) => rt.processor.process({ version: A2UI_VERSION, updateDataModel: { surfaceId: rt.current, path, value } }) };
};

it.each(["money", "fitness", "my-day", "food", "planner-event-calendar"])("%s: a letter in a field no formula reads works out none", async (id) => {
  const pkg = app(id);
  await loadTypes(pkg);
  const { ran, type } = open(pkg), whole = Object.values(pkg.utopia.computed ?? {}).filter((x) => { const r = inputsOf(x, pkg.utopia.functions); return !r || r.some((p) => p.length === 1 && p[0] === "ui"); }).length;
  expect(Object.keys(pkg.utopia.computed ?? {}).length).toBeGreaterThan(20);
  type("/ui/nobody", "a");
  expect(ran.length).toBeLessThanOrEqual(whole + 3);
});

it.each(["money", "fitness", "my-day", "food", "planner-event-calendar", "travel", "notes", "learning-lab", "household-os", "split-bills"])("%s: after typing, every formula shows what a fresh start would", async (id) => {
  vi.useFakeTimers({ now: new Date(2026, 11, 7, 10, 30), toFake: ["Date"] });
  const pkg = app(id);
  await loadTypes(pkg);
  const { rt, type } = open(pkg), fields = [...new Set(JSON.stringify(pkg.messages).match(/"value":\{"@path":"\/[^"]+"\}/g)?.map((m) => m.slice(18, -2)))];
  expect(fields.length).toBeGreaterThan(3);
  for (const path of fields) for (const v of ["a", "7"]) {
    type(path, v);
    const shown = Object.fromEntries(Object.keys(pkg.utopia.computed ?? {}).map((p) => [p, at(rt.data, p)])), fresh = structuredClone(rt.data);
    (rt as unknown as { sync(): void }).sync(); // works everything out again
    for (const p of Object.keys(shown)) expect([path, p, shown[p]]).toEqual([path, p, at(rt.data, p)]);
    rt.data = fresh;
  }
});
const at = (d: unknown, path: string) => path.split("/").slice(1).reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], d);

it("a formula that reads the clock is worked out again after a second", () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 7, 10, 30), toFake: ["Date"] });
  const pkg = app("habits"), { ran, type } = open(pkg);
  type("/ui/nobody", "a"); ran.length = 0;
  vi.setSystemTime(Date.now() + 1100);
  type("/ui/nobody", "b");
  expect(ran.length).toBe(Object.keys(pkg.utopia.computed ?? {}).length);
});

it("reads of a formula: paths, templates with calls inside, the app's own functions; unknown when it reads lists by name", () => {
  const all = (x: unknown, fns = {}) => inputsOf(x, fns)?.map((p) => p.join("/"));
  expect(all({ "@call": "formatString", args: { value: "${upper(value: ${/ui/a})} of ${plus(a: /n/b, b: 1)}" } })).toEqual(expect.arrayContaining(["ui/a", "n/b"]));
  expect(all({ "@call": "mine", args: {} }, { mine: { body: { "@path": "/rates" } } })).toContain("rates");
  expect(all({ "@path": "name" })).toEqual(["name"]);
  expect(all({ "@call": "itemHistory", args: { list: "notes", id: { "@path": "/ui/id" } } })).toBeUndefined();
  expect(inputsOf({ "@call": "drafts", args: { of: "trips" } })).toBeNull();
});
