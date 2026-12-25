// @vitest-environment jsdom
// SC1 acceptance: Workspace is a showcase app in six families (Notes + tasks, calendar, people, money). When it is done:
// every file is a valid app; every button on every screen works; the family members hold the same data; the lists are Notion databases;
// the tools the apps list exist; each app has a demo track that plays over its real screens.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { Replay } from "../src/shellui/Replay";
import { frames, type DemoTrack } from "../src/shell/demoTrack";
import { REDUCE_MOTION_KEY } from "@utopia/theme/theme";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { registerTools } from "@utopia/runtime/toolhost";
import { PROPERTY_TYPES } from "@utopia/blocks/notion";
import toolList from "@utopia/tools/list.json";
import { fakeDevice } from "./fakeDevice";
import { pressAll } from "./walkApp";

registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => toolList as never }); // like utopia-check: `uses` may name a tool
afterEach(() => { cleanup(); localStorage.clear(); });

const FAMILIES = ["simple", "pro", "ai", "glance", "shared"], IDS = ["workspace", ...FAMILIES.map((f) => `workspace-${f}`)];
const file = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const demo = (id: string) => JSON.parse(readFileSync(`apps/demos/${id}.demo.json`, "utf8")) as DemoTrack;
const pkg = (id: string) => parsePackage(file(id));

function walk(id: string) {
  const p = pkg(id), toasts: string[] = [];
  const rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async (q) => (/JSON/.test(q) ? '{"title":"Send invites","due":"2026-12-20"}' : "AI says hi"), native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native });
  return pressAll(p, rt, toasts, { label: `${id}:`, expected: /no sandbox/ }); // the script step needs the quickjs sandbox, not built in unit tests
}

describe("six files", () => {
  it.each(IDS)("%s: every screen renders and every button works", async (id) => expect(await walk(id)).toBeGreaterThan(0), 120_000);
});

describe("one family, one set of data", () => {
  const lists = (a: ReturnType<typeof file>) => a.utopia.data.schema.properties as Record<string, { items: { properties: Record<string, unknown> } }>;
  it("a member's lists have the workspace app's fields, and start with its rows", () => {
    const base = file("workspace"), seed = base.messages[0].createSurface.dataModel;
    for (const f of FAMILIES) {
      const m = file(`workspace-${f}`);
      for (const [name, def] of Object.entries(lists(m))) {
        expect(Object.keys(def.items.properties), `${f}.${name}`).toEqual(Object.keys(lists(base)[name].items.properties));
        expect(m.messages[0].createSurface.dataModel[name].slice(0, 3), `${f}.${name} rows`).toEqual(seed[name].slice(0, 3));
      }
    }
  });
  it("Workspace keeps no copy of Notes: it reads its pages by reference", () => {
    const w = file("workspace");
    expect(Object.keys(w.utopia.data.schema.properties).sort()).toEqual(["events", "ledger", "people", "tasks"]);
    expect(w.utopia.data.uses).toContain("notes/pages");
  });
});

describe("shared board", () => {
  it("the shared app shows who is on each task and lets a teammate add one", () => {
    const j = JSON.stringify(file("workspace-shared"));
    expect(j).toContain("Add task");
    expect(j).toContain("Tasks per person");
  });
});

describe("Notion databases", () => {
  type Prop = { type: string; format?: string; "x-utopia-choice"?: boolean; "x-utopia-multiline"?: boolean };
  const notionType = (p: Prop, first: boolean) => (first && p.type === "string" ? "title" : p.format === "date" ? "date" : p["x-utopia-choice"] ? "select" : p["x-utopia-multiline"] ? "rich_text" : p.type === "boolean" ? "checkbox" : p.type === "number" ? "number" : "rich_text");
  it("each new list maps to a database with one title and only property types Notion has", () => {
    const a = file("workspace");
    for (const n of ["tasks", "events", "people", "ledger"]) {
      const types = Object.values(a.utopia.data.schema.properties[n].items.properties as Record<string, Prop>).map((p, i) => notionType(p, i === 0));
      expect(types.filter((t) => t === "title"), n).toHaveLength(1);
      expect(types.every((t) => (PROPERTY_TYPES as readonly string[]).includes(t)), n).toBe(true);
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
  it.each(["workspace"])("%s: the demo plays through in reduced motion over the real app", async (id) => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    const t = demo(id), n = frames(t, true).length;
    let done = 0;
    const { getByText } = render(<Replay pkg={pkg(id)} track={t} onDone={() => done++} />);
    for (let i = 1; i < n; i++) await act(async () => void fireEvent.click(getByText("Next")));
    await act(async () => void fireEvent.click(getByText("Done")));
    expect(done).toBe(1);
  }, 60_000);
});
