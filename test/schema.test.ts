// spec/utopia-v1.schema.json stays in step with check() and lint(): every app passes both, the schema's lists are the code's,
// and files check() refuses for their shape the schema refuses too.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { CONNECTORS } from "../packages/connectors";
import { CATEGORIES, EVERY, FIELD_TYPES, KEYS, NATIVE, OPS, PERMISSIONS, ROLES, DATA_OPS, check } from "../src/utopia/package";

type S = Record<string, any>;
const schema: S = JSON.parse(readFileSync("spec/utopia-v1.schema.json", "utf8"));

/** A small JSON Schema (2020-12) validator for the keywords the schema uses; an unknown keyword fails, so the schema can't drift past it. */
const NOTES = ["$schema", "$id", "$defs", "title", "description"];
const isObj = (v: unknown): v is S => !!v && typeof v === "object" && !Array.isArray(v);
const typeOk = (t: string, v: unknown) => (t === "integer" ? Number.isInteger(v) : t === "array" ? Array.isArray(v) : t === "object" ? isObj(v) : typeof v === t);
function errors(s: S, v: unknown, at = ""): string[] {
  const out: string[] = [], has = (k: string) => k in s;
  for (const k of Object.keys(s)) {
    if (NOTES.includes(k)) continue;
    const x = s[k];
    const bad = ((): boolean | string[] => {
      switch (k) {
        case "$ref": return errors(x.slice(2).split("/").reduce((o: S, p: string) => o[p], schema), v, at);
        case "type": return !typeOk(x, v);
        case "const": return JSON.stringify(v) !== JSON.stringify(x);
        case "enum": return !x.some((e: unknown) => JSON.stringify(e) === JSON.stringify(v));
        case "pattern": return typeof v === "string" && !new RegExp(x).test(v);
        case "minLength": return typeof v === "string" && v.length < x;
        case "minimum": return typeof v === "number" && v < x;
        case "minItems": return Array.isArray(v) && v.length < x;
        case "maxItems": return Array.isArray(v) && v.length > x;
        case "items": return Array.isArray(v) && v.flatMap((y, i) => errors(x, y, `${at}/${i}`));
        case "contains": return Array.isArray(v) && !v.some((y) => !errors(x, y).length);
        case "required": return isObj(v) && x.filter((r: string) => !(r in v)).map((r: string) => `${at}: needs ${r}`);
        case "minProperties": return isObj(v) && Object.keys(v).length < x;
        case "properties": return isObj(v) && Object.entries(x).flatMap(([p, ps]) => (p in v ? errors(ps as S, v[p], `${at}/${p}`) : []));
        case "propertyNames": return isObj(v) && Object.keys(v).flatMap((p) => errors(x, p, `${at}/${p} (name)`));
        case "additionalProperties": return isObj(v) && Object.keys(v).filter((p) => !(s.properties && p in s.properties)).flatMap((p) => (x === false ? [`${at}: unknown key ${p}`] : errors(x, v[p], `${at}/${p}`)));
        case "anyOf": return !x.some((y: S) => !errors(y, v).length);
        case "allOf": return x.flatMap((y: S) => errors(y, v, at));
        case "not": return !errors(x, v).length;
        case "if": return !errors(x, v).length && has("then") && errors(s.then, v, at);
        case "then": return false;
        default: throw new Error(`the schema uses ${k}, which this test's validator doesn't know`);
      }
    })();
    if (Array.isArray(bad)) out.push(...bad);
    else if (bad) out.push(`${at}: ${k} ${JSON.stringify(x).slice(0, 60)}`);
  }
  return out;
}
const valid = (v: unknown) => errors(schema, v);
const defs = schema.$defs, u = defs.utopia.properties;

const water = () => ({
  name: "Water", description: "Glasses today.",
  utopia: { v: 1, id: "water", permissions: [] as string[], actions: { drink: [{ inc: "/glasses", by: 1 }, { native: "haptic" }] } } as S,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { glasses: 0 }, components: [
    { id: "root", component: "Button", child: "t", action: { event: { name: "drink" } } }, { id: "t", component: "Text", text: "Drink" },
  ] } }],
});

describe("spec/utopia-v1.schema.json", () => {
  it("every app in apps/ passes the schema and check()", () => {
    const files = readdirSync("apps").filter((f) => f.endsWith(".utopia.json"));
    expect(files.length).toBeGreaterThan(100);
    for (const f of files) {
      const p = JSON.parse(readFileSync(`apps/${f}`, "utf8"));
      expect([...valid(p), ...check(p)], f).toEqual([]);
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
    expect([...valid(p), ...check(p)]).toEqual([]);
  });

  it("refuses what check() refuses for its shape", () => {
    const bad: [string, (p: ReturnType<typeof water>) => void][] = [
      ["no name", (p) => void ((p as S).name = "")],
      ["no messages", (p) => void (p.messages = [])],
      ["bad id", (p) => void (p.utopia.id = "Water App")],
      ["v 2", (p) => void (p.utopia.v = 2)],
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
      expect(check(p).length, why).toBeGreaterThan(0);
      expect(valid(p).length, why).toBeGreaterThan(0);
    }
    expect([...valid(water()), ...check(water())]).toEqual([]);
  });

  it("validate.mts prints check() and lint() and fails on errors", () => {
    const run = (f: string) => { try { return { out: execFileSync("npx", ["tsx", "scripts/validate.mts", f], { encoding: "utf8" }), code: 0 }; } catch (e) { return { out: String((e as S).stdout), code: (e as S).status }; } };
    const ok = run(`apps/${readdirSync("apps").find((f) => f.endsWith(".utopia.json"))}`);
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/: ok/);
    const bad = run("package.json");
    expect(bad.code).toBe(1);
    expect(bad.out).toMatch(/error: name is required|error: utopia must be/);
  }, 30_000);
});
