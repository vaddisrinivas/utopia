// Contract amendments (lane CA): each schema/type change is backed by the code that already implements it.
import { Ajv2020 } from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WHERE_OPS, type Where } from "../spec/v3/storage";
import { tinybaseAdapter } from "../packages/sync/storage";

const load = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const app3 = load("spec/v3/app.schema.json");
const ajv = () => new Ajv2020({ allErrors: true, strict: false });
const ok = (schema: object, v: unknown) => { const f = ajv().compile(schema); return f(v); };
const machine = (retry: unknown) => ({ logic: { m: { initial: "a", states: { a: { invoke: { src: "go", retry } } } } } });

describe("amend 1: invoke.retry (ADR 0067)", () => {
  it("accepts { max, delayMs, factor } and refuses a bad one", () => {
    expect(ok(app3, machine({ max: 3, delayMs: 200, factor: 2 }))).toBe(true);
    expect(ok(app3, machine({ max: 0 }))).toBe(true);
    expect(ok(app3, machine({ delayMs: 5 }))).toBe(false);
    expect(ok(app3, machine({ max: -1 }))).toBe(false);
    expect(ok(app3, machine({ max: 1, extra: 1 }))).toBe(false);
  });
});


describe("amend 2: storage contract (ADR 0066)", () => {
  it("Where operators are the ones the backends implement; Adapter has setSchema and join", async () => {
    expect([...WHERE_OPS]).toEqual(["$lt", "$lte", "$gt", "$gte", "$in", "$prefix"]);
    const a = tinybaseAdapter();
    await a.setSchema({ version: 1, relations: [], indexes: [] });
    for (const [id, n] of [["a1", 1], ["a2", 2], ["b1", 3]] as const) await a.put("c", { id, n });
    const ids = async (where: Where) => (await a.query("c", { where, orderBy: [{ field: "id", dir: "asc" }] })).rows.map((r) => r.id);
    expect(await ids({ n: { $lt: 3 } })).toEqual(["a1", "a2"]);
    expect(await ids({ n: { $gte: 2 } })).toEqual(["a2", "b1"]);
    expect(await ids({ id: { $prefix: "a" } })).toEqual(["a1", "a2"]);
    expect(await ids({ id: { $in: ["b1"] } })).toEqual(["b1"]);
    expect(typeof a.join).toBe("function");
  });
});

describe("amend 3: contributes.slots / fills (ADR 0067)", () => {
  const v1 = load("packages/spec/utopia-v1.schema.json");
  const contributes = (c: unknown) => ok({ ...v1.$defs.utopia.properties.contributes, $defs: v1.$defs }, c);
  it("schema agrees with contributesProblems", async () => {
    const { contributesProblems } = await import("../packages/runtime/contributes");
    const { FIELD_TYPES } = await import("../packages/runtime/package");
    const cases: unknown[] = [
      { slots: { cards: { label: "Cards", fields: { title: "text" }, max: 5 } }, fills: { "notes.cards": [{ title: "x" }] } },
      { slots: { Bad: { fields: { title: "text" } } } },
      { slots: { cards: { fields: { title: "nope" } } } },
      { fills: { "bad key": [{}] } },
      { fills: { "notes.cards": "x" } },
    ];
    for (const c of cases) expect(contributes(c)).toBe(contributesProblems(c, [], [], FIELD_TYPES).length === 0);
    expect(cases.map(contributes)).toEqual([true, false, false, false, false]);
  });
});

describe("amend 4: migration steps schema (ADR 0066)", () => {
  const mig = load("spec/v3/migration.schema.json");
  const steps = [
    { do: "rename", from: "/a", to: "/b" }, { do: "move", from: "/x/*/a", to: "/x/*/b" }, { do: "default", path: "/n", value: 0 },
    { do: "split", from: "/name", to: ["/first", "/last"], by: " " }, { do: "fn", name: "upgrade", args: { k: 1 } },
  ];
  it("accepts every Step the migrator runs, refuses the rest, and the data schema can reference it", async () => {
    const { applyStep } = await import("../packages/spec/src/migrate");
    expect(ok(mig, { "2": steps })).toBe(true);
    for (const bad of [{ do: "drop", path: "/a" }, { do: "rename", from: "a", to: "/b" }, { do: "split", from: "/a", to: ["/b"] }, { do: "rename", from: "/a" }]) expect(ok(mig, { "2": [bad] })).toBe(false);
    expect(ok(mig, { "0": [] })).toBe(false);
    expect(applyStep({ a: 1 }, { do: "rename", from: "/a", to: "/b" })).toEqual({ b: 1 });
    const { Schema } = await import("../spec/v3/storage");
    expect(Schema.safeParse({ version: 2, migrations: { "2": steps } }).success).toBe(true);
    expect(Schema.safeParse({ version: 2, migrations: { "2": [{ do: "drop" }] } }).success).toBe(false);
  });
  it("resolves as a $ref from another schema", () => {
    const a = ajv(); a.addSchema(mig);
    const f = a.compile({ type: "object", properties: { migrations: { $ref: mig.$id } } });
    expect(f({ migrations: { "2": steps } })).toBe(true);
    expect(f({ migrations: { "2": [{ do: "nope" }] } })).toBe(false);
  });
});

describe("amend 5: uses accepts tool ids (ADR 0065)", () => {
  const v1 = load("packages/spec/utopia-v1.schema.json");
  const uses = (u: unknown) => ok({ ...v1.$defs.utopia.properties.uses, $defs: v1.$defs }, u);
  it("a tool id without a slash passes the schema and junk does not", async () => {
    expect(uses(["food/meals", "pdf.merge", "bold-text-generator"])).toBe(true);
    expect(uses(["Bad Id"])).toBe(false);
    expect(uses(["food/"])).toBe(false);
    expect(uses(["pdf."])).toBe(false);
    const list: { id: string }[] = (await import("../packages/tools/list.json")).default;
    expect(list.some((t) => t.id === "pdf.from-markdown")).toBe(true);
  });
});

describe("amend 6: Notion extras on spec 3 components (ADR 0073)", () => {
  const comp = (extra: object) => ({ components: { P: { kind: "declarative", tree: [{ id: "root", component: "Text", ...extra }] } } });
  it("a component may carry notion, childrenIn and variant; the catalog id is on the contracts site", async () => {
    expect(ok(app3, comp({ notion: { type: "paragraph" }, childrenIn: "payload", variant: "heading_1" }))).toBe(true);
    expect(ok(app3, comp({ childrenIn: "elsewhere" }))).toBe(false);
    expect(ok(app3, comp({ notion: "x" }))).toBe(false);
    const { NOTION_CATALOG_ID } = await import("../packages/blocks/notionCatalog");
    expect(NOTION_CATALOG_ID).toBe("https://apps.thetechcruise.com/contracts/a2ui/notion/v1/catalog.json");
    expect(readFileSync("docs/decisions/0073-notion-a2ui.md", "utf8")).toContain(NOTION_CATALOG_ID);
  });
});

describe("CA2 amendments (ADR 0073, ADR 0074, ADR 0065)", async () => {
  const { check, CATEGORIES } = await import("../packages/runtime/package");
  const { NOTION_CATALOG_ID } = await import("../packages/blocks/notionCatalog");
  const base = (over: Record<string, unknown> = {}, catalogId = "https://utopia.dev/catalog/v1", component = "Column") => ({
    spec: "2", name: "T", description: "t",
    utopia: { v: 1, id: "t", icon: "x", color: "#000000", category: "Tools", ...over },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId } }, { version: "1.0", updateComponents: { surfaceId: "home", components: [{ id: "root", component, ...(component === "TableView" ? { database: { path: "/notes" } } : { children: [] }) }] } }],
  });
  const v1 = load("packages/spec/utopia-v1.schema.json");
  it("1: notion views pass check() on the notion catalog, or when wanted; an old app still does", () => {
    expect(check(base({}, NOTION_CATALOG_ID, "TableView"))).toEqual([]);
    expect(check(base({ wants: ["component:TableView"] }, "https://utopia.dev/catalog/v1", "TableView"))).toEqual([]);
    expect(check(base({}, "https://utopia.dev/catalog/v1", "TableView")).length).toBeGreaterThan(0);
    expect(check(base({}, "https://example.com/other", "Column")).join()).toMatch(/catalogId/);
    expect(check(base())).toEqual([]);
  });
  it("2: x-notion-type on a field is accepted", () => {
    const schema = { type: "object", properties: { notes: { type: "array", items: { type: "object", properties: { name: { type: "string", "x-notion-type": "title" } } } } } };
    expect(check(base({ data: { schema } }))).toEqual([]);
    const g = load("contracts/goldens/app.file/2.3.0/notion-workspace.json");
    expect(check(g)).toEqual([]);
  });
  it("3 + 4: Workspace category; watch and tv devices", () => {
    expect(CATEGORIES).toContain("Workspace");
    expect(ok({ ...v1.$defs.utopia.properties.category, $defs: v1.$defs }, "Workspace")).toBe(true);
    expect(check(base({ category: "Workspace", targets: { devices: ["watch", "tv"], bestOn: ["watch"] } }))).toEqual([]);
    expect(ok({ ...v1.$defs.utopia.properties.targets, $defs: v1.$defs }, { devices: ["watch", "tv"] })).toBe(true);
    expect(ok({ ...v1.$defs.utopia.properties.targets, $defs: v1.$defs }, { devices: ["toaster"] })).toBe(false);
  });
  it("5: data.delete removes a row through the one door", async () => {
    const { CORE_CAPABILITIES } = await import("../spec/v3/capability");
    expect(CORE_CAPABILITIES["data.delete"].safeParse({ app: "notes", collection: "n", id: "1" }).success).toBe(true);
    expect(CORE_CAPABILITIES["data.delete"].safeParse({ app: "notes", collection: "n" }).success).toBe(false);
  });
  it("6: drag.collection / drag.remove and Embed app / view are in the reference text", () => {
    const t = readFileSync("docs/reference/components.md", "utf8");
    expect(t).toMatch(/drag\.collection/); expect(t).toMatch(/drag\.remove/); expect(t).toMatch(/ith `app`/); expect(t).toMatch(/`view`/);
  });
});

describe("CA2: image anchor width (metres)", () => {
  const scene = load("spec/v3/scene.schema.json");
  const a = (anchor: object) => ok(scene, { version: 1, mode: "ar", entities: [], anchors: [anchor] });
  it("is optional, positive, and a number", () => {
    expect(a({ id: "m", kind: "image", image: "poster" })).toBe(true);
    expect(a({ id: "m", kind: "image", image: "poster", width: 0.21 })).toBe(true);
    expect(a({ id: "m", kind: "image", image: "poster", width: 0 })).toBe(false);
    expect(a({ id: "m", kind: "image", image: "poster", width: "1" })).toBe(false);
  });
});
