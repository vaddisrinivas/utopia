// The generated parts of spec v2 (ADR 0037), written by scripts/language.mts (`--check` finds them stale):
//   packages/spec/v2/actions.schema.json    the ops of language.yaml as steps (RFC 6902 `add`, the rest named)
//   packages/spec/v2/permissions.schema.json the permission list, as W3C Permissions API names where one exists
//   packages/spec/v2/functions.catalog.json  the catalog's functions: from the registry (name, return type), A2UI's own args where it has them, else the argument names apps use
//   packages/spec/v2/ui.catalog.json         the catalog's components, listed with their docs, as A2UI's `catalog.json` slot
// The other parts (ui, functions, data, tools, triggers, theme, capabilities, app) are written by hand.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BASIC_COMPONENT_TYPES } from "../src/a2ui/catalog";
import { PERMISSION_V2 } from "../packages/spec/src/v1to2";

const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const A2UI = "https://a2ui.org/specification/v1_0";
const META = "https://json-schema.org/draft/2020-12/schema";
type Op = { doc: string; target: Record<string, unknown>; required?: string[]; props?: Record<string, unknown> };
type OpV2 = { op: string; target: string; rename?: Record<string, string> };

/** The `@call`s in the apps: function name -> the argument names used. */
const usage = (root: string) => {
  const seen = new Map<string, Set<string>>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o["@call"] === "string") { const s = seen.get(o["@call"]) ?? new Set(); Object.keys((o.args as object) ?? {}).forEach((k) => s.add(k)); seen.set(o["@call"], s); }
    Object.values(o).forEach(walk);
  };
  for (const dir of ["apps", "games"]) for (const f of readdirSync(join(root, dir)).filter((x) => x.endsWith(".utopia.json"))) walk(JSON.parse(readFileSync(join(root, dir, f), "utf8")));
  return seen;
};

export async function v2Files(root: string, language: { ops: Record<string, Op>; components: Record<string, { group: string; doc: string; props?: unknown }>; v2: Record<string, OpV2> }, natives: string[], permissions: readonly string[]) {
  const { utopiaCatalogSpec } = await import("../packages/runtime/package");
  const basic = JSON.parse(readFileSync(join(root, "spec/a2ui-v1.0/basic_catalog.json"), "utf8")).functions as Record<string, { description?: string; properties: { args: object } }>;
  const used = usage(root);
  const v1 = JSON.parse(readFileSync(join(root, "packages/spec/utopia-v1.schema.json"), "utf8"));
  /** A property of v1's `utopia` block that v2 keeps as it is, its `#/$defs/` references pointing into the v1 file. */
  const v1prop = (k: string) => JSON.parse(JSON.stringify(v1.$defs.utopia.properties[k]).replaceAll('"#/$defs/', '"utopia-v1.schema.json#/$defs/'));

  const step = (k: string, o: Op) => {
    const { op, target, rename = {} } = language.v2[k];
    const props = Object.fromEntries(Object.entries(o.props ?? {}).map(([p, s]) => [rename[p] ?? p, s]));
    const schema = JSON.parse(JSON.stringify({ type: "object", required: ["op", target, ...(o.required ?? []).map((r) => rename[r] ?? r)], additionalProperties: false, description: `${k === "set" ? "RFC 6902 add: " : ""}${o.doc.replace(/`/g, "")}`, properties: { op: { const: op }, [target]: o.target, ...props } }).replace('{"$natives":true}', JSON.stringify({ enum: natives })).replaceAll("#/$defs/ops", "#/$defs/steps"));
    return [op, schema] as const;
  };
  const steps = Object.entries(language.ops).map(([k, o]) => step(k, o));
  { // a path that may end in an array index is `set`, not RFC 6902 `add` (which inserts there): v1to2.ts
    const [, add] = steps.find(([n]) => n === "add")!;
    steps.push(["set", { ...add, description: "Set a value at a path that may end in an array index, replacing what is there: unlike RFC 6902 add, it never inserts.", properties: { ...add.properties, op: { const: "set" } } }]);
  }
  const actions = {
    $schema: META, $id: `actions.schema.json`, title: "Utopia actions (v2)",
    description: "What a button does: action name -> steps. A data change is a JSON Patch (RFC 6902) operation on a JSON Pointer path (`add`, an object member) or the named `set` (an array item, which `add` would insert); the others are named ops: data changes JSON Patch cannot say (append with an id, remove by id, merge into an item, toggle, increment, reorder, reset), flow (go, back, if, each, call) and side effects (toast, ask, native, script). `native` names a device or service op (notify, share, open, fetch, ...). A path may hold ${...} parts filled in when the step runs.",
    type: "object", propertyNames: { not: { enum: ["go", "back"] } }, additionalProperties: { $ref: "#/$defs/steps" },
    $defs: { path: { type: "string", pattern: "^/|\\$\\{", description: "A JSON Pointer (RFC 6901) such as /items, with ${...} parts filled in when it runs." }, steps: { type: "array", items: { $ref: "#/$defs/step" } }, step: { anyOf: steps.map(([n]) => ({ $ref: `#/$defs/step/$defs/${n}` })), $defs: Object.fromEntries(steps) } },
  };
  const grants = [...new Set(permissions.map((p) => PERMISSION_V2[p] ?? p))];
  const perms = {
    $schema: META, $id: `permissions.schema.json`, title: "Utopia permissions (v2)",
    description: "What an app may reach. `grants` are W3C Permissions API names where one exists (geolocation, notifications, camera, microphone, accelerometer, bluetooth, nfc, serial, background-sync), Utopia's own otherwise (ai, share, web, contacts, calendar, biometrics, files, flows, sms, health, ...). The rest is what the person is asked at install.",
    type: "object", additionalProperties: false,
    properties: { grants: { type: "array", items: { enum: grants } }, ...Object.fromEntries(["hosts", "connectors", "reads", "writes"].map((k) => [k, v1prop(k)])) },
  };
  const functions = Object.fromEntries(Object.entries(utopiaCatalogSpec.functions).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, f]) => {
    const a2 = basic[name];
    const args = a2 ? a2.properties.args : { type: "object", ...(used.get(name)?.size ? { properties: Object.fromEntries([...used.get(name)!].sort().map((k) => [k, {}])) } : {}) };
    return [name, { ...(a2?.description ? { description: a2.description } : {}), args, returns: f.returnType, ...(f.requiresUserActivation ? { requiresUserActivation: true } : {}) }];
  }));
  const catalog = { $schema: `functions.schema.json#/$defs/catalog`, description: "Generated by scripts/language.mts from the function registry (src/a2ui/functions.ts, packages/runtime/functions.ts). `args` are A2UI's own where the basic catalog has the function; for the rest they are the argument names apps use (types are not declared yet).", functions };
  const ui = {
    $schema: META, $id: `ui.catalog.json`, title: "Utopia catalog (ui)", description: `The catalog ${"https://utopia.dev/catalog/v1"}: A2UI's basic components plus Utopia's own, as the \`catalog.json\` that A2UI's message schema resolves. The envelope of every component is A2UI's (id, @accessibility, ...); a component's own properties are checked by Utopia's check() until each has a schema here.`,
    "x-utopia-components": { basic: [...BASIC_COMPONENT_TYPES], ...Object.fromEntries(["utopia", "kit"].map((g) => [g, Object.fromEntries(Object.entries(language.components).filter(([, c]) => c.group === g).map(([k, c]) => [k, c.doc]))])) },
    ...(Object.values(language.components).some((c) => c.props) && { "x-utopia-props": Object.fromEntries(Object.entries(language.components).filter(([, c]) => c.props).map(([k, c]) => [k, c.props])) }), // kit components' own props (packages/kit/components/*.component.json)
    $defs: {
      anyComponent: { allOf: [{ $ref: `${A2UI}/common_types.json#/$defs/ComponentCommon` }], required: ["component"], properties: { component: { type: "string" } }, additionalProperties: true },
      anyFunction: { type: "object", required: ["@call"], properties: { "@call": { type: "string" } }, additionalProperties: true },
    },
  };
  return { "actions.schema.json": json(actions), "permissions.schema.json": json(perms), "functions.catalog.json": json(catalog), "ui.catalog.json": json(ui) };
}
