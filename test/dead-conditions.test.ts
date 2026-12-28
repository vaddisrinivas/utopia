// @no-shell
// No app, starter or system screen may hold a condition that can never be true: a text or list used as yes/no, or a comparison with a value nothing ever writes.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { basicFunctions, failingChecks, ROOT_SCOPE } from "@utopia/a2ui";
import { utopiaFunctions } from "@utopia/runtime/functions";
import { AppRuntime } from "@utopia/runtime/runtime";
import { validatePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { deadConditions } from "../scripts/lib/dead-conditions";
import { shipped } from "./support/families";
import { keptFiles } from "../scripts/lib/catalog";

const app = (data: object, o: { actions?: object; computed?: object; components?: object[] }) => ({
  name: "T", messages: [{ createSurface: { surfaceId: "home", components: [{ id: "root", component: "Column", children: [] }, ...(o.components ?? [])], dataModel: data } }],
  utopia: { id: "t", actions: o.actions ?? {}, computed: o.computed ?? {} },
}) as unknown as UtopiaPackage;
const path = (p: string) => ({ "@path": p }), iff = (condition: unknown) => ({ "@call": "if", args: { condition, then: "a", else: "b" } }), eq = (a: unknown, b: unknown) => ({ "@call": "eq", args: { a, b } });

it("finds each kind, and leaves alone what may come true", () => {
  const rows = [{ id: "1", name: "Tea", done: false }];
  const bad: [string, UtopiaPackage][] = [
    ["a text", app({ ui: { name: "x" } }, { computed: { "/view/a": iff(path("/ui/name")) } })],
    ["a list", app({ tags: ["a"], ui: {} }, { actions: { a: [{ set: "/ui/t", to: ["x"] }, { if: path("/ui/t"), then: [] }] } })],
    ["a typed number", app({ trip: { budget: 0 } }, { components: [{ id: "f", component: "TextField", variant: "number", value: path("/trip/budget") }, { id: "t", component: "Text", text: iff(path("/trip/budget")) }] })],
    ["a text answer", app({ rows }, { computed: { "/view/a": { "@call": "not", args: { value: { "@call": "join", args: { list: path("/rows") } } } } } })],
    ["a row's text", app({ rows }, { components: [{ id: "l", component: "Column", children: { componentId: "r", "@path": "/rows" } }, { id: "r", component: "Text", text: iff(path("name")) }] })],
    ["a row's text in a loop", app({ rows }, { actions: { a: [{ each: path("/rows"), do: [{ if: path("/$event/item/name"), then: [] }] }] } })],
    ["a value nothing writes", app({ ui: { tab: "all" } }, { actions: { b: [{ set: "/ui/tab", to: "new" }] }, computed: { "/view/a": iff(eq(path("/ui/tab"), "old")) } })],
    ["a list compared with a text", app({ ui: { sort: ["a"] } }, { computed: { "/view/a": iff(eq(path("/ui/sort"), "")), "/view/b": iff(eq(path("/ui/sort"), ["a"])) } })],
  ];
  for (const [name, p] of bad) expect(deadConditions(p).length, name).toBeGreaterThan(0);
  const fine: [string, UtopiaPackage][] = [
    ["yes/no", app({ rows, ui: { on: false } }, { computed: { "/view/a": iff(path("/ui/on")) }, components: [{ id: "l", component: "Column", children: { componentId: "r", "@path": "/rows" } }, { id: "r", component: "Text", text: iff(path("done")) }] })],
    ["a value a button writes", app({ ui: { tab: "all" } }, { actions: { b: [{ set: "/ui/tab", to: "new" }] }, computed: { "/view/a": iff(eq(path("/ui/tab"), "new")) } })],
    ["a value a picker writes", app({ ui: { tab: ["all"] } }, { components: [{ id: "c", component: "ChoicePicker", options: [{ label: "New", value: "new" }], value: path("/ui/tab") }], computed: { "/view/a": iff(eq(path("/ui/tab/0"), "new")) } })],
    ["a value from outside", app({ ui: { got: "" } }, { actions: { b: [{ native: "scan", into: "/ui/got" }] }, computed: { "/view/a": iff(eq(path("/ui/got"), "x")) } })],
  ];
  for (const [name, p] of fine) expect(deadConditions(p), name).toEqual([]);
});

it.each([["apps", false], ["apps/system", true]] as const)("%s holds none", (dir, system) => {
  const found: string[] = [], files = system ? readdirSync(dir).filter((f) => f.endsWith(".utopia.json")) : keptFiles();
  for (const f of files) {
    const { pkg, warnings, errors } = validatePackage(JSON.parse(readFileSync(`${dir}/${f}`, "utf8")), { system, lint: true });
    if (!pkg) found.push(`${f}: ${errors[0]}`);
    else found.push(...[...deadConditions(pkg), ...warnings.filter((x) => x.includes("counts as"))].map((x) => `${f} ${x}`));
  }
  expect(files.length).toBeGreaterThan(60);
  expect(found).toEqual([]);
}, 240_000);

it("no app shows the leftovers of a script, or a title that says a word twice", () => {
  const found = keptFiles().flatMap((f) => {
    const out: string[] = [], walk = (o: unknown, key = ""): void => {
      if (typeof o === "string") { if (/\[object Object\]|\bundefined\b|\bNaN\b/.test(o) || (/^(label|title|text)$/.test(key) && /\b(total|by) \1\b/i.test(o))) out.push(`${f} ${key}: ${o.slice(0, 60)}`); }
      else if (Array.isArray(o)) o.forEach((x) => walk(x, key));
      else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) walk(v, k);
    };
    walk((JSON.parse(readFileSync(`apps/${f}`, "utf8")) as { messages: unknown }).messages);
    return out;
  });
  expect(found).toEqual([]);
});

// or(a, b) is always false, as `or` reads only `values`; length(value, min, max) is a number, as the runtime's `length` only counts: the limit is never kept.
it("every call gives its function only arguments that it reads", () => {
  const fns = { ...basicFunctions, ...utopiaFunctions }, known = new Map<string, Set<string> | null>();
  // These three ask for a name only once an earlier one has a value.
  const later: Record<string, string[]> = { pluralize: ["zero", "one", "two", "few", "many", "other"], formatCurrency: ["value"], makeRule: ["every", "days", "nth", "until", "count"] };
  /** The names a function asks for, noted while it runs on nothing; null for one that takes them all. */
  const reads = (name: string): Set<string> | null => {
    if (!known.has(name)) {
      const seen = new Set(later[name]); let all = false;
      try { fns[name].run(new Proxy({}, { get: (_, k) => void seen.add(String(k)), ownKeys: () => { all = true; return []; } }), { data: {}, locale: "en" } as never); } catch { /* nothing to work on: the names are noted by then */ }
      known.set(name, all ? null : seen);
    }
    return known.get(name)!;
  };
  let calls = 0;
  const found = ["apps", "catalog", "templates"].flatMap((dir) => (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".json") && (dir !== "apps" || f.includes("/") || keptFiles().includes(f))).flatMap((f) => {
    const doc = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as { utopia?: { functions?: object } }, own = doc.utopia?.functions ?? {}, out: string[] = [];
    const walk = (o: unknown): void => {
      if (!o || typeof o !== "object") return;
      const { "@call": name, args } = o as { "@call"?: unknown; args?: unknown };
      if (typeof name === "string" && Object.hasOwn(fns, name) && !(name in own) && args && typeof args === "object") {
        const r = reads(name); calls++;
        if (r) for (const a of Object.keys(args)) if (!r.has(a)) out.push(`${dir}/${f} ${name}(${a})`);
      }
      Object.values(o).forEach(walk);
    };
    walk(doc);
    return out;
  }));
  expect(calls).toBeGreaterThan(20_000);
  expect([...new Set(found)]).toEqual([]);
});

// Up to 2.8.7 any text that wasn't empty was saved: such an entry opens, stays whole and can still be changed.
it.each([
  ["book-notes", "notes", "note", "Hm...", { page: 77 }],
  ["book-notes", "notes", "note", "long ".repeat(500), { page: 77 }],
  ["fuel-log", "fillups", "station", "A", { litres: 33 }],
  ["fuel-log", "fillups", "station", "long ".repeat(10), { litres: 33 }],
] as const)("%s: an old entry in %s keeps its %s %#, and its other fields can be saved", async (id, list, field, text, change) => {
  type Row = Record<string, unknown>;
  const pkg = shipped(id), toasts: string[] = [];
  const rt = new AppRuntime(pkg, undefined, { toast: (m: string) => toasts.push(m) } as never), first = (rt.data as Record<string, Row[]>)[list][0];
  const act = (name: string, context: Row = {}) => rt.onAction({ version: "1.0", action: { name, surfaceId: rt.current, sourceComponentId: "t", timestamp: "", context } } as never);
  const now = () => (rt.data as Record<string, Row[]>)[list].find((r) => r.id === first.id)!, refused = () => { const { "@checks": checks } = pkg.messages.flatMap((m) => ("createSurface" in m ? (m.createSurface as { surfaceId: string; components: Row[] }) : [])).find((s) => s.surfaceId === "edit")!.components.find((c) => (c.value as Row | undefined)?.["@path"] === `/draft/${field}`)!; return failingChecks(checks, { data: rt.data, scope: ROOT_SCOPE, functions: { ...basicFunctions, ...utopiaFunctions } } as never); };
  await rt.run([{ patch: `/${list}`, id: first.id, with: { [field]: text } }] as never, {});
  await act("edit", { id: first.id });
  expect((rt.data.draft as Row)[field]).toBe(text);
  expect.soft(refused()).toEqual([]);
  const [key, value] = Object.entries(change)[0];
  await rt.run([{ set: `/draft/${key}`, to: value }] as never, {});
  await act("save");
  expect(now(), toasts.join()).toMatchObject({ [field]: text, [key]: value });
  // An empty one is still refused, by the field and on saving.
  await act("edit", { id: first.id });
  await rt.run([{ set: `/draft/${field}`, to: "" }] as never, {});
  expect(refused().length).toBeGreaterThan(0);
  await act("save");
  expect(now()[field]).toBe(text);
});
