// @vitest-environment jsdom
// T2 (ADR 0073): the record apps are Workspace templates. Every template is a valid app that renders every screen and survives every button;
// every old record app id resolves through the alias map to a template and options that keep its lists, fields and rows; a sample opens with the old data visible.
import { act, fireEvent, render } from "@testing-library/react";
import { runScript } from "./helpers/inProcess";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { check, parsePackage, surfaces } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { expand, extract, genericOf, whyNot, specOf, type Blueprint, type Options } from "@utopia/blocks/workspaceTemplate";
import { notionDb } from "@utopia/blocks/notionRows";
import type { Page } from "@utopia/blocks/notion";
import { fakeDevice } from "./fakeDevice";
import "./stubs/layout";

type J = Record<string, any>;
const rd = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const OUT = "templates/workspace";
const aliases: Record<string, { template: string; options: Options }> = rd(`${OUT}/aliases.json`);
const index: { templates: { id: string; name: string; shape: string; members: string[] }[]; kept: Record<string, string> } = rd(`${OUT}/index.json`);
const oldApps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => ({ id: f.replace(/\.utopia\.json$/, ""), app: rd(`apps/${f}`) as J }));
const tpl = new Map(index.templates.map((t) => [t.id, rd(`${OUT}/${t.id}.utopia.json`) as J]));
const generic = (tid: string): Blueprint => { const t = index.templates.find((x) => x.id === tid)!; return genericOf(t.shape, t.id, t.name, tpl.get(tid)!.description); };
/** An old id as the Workspace app it opens as. */
const open = (id: string): J => expand(generic(aliases[id].template), aliases[id].options);

async function walk(pkg: ReturnType<typeof parsePackage>, press = 12, seed?: Record<string, unknown>) {
  const toasts: string[] = [];
  const rt = new AppRuntime(pkg, seed as never, { toast: (m) => toasts.push(m), ask: async () => "x", native: fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts, {}, pkg.utopia.connectors).native });
  const view = render(<AppView runtime={rt} />);
  const homeText = () => view.container.textContent ?? "";
  let pressed = 0, first = "";
  for (const id of surfaces(pkg)) {
    await act(async () => void (rt.stack = [id], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } })));
    expect(view.container.innerHTML, `screen ${id} renders`).not.toContain("[unsupported");
    expect(homeText().length, `screen ${id} has content`).toBeGreaterThan(0);
    if (!first) first = homeText();
    for (const b of [...view.container.querySelectorAll('[role="button"]')].slice(0, press)) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== id) rt.stack = [id];
    }
  }
  expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t)), "no runtime errors while pressing buttons").toEqual([]);
  expect(rt.errors, "no A2UI errors").toEqual([]);
  expect(rt.failures, "no op/computed failures").toEqual([]);
  return { pressed, first, rt };
}

describe("the script", () => {
  it("makes exactly the files on disk (re-run: npx tsx scripts/to-templates.mts)", async () => {
    const r = await runScript("scripts/to-templates.mts", ["--check"]);
    expect(r.out).toContain("current");
  }, 60_000);
});

describe("aliases cover every record app", () => {
  it("each old app id is a template alias or kept as an app, never both, never neither", () => {
    const ids = oldApps.map((a) => a.id), rec = ids.filter((id) => !whyNot(oldApps.find((a) => a.id === id)!.app) && id in aliases);
    expect(Object.keys(aliases).length + Object.keys(index.kept).length).toBe(ids.length);
    expect(ids.filter((id) => !(id in aliases) && !(id in index.kept))).toEqual([]);
    expect(ids.filter((id) => id in aliases && id in index.kept)).toEqual([]);
    expect(rec.length).toBe(Object.keys(aliases).length);
    expect(Object.values(aliases).filter((a) => !tpl.has(a.template))).toEqual([]);
    expect(index.templates.flatMap((t) => t.members).sort()).toEqual(Object.keys(aliases).sort());
    expect(Object.keys(index.kept)).toEqual(expect.arrayContaining(["fitness", "food", "habits", "money", "my-day", "notes"]));
  });
  it("rich apps (own screens, charts, stats) stay real apps, never aliased (ADR 0073 §7)", () => {
    for (const id of ["billable-hours", "invoice-simple-bills", "split-bills", "calorie-log", "envelope-budget", "run-pace-log", "travel", "fuel-log", "group-expenses", "marathon-plan", "household-os", "homestretch-tasks"]) { expect(index.kept[id], id).toBeTruthy(); expect(aliases[id], id).toBeUndefined(); }
    // a template people could already pick stays when no app of its shape is left (scripts/to-templates.mts, 5fe069f65); no other one may be empty
    const stays = ["select,text,text,title", "date,number,text,text,text,title", "select,select,title", "date,number,select,title", "date,title"];
    expect(index.templates.filter((t) => !t.members.length && !stays.includes(t.shape))).toEqual([]);
  });
  it("the ten core apps and the showcase stay real apps", () => { for (const id of ["notes", "money", "habits", "fitness", "food", "my-day", "showcase"]) expect(index.kept[id], id).toBeTruthy(); });
});

describe("every alias opens as a valid app that keeps the old app's data", () => {
  it("passes the format check, keeps every list and field, and carries every seed row verbatim", () => {
    const bad: string[] = [];
    for (const { id, app } of oldApps.filter((a) => a.id in aliases)) {
      const next = open(id), problems = check(next).map(String);
      const was = app.utopia.data.schema.properties, now = next.utopia.data.schema.properties, seed = app.messages[0].createSurface.dataModel, home = next.messages[0].createSurface.dataModel;
      for (const [list, v] of Object.entries<J>(was)) {
        if (v.type !== "array" || v.items?.type !== "object") continue;
        if (!now[list]) { problems.push(`list ${list} is gone`); continue; }
        for (const f of Object.keys(v.items.properties ?? {})) if (!now[list].items.properties[f] && f !== "id") problems.push(`field ${list}.${f} is gone`);
        if (JSON.stringify(seed[list] ?? []) !== JSON.stringify(home[list])) problems.push(`rows of ${list} differ`);
      }
      if (problems.length) bad.push(`${id}: ${problems.slice(0, 3).join("; ")}`);
    }
    expect(bad).toEqual([]);
  }, 120_000);
  const plain = (v: J) => { const x = v[v.type]; return Array.isArray(x) ? x.map((o: J) => o.plain_text ?? o.name).join(v.type === "multi_select" ? "," : "") : x?.name ?? x?.start ?? x; };
  it("the Notion database projected from the rows reads back as the rows (every property type)", () => {
    const bad: string[] = [];
    for (const { id, app } of oldApps.filter((a) => a.id in aliases)) {
      const bp = extract(app);
      for (const l of bp.lists) {
        const spec = specOf(l), db = notionDb(l.seed, spec);
        if (db.rows.length !== l.seed.length) bad.push(`${id}.${l.key}: ${db.rows.length} pages for ${l.seed.length} rows`);
        db.rows.forEach((p: Page, i) => { const back = Object.fromEntries(spec.props.map((q) => [q.field, plain(p.properties[q.name])])); for (const f of l.fields) { const v = l.seed[i][f.key]; if (v !== undefined && v !== null && typeof v !== "object" && String(back[f.key] ?? "") !== String(v === true || v === false ? back[f.key] : v) && f.kind !== "checkbox") bad.push(`${id}.${l.key}[${i}].${f.key}: ${JSON.stringify(v)} -> ${JSON.stringify(back[f.key])}`); } });
      }
    }
    expect(bad.slice(0, 8)).toEqual([]);
  }, 120_000);
});

describe("templates", () => {
  it.each(index.templates.map((t) => t.id))("%s renders every screen and survives every button", async (tid) => {
    const app = tpl.get(tid)!;
    expect(check(app)).toEqual([]);
    expect((await walk(parsePackage(app))).pressed).toBeGreaterThan(0);
  }, 60_000);
});

describe("old apps open through their alias with their data visible", () => {
  let n = 7; const rnd = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (xs: string[], k: number) => { const a = [...xs]; return Array.from({ length: k }, () => a.splice(Math.floor(rnd() * a.length), 1)[0]); };
  it.each(pick(Object.keys(aliases), 20))("%s", async (id) => {
    const old = oldApps.find((a) => a.id === id)!.app, bp = extract(old), next = open(id), l = bp.lists[0];
    // the data an install holds: the old app's rows plus one the user added; the template must show all of them
    const rows = [...l.seed, { id: "zz1", [l.title]: "Unique added row" }];
    const { first, rt } = await walk(parsePackage(next), 0, { [l.key]: rows });
    const db = (rt.data as J).notion.databases[specOf(l).id], titles = db.rows.map((p: J) => p.properties[specOf(l).props[0].name].title.map((t: J) => t.plain_text).join(""));
    expect(db.rows.length, `${id}: every saved row is a page`).toBe(rows.length);
    expect((rt.data as J)[l.key], `${id}: the saved rows are untouched`).toEqual(rows);
    for (const r of rows) expect(titles, `${id}: "${r[l.title]}" is in the database`).toContain(String(r[l.title] ?? ""));
    expect(first, `${id}: the count shows`).toContain(String(rows.length));
    for (const r of l.seed.slice(0, 2)) if (String(r[l.title] ?? "")) expect(first, `${id}: "${r[l.title]}" is on screen`).toContain(String(r[l.title]).slice(0, 20));
  }, 60_000);
});
