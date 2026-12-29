// An app file holds no component that nothing can show, and the build takes away nothing else (scripts/lib/familygen.mts, shownOnly).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compose, shownOnly, variantFiles, type Variant } from "../scripts/lib/familygen.mjs";
import { makeApp, type Spec } from "../scripts/spec-build.mjs";
import { fullFiles } from "../scripts/lib/catalog";

type C = { id: string; component: string; text?: unknown; action?: unknown }; type App = { utopia: { id: string }; messages: { createSurface?: { components?: C[] } }[] };
const partsOf = (a: App) => a.messages.flatMap((m) => m.createSurface?.components ?? []);
const bases = new Set(["apps/presets", "apps/retired/presets"].flatMap((d) => readdirSync(d).map((f) => JSON.parse(readFileSync(`${d}/${f}`, "utf8")).extends as string)));
/** The ids nothing names: counted from the other end than the build does (take away what no other text mentions, until nothing goes). */
function unnamed(a: App): string[] {
  const gone = new Set<string>(), parts = partsOf(a), count = new Map<string, number>(), add = (x: unknown, n: number): void => { if (typeof x === "string") count.set(x, (count.get(x) ?? 0) + n); else if (x && typeof x === "object") Object.values(x).forEach((v) => add(v, n)); };
  const inner = ({ id: _, ...c }: C) => c;
  add({ ...a, messages: a.messages.map((m) => ({ ...m, createSurface: { ...m.createSurface, components: parts.length ? undefined : [] } })) }, 1); parts.forEach((c) => add(inner(c), 1));
  for (let n = -1; n !== gone.size;) { n = gone.size; for (const c of parts) if (c.id !== "root" && !gone.has(c.id) && !count.get(c.id) && c.component !== "Stat" && !c.action && !(c.id === "tip" && typeof c.text === "string")) { gone.add(c.id); parts.filter((x) => x.id === c.id).forEach((x) => add(inner(x), -1)); } }
  return [...gone];
}

describe("components nothing shows", () => {
  it("are in no app file, except in an app whose preset counts positions", () =>
    expect(fullFiles().filter((f) => !bases.has(f.id)).flatMap((f) => unnamed(f.pkg as unknown as App).map((id) => `${f.id}: ${id}`))).toEqual([]));

  it("are all the build takes away, from every app", () => {
    const wrong: string[] = []; let apps = 0, less = 0;
    const same = (id: string, whole: App, made: App) => {
      const out = bases.has(id) ? new Set<string>() : new Set(unnamed(whole)); apps++; if (out.size) less++;
      for (const m of whole.messages) if (m.createSurface?.components) m.createSurface.components = m.createSurface.components.filter((c) => !out.has(c.id));
      if (JSON.stringify(whole) !== JSON.stringify(made)) wrong.push(id);
    };
    for (const f of readdirSync("specs/apps").filter((x) => x.endsWith(".spec.json"))) { const s = JSON.parse(readFileSync(`specs/apps/${f}`, "utf8")) as Spec; same(s.variant.id, makeApp(s, true) as never, makeApp(s) as never); }
    for (const f of variantFiles()) { const v = JSON.parse(readFileSync(f.file, "utf8")) as Variant; same(v.id, compose(v) as never, shownOnly(compose(v)) as never); }
    expect(wrong).toEqual([]); expect(apps).toBeGreaterThan(900); expect(less).toBeGreaterThan(700);
  }, 120_000);

  it("keeps what is reached by a row, a sheet, a template, an action or a key, and what code reads by itself", () => {
    const t = (id: string, more: object = {}) => ({ id, component: "Text", ...more });
    const app = { utopia: { id: "x", actions: { open: [{ set: "/ui/sheet", to: "byAction" }] }, keys: { n: { view: "byKey" } } }, messages: [
      { createSurface: { surfaceId: "home", components: [{ id: "root", component: "Column", children: ["list", "sheet", "rows"] }, { id: "list", component: "List", item: { view: "row" } }, t("row"), { id: "sheet", component: "Sheet", child: "inSheet" }, t("inSheet"),
        { id: "rows", component: "Column", children: { path: "/a", componentId: "tpl" } }, t("tpl"), t("byAction", { child: "deep" }), t("deep"), t("byKey"), { id: "st", component: "Stat" }, { id: "b", component: "Button", child: "bt", action: { event: { name: "open" } } }, t("bt"), t("tip", { text: "Read it" }), t("lost", { child: "lostToo" }), t("lostToo")] } },
      { createSurface: { surfaceId: "other", components: [{ id: "root", component: "Column", children: ["there"] }, t("there"), t("tip2")] } }] };
    expect(partsOf(shownOnly(structuredClone(app))).map((c) => c.id)).toEqual(["root", "list", "row", "sheet", "inSheet", "rows", "tpl", "byAction", "deep", "byKey", "st", "b", "bt", "tip", "root", "there"]);
  });
});
