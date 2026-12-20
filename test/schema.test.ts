// @isolate: reads module-level state other files change when files share a worker (the key ring; natives other tests register; globalThis.location), so it gets its own module graph (vitest.config.mts DIRTY)
// The schemas stay in step with check() and lint(): every app (spec 2) passes the v2 schema and check(), the schema's lists are the code's
// (packages/spec/utopia-v1.schema.json holds the shared definitions the v2 parts point at), and files check() refuses for their shape the schema refuses too.
import { catalogV2 } from "../scripts/lib/catalog";
import { v1to2 } from "../packages/spec/src/v1to2";
import { validatorV2 } from "../packages/spec/src/validate";
import { Ajv2020 } from "ajv/dist/2020.js";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import toolList from "../packages/tools/list.json";
import { registerTools } from "../packages/ai/toolhost";
import { CONNECTORS } from "./fixtures/connectors";
import { CATEGORIES, EVERY, FIELD_TYPES, KEYS, NATIVE, OPS, PERMISSIONS, ROLES, DATA_OPS, check } from "../packages/runtime/package";

type S = Record<string, any>;
registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => toolList as never }); // like utopia-check: `uses` may name a tool
const schema: S = JSON.parse(readFileSync("packages/spec/utopia-v1.schema.json", "utf8"));

const ajv = new Ajv2020({ allErrors: true, strict: false });
const errors = (s: S, v: unknown): string[] => { const f = ajv.compile(s === schema ? s : { ...s, $defs: schema.$defs }); return f(v) ? [] : (f.errors ?? []).map((e: { instancePath: string; message?: string }) => `${e.instancePath}: ${e.message}`); };
const validV2 = validatorV2();
const two = (p: unknown) => v1to2(p as S); // the fixtures below are written in the runtime's own shape
const defs = schema.$defs, u = defs.utopia.properties;

const water = () => ({
  name: "Water", description: "Glasses today.",
  utopia: { v: 1, id: "water", permissions: [] as string[], actions: { drink: [{ inc: "/glasses", by: 1 }, { native: "haptic" }] } } as S,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { glasses: 0 }, components: [
    { id: "root", component: "Button", child: "t", action: { event: { name: "drink" } } }, { id: "t", component: "Text", text: "Drink" },
  ] } }],
});

describe("the app schemas", () => {
  it("every app in apps/ passes the v2 schema and check()", () => {
    const all = catalogV2();
    expect(all.length).toBeGreaterThan(100);
    for (const p of all) {
      expect([...validV2(p), ...check(p)], p.utopia.id).toEqual([]);
    }
  });

  it("lists exactly the keys, ops, natives and enums the code knows", () => {
    expect(Object.keys(u).sort()).toEqual([...KEYS.utopia].sort());
    expect(Object.keys(u.schedule.items.properties).sort()).toEqual([...KEYS.schedule].sort());
    expect(Object.keys(defs.op.$defs).sort()).toEqual([...OPS].sort());
    for (const k of OPS) expect(Object.keys(defs.op.$defs[k].properties).filter((p) => p !== k).sort(), k).toEqual([...KEYS[k]].sort());
    expect(defs.op.anyOf.map((r: S) => r.$ref.split("/").pop())).toEqual([...OPS]);
    expect(defs.dataOps.items.anyOf.map((r: S) => r.$ref.split("/").pop())).toEqual([...DATA_OPS]);
    expect(defs.op.$defs.native.properties.native.enum).toEqual(Object.keys(NATIVE));
    expect(defs.permission.enum).toEqual([...PERMISSIONS]);
    expect(u.category.enum).toEqual([...CATEGORIES]);
    expect(u.schedule.items.properties.every.enum).toEqual([...EVERY]);
    expect(u.lists.additionalProperties.additionalProperties.enum).toEqual([...FIELD_TYPES]);
    expect(Object.keys(u.accepts.additionalProperties.properties)).toEqual([...ROLES]);
  });

  it("takes connectors: built-in ids and an app's own, and every built-in connector", () => {
    for (const c of Object.values(CONNECTORS)) expect(errors(defs.connector, c), c.id).toEqual([]);
    const p = water();
    p.utopia.permissions = ["web"];
    p.utopia.connectors = ["notion", { id: "todo", name: "Todo", base: "https://todo.example.com/api", auth: { type: "header", name: "X-Key" }, ops: { list: { path: "/items" } } }];
    expect([...validV2(two(p)), ...check(two(p))]).toEqual([]);
  });

  it("refuses what check() refuses for its shape", () => {
    const NOT_IN_SCHEMA: string[] = ["host without web", "connector without web"]; // cross-key rules: check() alone enforces them
    const bad: [string, (p: ReturnType<typeof water>) => void][] = [
      ["no name", (p) => void ((p as S).name = "")],
      ["no messages", (p) => void (p.messages = [])],
      ["bad id", (p) => void (p.utopia.id = "Water App")],
      ["unknown permission", (p) => void (p.utopia.permissions = ["teleport"])],
      ["bad host", (p) => void Object.assign(p.utopia, { permissions: ["web"], hosts: ["https://x.org"] })],
      ["host without web", (p) => void (p.utopia.hosts = ["openlibrary.org"])],
      ["connectors not a list", (p) => void Object.assign(p.utopia, { permissions: ["web"], connectors: "notion" })],
      ["connector without web", (p) => void (p.utopia.connectors = ["notion"])],
      ["connector with http base", (p) => void Object.assign(p.utopia, { permissions: ["web"], connectors: [{ id: "x", name: "X", base: "http://x.org", auth: { type: "none" }, ops: { a: { path: "/a" } } }] })],
      ["connector header auth without name", (p) => void Object.assign(p.utopia, { permissions: ["web"], connectors: [{ id: "x", name: "X", base: "https://x.org", auth: { type: "header" }, ops: { a: { path: "/a" } } }] })],
      ["connector without ops", (p) => void Object.assign(p.utopia, { permissions: ["web"], connectors: [{ id: "x", name: "X", base: "https://x.org", auth: { type: "none" }, ops: {} }] })],
      ["unknown op", (p) => void (p.utopia.actions.drink = [{ jump: "/glasses" }])],
      ["unknown native", (p) => void (p.utopia.actions.drink = [{ native: "teleport" }])],
      ["set to a non-path", (p) => void (p.utopia.actions.drink = [{ set: "glasses", to: 1 }])],
      ["each without do", (p) => void (p.utopia.actions.drink = [{ each: { "@path": "/glasses" } }])],
      ["action named go", (p) => void (p.utopia.actions = { go: [{ toast: "x" }], drink: [{ toast: "y" }] })],
    ];
    for (const [why, edit] of bad) {
      const p = water();
      edit(p);
      expect(check(two(p)).length, why).toBeGreaterThan(0);
      if (!NOT_IN_SCHEMA.includes(why)) expect(validV2(two(p)).length, why).toBeGreaterThan(0);
    }
    expect([...validV2(two(water())), ...check(two(water()))]).toEqual([]);
    expect(check(water(), false, false)).toEqual(["This app is an old format (spec 1): get it again from Discover"]);
  });

  it("utopia-check prints check() and lint() and fails on errors", () => {
    const run = (f: string) => { try { return { out: execFileSync("npx", ["tsx", "packages/spec/bin/utopia-check.mts", f], { encoding: "utf8" }), code: 0 }; } catch (e) { return { out: String((e as S).stdout), code: (e as S).status }; } };
    const ok = run(`apps/${readdirSync("apps").find((f) => f.endsWith(".utopia.json"))}`);
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/: ok/);
    const bad = run("package.json");
    expect(bad.code).toBe(1);
    expect(bad.out).toMatch(/error: This app is an old format/);
  }, 30_000);

  it("the first-app guide's app passes check() and the schema", () => {
    const app = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(readFileSync("docs/guide/first-app.md", "utf8"))![1]);
    expect([...validV2(app), ...check(app)]).toEqual([]);
  });
});
