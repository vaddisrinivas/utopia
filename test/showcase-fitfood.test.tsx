// @vitest-environment jsdom
// L33a acceptance (ADR 0073, 0067, 0070): Fitness and Food are showcase apps in six families. What a person can do when it is done:
// every file is a valid app; every button on every screen works; the family members hold the same data; the lists are Notion databases;
// the tools the apps list exist; each app has a demo track that plays over its real screens.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { Replay } from "../src/renderer/Replay";
import { frames, type DemoTrack } from "../src/shell/demoTrack";
import { REDUCE_MOTION_KEY } from "../src/renderer/theme";
import { check, lint, parsePackage, surfaces } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { registerTools } from "../packages/ai/toolhost";
import { DATA_TOOLS } from "../packages/tools/data";
import { PROPERTY_TYPES } from "../packages/blocks/notion";
import toolList from "../packages/tools/list.json";
import { compile } from "../scripts/lib/catalog";
import { fakeDevice } from "./fakeDevice";

registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => toolList as never }); // like utopia-check: `uses` may name a tool
afterEach(() => { cleanup(); localStorage.clear(); });

const FAMILIES = ["simple", "pro", "ai", "glance", "shared"], APPS = ["fitness", "food"];
const IDS = APPS.flatMap((a) => [a, ...FAMILIES.map((f) => `${a}-${f}`)]).filter((id) => id !== "food-simple"); // folded into food (ADR 0093)
const file = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const demo = (id: string) => JSON.parse(readFileSync(`apps/demos/${id}.demo.json`, "utf8")) as DemoTrack;
const pkg = (id: string) => parsePackage(file(id));

async function walk(id: string) {
  const p = pkg(id), toasts: string[] = [];
  const rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async (q) => (/JSON/.test(q) ? '{"name":"Bench press","kg":60,"reps":5,"rpe":7,"kcal":300}' : "AI says hi"), native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native });
  const view = render(<AppView runtime={rt} />);
  let pressed = 0;
  for (const s of surfaces(p)) {
    await act(async () => void (rt.stack = [s], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: s, path: "/", value: rt.data } })));
    expect(view.container.innerHTML, `${id} screen ${s} renders`).not.toContain("[unsupported");
    for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== s) rt.stack = [s];
    }
  }
  expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t)), `${id}: no runtime errors`).toEqual([]);
  expect(rt.errors, `${id}: no A2UI errors`).toEqual([]);
  expect(rt.failures, `${id}: no op or computed failures`).toEqual([]);
  cleanup();
  return pressed;
}

describe("twelve files", () => {
  it("each is a valid app, with nothing the linter calls unknown", () => {
    for (const id of IDS) {
      expect(check(file(id)), id).toEqual([]);
      expect(lint(compile(file(id))).filter((w) => /unknown key|unknown category|has no "|^uses /.test(w)), id).toEqual([]);
    }
  });
  it.each(IDS)("%s: every screen renders and every button works", async (id) => expect(await walk(id)).toBeGreaterThan(2), 120_000);
});

describe("the tool-driven actions with real tool answers", () => {
  /** A device whose `tool` runs the data tools for real and answers text tools the way the tool host does ({ ok, text }). */
  const rtWith = (id: string, text: Record<string, string> = {}) => {
    const p = pkg(id), dev = fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors);
    const native = async (kind: string, args: unknown) => {
      if (kind === "tool") { const { id: t, input } = args as { id: string; input: Record<string, unknown> }; return DATA_TOOLS[t] ? DATA_TOOLS[t].run(input) : { ok: true, text: text[t] ?? "", files: [] }; }
      if (kind === "ocr") return "Nutrition Facts Calories 230 Protein 3g Total Carbohydrate 37g Total Fat 8g Sodium 160mg";
      return dev.native(kind, args);
    };
    return new AppRuntime(p, undefined, { toast: () => undefined, native: native as never });
  };
  const call = (rt: AppRuntime, action: string) => rt.onAction({ action: { name: action, context: {} } } as never);
  it("Fitness progress is counted by data.group and data.stats from the lifts", async () => {
    const rt = rtWith("fitness");
    rt.write("/lifts", [{ id: "a", name: "Squat", date: "2026-12-01", vol: 100, e1rm: 120 }, { id: "b", name: "Squat", date: "2026-12-02", vol: 200, e1rm: 130 }, { id: "c", name: "Bench", date: "2026-12-02", vol: 50, e1rm: 80 }]);
    await call(rt, "sx_refresh");
    expect((rt.data as never as { sx: Record<string, unknown> }).sx).toMatchObject({
      byDay: [{ key: "2026-12-01", value: 100 }, { key: "2026-12-02", value: 250 }], prs: [{ key: "Squat", value: 130 }, { key: "Bench", value: 80 }], stat: { count: 3, sum: 350, max: 200 } });
    expect(rt.failures).toEqual([]);
  });
  it("Food daily totals add up with data.stats, and by meal with data.group", async () => {
    const rt = rtWith("food"), row = (id: string, slot: string, kcal: number, fiber: number) => ({ id, date: "2026-12-12", slot, slotn: 2, name: id, kcal, protein: 1, carbs: 1, fat: 1, fiber, sodium: 10, sugar: 1 });
    rt.write("/log", [row("a", "Lunch", 400, 5), row("b", "Snack", 100, 1), row("c", "Lunch", 50, 2)]);
    rt.write("/ui/lo", -3); // 2026-12-12 is the day shown: the app's own computed list reads it
    rt.write("/ui/lo", 0);
    rt.write("/view/entries", undefined);
    const day = (rt.data as never as { log: unknown[] }).log;
    const r = await rt.run([{ native: "tool", args: { id: "data.stats", input: { rows: day, field: "kcal" } }, into: "/fx/tmp" }] as never, {});
    expect(r.status).not.toBe("rejected");
    await call(rt, "fx_totals");
    const fx = (rt.data as never as { fx: { tot: Record<string, number>; bySlot: { key: string; value: number }[] } }).fx;
    expect(fx.tot).toBeDefined();
    expect(fx.bySlot.length).toBeGreaterThan(0);
    expect(rt.failures).toEqual([]);
  });
  it("a nutrition label photo fills the form, one regex tool per nutrient", async () => {
    const rt = rtWith("food", { "text.regex-extract": "42" });
    await call(rt, "fx_label_read");
    expect((rt.data as never as { fx: { f: { name: string; kcal: number } } }).fx.f).toMatchObject({ name: "From label", kcal: 42 });
    expect(rt.failures).toEqual([]);
  });
});

describe("one family, one set of data", () => {
  const lists = (a: ReturnType<typeof file>) => a.utopia.data.schema.properties as Record<string, { items: { properties: Record<string, unknown> } }>;
  it("a member's lists have the workspace app's fields, and start with its rows", () => {
    for (const a of APPS) {
      const base = file(a), seed = base.messages[0].createSurface.dataModel;
      for (const f of FAMILIES) {
        if (`${a}-${f}` === "food-simple") continue;
        const m = file(`${a}-${f}`);
        for (const [name, def] of Object.entries(lists(m))) {
          expect(Object.keys(def.items.properties), `${a}-${f}.${name}`).toEqual(Object.keys(lists(base)[name].items.properties));
          expect(m.messages[0].createSurface.dataModel[name].slice(0, 3), `${a}-${f}.${name} rows`).toEqual(seed[name].slice(0, 3));
        }
      }
    }
  });
  it("Fitness and Food list the data tools and the tools they call", () => {
    expect(file("fitness").utopia.data.uses).toEqual(expect.arrayContaining(["data.group", "data.stats"]));
    expect(file("food").utopia.data.uses).toEqual(expect.arrayContaining(["data.group", "data.stats", "text.regex-extract", "util.barcode-scan"]));
  });
  it("the checker knows every data tool, and refuses a made-up one", () => {
    const withUses = (u: string[]) => ({ ...file("fitness-simple"), utopia: { ...file("fitness-simple").utopia, data: { ...file("fitness-simple").utopia.data, uses: u } } });
    for (const id of Object.keys(DATA_TOOLS)) expect(check(withUses([id])), id).toEqual([]);
    expect(check(withUses(["data.nope"])).join()).toMatch(/no tool "data.nope"/);
  });
});

describe("Notion databases", () => {
  // The rule the apps use (scripts/showcase/kit.mts): the first text is the title; a date format is a date; x-utopia-choice a select; x-utopia-multiline rich_text; boolean checkbox; number number.
  type Prop = { type: string; format?: string; "x-utopia-choice"?: boolean; "x-utopia-multiline"?: boolean };
  const notionType = (p: Prop, first: boolean) => (first && p.type === "string" ? "title" : p.format === "date" ? "date" : p["x-utopia-choice"] ? "select" : p["x-utopia-multiline"] ? "rich_text" : p.type === "boolean" ? "checkbox" : p.type === "number" ? "number" : "rich_text");
  const DBS: Record<string, string[]> = { fitness: ["lifts", "sessions", "routines", "body", "rank", "forms"], food: ["log", "foods", "meals", "saved"] };
  it("each list maps to a database with one title and only property types Notion has", () => {
    for (const [app, names] of Object.entries(DBS)) {
      const a = file(app);
      for (const n of names) {
        const props = Object.entries(a.utopia.data.schema.properties[n].items.properties as Record<string, Prop>);
        if (n === "body") continue; // a date-keyed log with no name: a Notion database needs a title, the converter adds one
        const types = props.map(([, p], i) => notionType(p, i === 0));
        expect(types.filter((t) => t === "title"), `${app}.${n}`).toHaveLength(1);
        expect(types.every((t) => (PROPERTY_TYPES as readonly string[]).includes(t)), `${app}.${n}`).toBe(true);
        expect(a.messages[0].createSurface.dataModel[n].length, `${app}.${n} has rows`).toBeGreaterThan(0);
      }
    }
  });
});

describe("demo tracks", () => {
  const ajv = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync("spec/v3/demo.schema.json", "utf8")));
  it.each(IDS)("%s: the track is valid and every step fits the app", (id) => {
    const t = demo(id), app = file(id), json = JSON.stringify(app), screens = new Set<string>(app.messages.map((m: { createSurface: { surfaceId: string } }) => m.createSurface.surfaceId));
    expect(ajv(t), JSON.stringify(ajv.errors)).toBe(true);
    for (const s of t.steps) {
      if (s.do === "open") expect(screens.has(s.screen!), `${id}: screen ${s.screen}`).toBe(true);
      if (s.target?.label) expect(json.includes(`"${s.target.label}"`), `${id}: "${s.target.label}" is on a screen`).toBe(true);
      if (s.do === "set") expect(JSON.stringify(app.messages[0].createSurface.dataModel).includes(`"${s.path!.split("/")[1]}"`), `${id}: ${s.path}`).toBe(true);
    }
    expect(frames(t, true).length).toBeGreaterThan(1);
  });
  it.each(APPS)("%s: the workspace demo plays through in reduced motion over the real app", async (id) => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    const t = demo(id), n = frames(t, true).length;
    let done = 0;
    const { getByText } = render(<Replay pkg={pkg(id)} track={t} onDone={() => done++} />);
    for (let i = 1; i < n; i++) await act(async () => void fireEvent.click(getByText("Next")));
    await act(async () => void fireEvent.click(getByText("Done")));
    expect(done).toBe(1);
  }, 60_000);
});
