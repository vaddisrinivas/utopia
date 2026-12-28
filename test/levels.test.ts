// LV (ADR 0078): every UI piece and action comes at several heights, each a YAML shorthand for the one below.
// Acceptance: each level expands to the next and finally to a valid spec 2 app; the short examples and Workspace templates expand exactly as before the levels;
// `long:` drops a level; errors name the level and the path (utopia-check and the language server); docs/reference/levels.md is generated and current.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { actionLevel, actionOnce, expandActions, expandApp, expandOnce, expandUI, flowsOf, LEVELS, levelOf, stepOps } from "@utopia/blocks/levels";
import { fullApp } from "@utopia/blocks/shortForm";
import { parseText } from "@utopia/blocks/yaml";
import { check, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { diagnostics, open } from "@utopia/tools/lsp";
// @ts-expect-error tsx-only script paths (.mts imports)
import { docs, ACTION_LEVELS } from "../scripts/levels.mts";
// @ts-expect-error tsx-only script path
import { golden } from "../scripts/levels-golden.mts";

type J = Record<string, any>;
const CATALOG = "https://utopia.dev/catalog/v1";
const maxLevel = (cs: J[]) => Math.max(0, ...cs.map(levelOf));

/** A small app written at the top levels: pages for its screens, an automation among its actions. */
const leveled = (): J => ({
  $schema: "https://apps.thetechcruise.com/contracts/app.file/v2.schema.json", spec: "2", name: "Fees", description: "Tuition fees",
  utopia: {
    id: "fees-lv", icon: "view-list", color: "#5c6bc0", category: "Tools", permissions: { grants: ["notify"] },
    data: { schema: { type: "object", properties: { fees: { type: "array", items: { type: "object", properties: { name: { type: "string" }, paid: { type: "boolean" } } } }, log: { type: "array", items: { type: "object", properties: { at: { type: "string" }, text: { type: "string" } } } } } } },
    actions: {
      clear_fee: { use: "Action", steps: [{ remove: { from: "/fees", id: "/ui/edit" } }, { toast: "Removed" }], undo: true },
      open_wizard: [{ open: "wizard" }],
      settle: { use: "Flow", actions: ["clear_fee"], notify: "Settled", log: true },
    },
    automations: { monthly: { trigger: { when: "time", every: "month", at: "09:00" }, flow: { actions: ["settle"] }, budget: { runsPerHour: 1 } } },
  },
  messages: [
    { version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG, dataModel: { fees: [], log: [], ui: { edit: "" }, draft: { name: "" } }, components: [
      { use: "EditorPage", title: "Fees", fields: [{ id: "f_name", label: "Pupil", path: "/draft/name", required: true, help: "Full name" }], save: { id: "save", label: "Save", event: "open_wizard", variant: "primary" }, extra: [{ id: "clr", label: "Clear", event: "clear_fee" }, { id: "undo", label: "Undo", event: "undo_clear_fee" }, { id: "set", label: "Settle", event: "settle" }], cancel: { id: "cancel", label: "Cancel", event: "open_wizard", variant: "borderless" } },
    ] } },
    { version: "1.0", createSurface: { surfaceId: "wizard", catalogId: CATALOG, dataModel: {}, components: [
      { use: "Wizard", title: "Set up", done: { label: "Finish", event: "open_wizard" }, steps: [{ title: "You", fields: [{ label: "Name", path: "/draft/name" }] }, { title: "Shop", fields: [{ label: "Shop", kind: "select", options: ["A", "B"], path: "/draft/shop" }] }] },
    ] } },
  ],
});

describe("UI levels expand one level at a time to catalog components", () => {
  it("1-4 each have a node, an example, and a doc line", () => {
    for (const lv of [1, 2, 3, 4]) expect(Object.values(LEVELS).filter((l) => l.level === lv).length, `level ${lv}`).toBeGreaterThanOrEqual(5);
    expect(Object.keys(LEVELS).filter((k) => ["Card", "Chip", "Button", "Badge", "Divider", "Section", "Field", "Stat", "ListItem", "EmptyState", "Toolbar", "Form", "List", "Table", "Board", "Calendar", "ChartPanel", "Detail", "Gallery", "ListPage", "DetailPage", "EditorPage", "Dashboard", "SettingsPage", "Wizard"].includes(k))).toHaveLength(25);
  });
  for (const [name, l] of Object.entries(LEVELS)) {
    it(`${name} (level ${l.level}) expands one level down, then to catalog components only`, () => {
      const one = expandOnce([l.example]);
      expect(maxLevel(one), "strictly lower after one step").toBeLessThan(l.level);
      const all = expandUI([l.example]);
      expect(all.length).toBeGreaterThan(0);
      for (const c of all) { expect(c.use, JSON.stringify(c)).toBeUndefined(); expect(typeof c.component).toBe("string"); expect(typeof c.id).toBe("string"); }
      expect(new Set(all.map((c) => c.id)).size, "ids are unique").toBe(all.length);
    });
  }
  it("a page is one step per level: 4 -> 3 -> 2 -> 1 -> 0", () => {
    let cs: J[] = [LEVELS.Dashboard.example];
    const seen: number[] = [];
    while (maxLevel(cs) > 0) { seen.push(maxLevel(cs)); cs = expandOnce(cs); }
    expect(seen).toEqual([4, 3, 2, 1]);
  });
  it("long: drops one level (an array replaces the expansion, a map is merged onto the first component)", () => {
    const b = { ...LEVELS.Button.example, long: { variant: "danger", icon: "delete" } };
    expect(expandUI([b])[0]).toMatchObject({ component: "Button", variant: "danger", icon: "delete" });
    const hand = [{ id: "b", component: "Button", child: "b_t", action: { event: { name: "x" } } }, { id: "b_t", component: "Text", text: "By hand" }];
    expect(expandUI([{ ...LEVELS.Button.example, long: hand }])).toEqual(hand);
  });
  it("fields: a required text field has its check; help wraps it", () => {
    const [col, input, help] = expandUI([{ use: "Field", id: "n", label: "Name", path: "/draft/n", required: true, help: "Full name" }]);
    expect(col).toMatchObject({ component: "Column", children: ["n_i", "n_h"] });
    expect(input["@checks"]).toHaveLength(1);
    expect(help.text).toBe("Full name");
  });
});

describe("action levels expand one level at a time to ops", () => {
  it("steps are verbs; ops pass through; a step has exactly one verb", () => {
    expect(stepOps([{ set: { "/a": 1 } }, { op: "toast", message: "x" }, { open: "home" }])).toEqual([{ op: "add", path: "/a", value: 1 }, { op: "toast", message: "x" }, { op: "go", screen: "home" }]);
    expect(() => stepOps([{ set: {}, toast: "x" }], ["actions", "a"])).toThrow(/actions\.a\.0: level 1 \(Step\)/);
  });
  it("an Action confirms when it removes something, and undoes by snapshot", () => {
    const o = actionOnce("clear", { use: "Action", steps: [{ remove: { from: "/fees", id: "/x" } }], undo: true });
    expect(Object.keys(o.actions)).toEqual(["clear", "undo_clear"]);
    expect((o.actions.clear as J[])[0]).toMatchObject({ op: "if", when: { "@call": "eq", args: { a: { "@path": "/ui/ok_clear" }, b: "/x" } } });
    expect(o.ui).toMatchObject({ ok_clear: false });
    const quiet = actionOnce("add", { use: "Action", steps: [{ toast: "x" }] });
    expect(stepOps(quiet.actions.add as J[])[0]).toEqual({ op: "toast", message: "x" });
  });
  /** The levelled app, running, with two fees and Remove taking the row it is pressed on. */
  const running = () => {
    const app = leveled();
    app.utopia.actions.clear_fee.steps[0].remove.id = { "@path": "/$event/id" };
    const rt = new AppRuntime(parsePackage(expandApp(app)), { fees: [{ id: "a", name: "A" }, { id: "b", name: "B" }] } as never, { toast: () => undefined });
    return { rt, ids: () => (rt.read("/fees") as J[]).map((r) => r.id), press: (name: string, id = "") => rt.onAction({ action: { name, context: { id } } } as never) };
  };
  it("a yes to removing one row is not a yes to another", async () => {
    const { ids, press } = running();
    await press("clear_fee", "a"); await press("clear_fee", "b");
    expect(ids()).toEqual(["a", "b"]);
    await press("clear_fee", "b");
    expect(ids()).toEqual(["a"]);
    await press("undo_clear_fee");
    expect(ids()).toEqual(["a", "b"]);
  });
  it("Undo before anything was done leaves the list alone", async () => {
    const { ids, press } = running();
    await press("undo_clear_fee"); await press("clear_fee", "a"); await press("undo_clear_fee");
    expect(ids()).toEqual(["a", "b"]);
  });
  it("many plain actions beside a levelled one do not count as nesting", () => {
    expect(Object.keys(expandActions({ x: [{ toast: "x" }], ...Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`p${i}`, [{ op: "toast", message: "p" }]])) }).actions)).toHaveLength(251);
  });
  it("Automation -> Flow -> Action -> Step -> ops, one level at a time", () => {
    const def = { use: "Automation", trigger: { when: "time", every: "day", at: "08:00" }, flow: { actions: [{ steps: [{ toast: "hi" }] }], notify: "done" }, budget: { runsPerHour: 2 } };
    expect(actionLevel(def)).toBe(4);
    const a = actionOnce("daily", def);
    expect(actionLevel((a.actions as J).daily)).toBe(3);
    expect(a.schedule).toEqual([{ run: "daily", every: "day", at: "08:00" }]);
    expect(a.flows![0]).toMatchObject({ id: "daily", when: "time", run: "app/daily", max: 2, from: "levels" }); // waits for the person's review
    const f = actionOnce("daily", (a.actions as J).daily);
    expect(actionLevel((f.actions as J).daily)).toBe(2);
    expect(actionLevel((f.actions as J).daily_1)).toBe(2);
    const x = actionOnce("daily", (f.actions as J).daily);
    expect(actionLevel((x.actions as J).daily)).toBe(1);
    expect(actionLevel(stepOps((x.actions as J).daily as never[]))).toBe(0);
    const all = expandActions({ daily: def });
    for (const ops of Object.values(all.actions)) expect(actionLevel(ops)).toBe(0);
    expect(JSON.stringify(all.actions)).toContain('"name":"notify"');
  });
  it("approval: false lets the rule run without review", () => {
    expect(actionOnce("a", { use: "Automation", trigger: { when: "battery", below: 20 }, action: "x", approval: false }).flows![0].from).toBeUndefined();
  });
  it("every documented action example expands to ops", () => {
    for (const a of ACTION_LEVELS) for (const ops of Object.values(expandActions(a.example).actions)) expect(actionLevel(ops), a.name).toBe(0);
  });
});

describe("a whole app written at the top levels is a valid spec 2 app", () => {
  it("expandApp -> check() clean -> parsePackage", () => {
    const app = expandApp(leveled());
    expect(JSON.stringify(app)).not.toContain('"use"');
    expect(check(app)).toEqual([]);
    expect(() => parsePackage(app)).not.toThrow();
    expect(app.utopia.schedule).toEqual([{ run: "monthly", every: "month", at: "09:00" }]);
    expect(app.utopia.automations).toBeUndefined();
    expect(Object.keys(app.utopia.actions).sort()).toEqual(["clear_fee", "monthly", "open_wizard", "settle", "undo_clear_fee"].sort());
    expect(flowsOf(leveled())[0]).toMatchObject({ id: "monthly", run: "fees-lv/monthly", max: 1, from: "levels" });
  });
  it("fullApp (what every reader calls) expands it, and leaves an ordinary app alone", () => {
    expect(JSON.stringify(fullApp(leveled()))).not.toContain('"use"');
    const plain = JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8"));
    expect(fullApp(plain)).toBe(plain);
  });
});

describe("round trip: the short examples and Workspace templates expand exactly as before the levels", () => {
  const was: Record<string, string> = JSON.parse(readFileSync("test/golden/levels.json", "utf8"));
  it("every hash is unchanged (components compared by id)", () => {
    const now = golden();
    expect(Object.keys(now).length).toBeGreaterThan(70);
    expect(Object.keys(now).filter((k) => k.startsWith("short/"))).toHaveLength(readdirSync("templates/short").length);
    expect(now).toEqual(was);
  });
});

describe("errors name the level and the path", () => {
  it("unknown node, missing prop: level, node and path", () => {
    expect(() => expandUI([{ id: "a", component: "Text", text: "x" }, { use: "Nope", id: "n" }], ["messages", 0, "createSurface", "components"])).toThrow(/messages\.0\.createSurface\.components\.1: unknown level node "Nope"/);
    expect(() => expandUI([{ use: "ListPage", id: "root" }], ["messages", 0])).toThrow(/messages\.0\.0: level 4 \(Page\) ListPage "root": ListPage needs title/);
    expect(() => expandUI([{ use: "Field", id: "f", label: "L" }])).toThrow(/level 2 \(Piece\) Field "f": Field needs path/);
  });
  it("utopia-check and the language server say the level on the node's line", async () => {
    const text = `name: Bad\nspec: "2"\nutopia:\n  id: bad-lv\nmessages:\n  - version: "1.0"\n    createSurface:\n      surfaceId: home\n      catalogId: ${CATALOG}\n      components:\n        - use: Dashboard\n          id: root\n`;
    const line = text.split("\n").findIndex((l) => l.includes("use: Dashboard"));
    const d = await diagnostics(open(text, "file:///t.utopia.yaml"));
    expect(d[0].message).toMatch(/level 4 \(Page\) Dashboard "root": Dashboard needs title/);
    expect(d[0].range.start.line).toBe(line);
    const f = join(mkdtempSync(join(tmpdir(), "lv-")), "t.utopia.yaml");
    writeFileSync(f, text);
    const out = spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", f], { encoding: "utf8" }).stdout;
    expect(out).toContain(`t.utopia.yaml:${line + 1}:`);
    expect(out).toMatch(/level 4 \(Page\) Dashboard/);
  }, 60_000);
  it("an action's error names its level", () => {
    expect(() => expandActions({ x: { use: "Automation", flow: "y" } }, ["utopia", "actions"])).toThrow(/utopia\.actions\.x: level 4 \(Automation\) action "x": Automation needs trigger/);
  });
});

describe("docs/reference/levels.md", () => {
  it("is generated from the code and current", () => {
    expect(readFileSync("docs/reference/levels.md", "utf8")).toBe(docs());
    for (const lv of [1, 2, 3, 4]) expect(docs()).toContain(`### Level ${lv}:`);
  });
  it("parses as YAML examples", () => { for (const [, l] of Object.entries(LEVELS)) expect(parseText(JSON.stringify(l.example))).toEqual(JSON.parse(JSON.stringify(l.example))); });
});
