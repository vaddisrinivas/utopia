// @no-shell
// Spec v2 (ADR 0037): the converter is lossless both ways on every app, the converted apps conform to the v2 parts, each part maps to its standard,
// and the runtime loads v1 and v2 alike. The behaviour half (every app's golden, loaded from v2) is in test/golden.test.ts.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appFiles } from "../scripts/lib/catalog";
import { majorOf, PERMISSION_V2, v1to2, v2to1 } from "@utopia/spec/src/v1to2";
import { validatorV2 } from "@utopia/spec/src/validate";
import { check, FIELD_TYPES, OPS, parsePackage, PERMISSIONS, scheduleOf, utopiaCatalogSpec } from "@utopia/runtime/package";

type J = Record<string, any>;
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as J)[k])])) : v);
const json = (v: unknown) => JSON.parse(JSON.stringify(v));
const files = appFiles().map((f) => [f, json(JSON.parse(readFileSync(f, "utf8")))] as const);
const valid = validatorV2();
/** A small app whose `utopia` block is `u`, as v1 and as v2. */
const app = (u: J): J => ({ name: "T", description: "t", messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "hi" }] } }], utopia: { v: 1, id: "t", ...u } });
const two = (u: J) => json(v1to2(app(u))).utopia;
const round = (u: J) => json(v2to1(json(v1to2(app(u))))).utopia;

describe("every app", () => {
  it("app.file migration from major 1 (the compiler): is the same after v2 -> v1 -> v2 (nothing lost, nothing carried as raw)", () => {
    expect(files.length).toBeGreaterThan(900); // 131 near-duplicates retired to apps/retired (owner, RT)
    for (const [f, v2] of files) {
      expect(v2.spec, f).toBe("2");
      expect(JSON.stringify(v2), `${f} has an entry the standard could not say`).not.toContain("x-utopia-v1");
      expect(sorted(v1to2(json(v2to1(v2)))), f).toEqual(sorted({ ...v2, $schema: undefined })); // `$schema` only points an editor at the schema; the runtime form drops it
    }
  });
  it("conforms to the v2 parts, and load() reads the converted file", () => {
    for (const [f, p] of files) {
      const v2 = json(v1to2(p));
      expect(valid(v2), f).toEqual([]);
      expect(check(v2), f).toEqual([]);
    }
  });
});

describe("the parts", () => {
  it("app: a bad file is refused, naming the part", () => {
    expect(valid(v1to2(app({})))).toEqual([]);
    expect(valid(v1to2(app({ permissions: ["ai"], hosts: ["Not A Host"] }))).join()).toContain("/utopia/permissions/hosts/0");
    expect(valid({ ...v1to2(app({})), spec: "3" }).join()).toContain("/spec");
  });
  it("ui: the messages are A2UI as they are, and the envelope is A2UI's", () => {
    const a = app({});
    expect(v1to2(a).messages).toEqual(a.messages);
    expect(valid({ ...v1to2(a), messages: [{ version: "1.0", createSurface: { surfaceId: "x", components: [{ component: "Text" }] } }] }).join()).toMatch(/required property 'id'|createSurface/);
  });
  it("functions: an app's macros are declared with args as JSON Schema; the catalog lists every function of the registry", () => {
    const u = { functions: { double: { params: ["n", "m"], body: { "@call": "mul", args: { a: { "@path": "/$arg/n" }, b: 2 } } }, one: { body: 1 } } };
    expect(two(u).functions.double.args).toEqual({ type: "object", properties: { n: {}, m: {} } });
    expect(two(u).functions.one.args).toBeUndefined();
    expect(round(u).functions).toEqual(u.functions);
    const catalog = JSON.parse(readFileSync("packages/spec/v2/functions.catalog.json", "utf8")).functions;
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(utopiaCatalogSpec.functions).sort());
    for (const [n, f] of Object.entries(utopiaCatalogSpec.functions)) expect(catalog[n].returns, n).toBe(f.returnType);
    expect(catalog.required.args.required).toEqual(["value"]); // A2UI's own schema where it has the function
  });
  it("data: every list field type is a JSON Schema type; settings are schemas at JSON Pointers", () => {
    const lists = { l: Object.fromEntries(FIELD_TYPES.map((t) => [`f_${t}`, t])) };
    const s = two({ lists }).data.schema.properties.l.items.properties;
    expect(s).toMatchObject({ f_text: { type: "string" }, f_number: { type: "number" }, f_bool: { type: "boolean" }, f_date: { type: "string", format: "date" }, f_url: { type: "string", format: "uri" }, f_longtext: { type: "string", "x-utopia-multiline": true } });
    expect(Object.keys(s)).toHaveLength(FIELD_TYPES.length);
    expect(round({ lists }).lists).toEqual(lists);
    const settings = [
      { label: "On", type: "switch", path: "/cfg/on", default: true, hint: "h" }, { label: "N", type: "number", path: "/cfg/n", default: 3, min: 1, max: 9, step: 2, unit: "min" },
      { label: "T", type: "time", path: "/cfg/t", default: "07:30", run: "remind" }, { label: "X", type: "text", path: "/cfg/x" },
      { label: "C", type: "choice", path: "/cfg/c", default: "a", options: ["a", "b"] }, { label: "D", type: "choice", path: "/cfg/d", options: [{ label: "A", value: "a" }, "b"] },
    ];
    const d = two({ settings }).data.settings;
    expect(d[0].schema).toMatchObject({ type: "boolean", title: "On", default: true, description: "h" });
    expect(d[1].schema).toMatchObject({ type: "number", minimum: 1, maximum: 9, multipleOf: 2, "x-utopia-unit": "min" });
    expect(d[4].schema.enum).toEqual(["a", "b"]);
    expect(d[5].schema.oneOf).toEqual([{ const: "a", title: "A" }, { const: "b" }]);
    expect(d[2].run).toBe("remind");
    expect(round({ settings }).settings).toEqual(settings);
    expect(valid(v1to2(app({ settings, lists })))).toEqual([]);
  });
  it("data: what the standard cannot say is carried whole, never bent", () => {
    const lists = { l: { a: "text", b: "hologram" } }, settings = [{ label: "Z", type: "dial", path: "/z", extra: 1 }];
    expect(two({ lists }).data.schema.properties.l.items.properties.b).toEqual({ "x-utopia-type": "hologram" });
    expect(two({ settings }).data.settings[0]).toEqual({ "x-utopia-v1": settings[0] });
    expect(round({ lists, settings })).toMatchObject({ lists, settings });
  });
  it("actions: set is RFC 6902 add; every other op is a named step; nested ops convert, data inside an op does not", () => {
    expect(two({ actions: { a: [{ set: "/n", to: 1 }] } }).actions.a).toEqual([{ op: "add", path: "/n", value: 1 }]);
    const ops: J[] = [
      { set: "/n", to: 1 }, { add: "/l", item: { t: "x" }, top: true }, { remove: "/l", id: "1" }, { patch: "/l", id: "1", with: { back: 1, set: 2 } }, { toggle: "/b" }, { inc: "/n", by: 2 }, { move: "/l", id: "1", by: -1 }, { reset: "/n" },
      { go: "next" }, { back: true }, { if: { "@path": "/b" }, then: [{ toast: "yes" }], else: [{ each: { "@path": "/l" }, do: [{ call: "x", args: { q: 1 } }] }] },
      { ask: "q", into: "/a", json: true }, { native: "notify", args: { title: "t" }, into: "/r" }, { script: "return 1", args: {}, into: "/s" }, { toast: "t" },
    ];
    for (const k of OPS) expect(JSON.stringify(ops), `an example of ${k}`).toContain(`"${k}":`);
    const actions = { remove: ops, toggle: [{ toggle: "/b" }] }; // an action may be named like an op
    const v2 = two({ actions }).actions;
    expect(v2.remove[3]).toEqual({ op: "merge", path: "/l", id: "1", with: { back: 1, set: 2 } });
    expect(v2.remove[10].then).toEqual([{ op: "toast", message: "yes" }]);
    expect(v2.remove[10].else[0].do).toEqual([{ op: "call", action: "x", args: { q: 1 } }]);
    expect(v2.remove.every((s: J) => typeof s.op === "string")).toBe(true);
    expect(round({ actions }).actions).toEqual(actions);
    expect(valid(v1to2(app({ actions })))).toEqual([]);
    expect(valid(v1to2(app({ actions: { a: [{ set: "/n", to: 1 }] } }))).length).toBe(0);
    expect(valid({ ...v1to2(app({})), utopia: { id: "t", actions: { a: [{ op: "bogus" }] } } }).length).toBeGreaterThan(0);
  });
  it("tools: an MCP tool definition validates; the part is empty for a converted app", () => {
    const tool = { name: "add_item", description: "Add", inputSchema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] }, "x-utopia-action": "add" };
    const base = { ...v1to2(app({ actions: { add: [{ toast: "x" }] } })) } as J;
    expect(valid({ ...base, utopia: { ...base.utopia, tools: [tool] } })).toEqual([]);
    expect(valid({ ...base, utopia: { ...base.utopia, tools: [{ ...tool, inputSchema: { type: "array" } }] } }).length).toBeGreaterThan(0);
    expect(two({}).tools).toBeUndefined();
  });
  it("triggers: schedules are RRULEs, events and accepts keep their names", () => {
    const schedule = [{ run: "a", every: "day", at: "09:30" }, { run: "b", every: "week", days: ["mon", "thu"], at: "18:00" }, { run: "c", every: "hour" }, { run: "d", every: "month", at: "08:00" }];
    const t = two({ schedule, subscribes: ["timer.done"], accepts: { l: { text: "title" } } }).triggers;
    expect(t.schedule.map((s: J) => s.rrule)).toEqual(["FREQ=DAILY;BYHOUR=9;BYMINUTE=30", "FREQ=WEEKLY;BYDAY=MO,TH;BYHOUR=18;BYMINUTE=0", "FREQ=HOURLY", "FREQ=MONTHLY;BYHOUR=8;BYMINUTE=0"]);
    expect(t.events).toEqual(["timer.done"]);
    expect(t.accepts).toEqual({ l: { text: "title" } });
    expect(round({ schedule, subscribes: ["timer.done"], accepts: { l: { text: "title" } } }).schedule).toEqual(schedule);
    expect(valid(v1to2(app({ schedule, subscribes: ["timer.done"] })))).toEqual([]);
    const odd = [{ run: "a", at: "9:5" }]; // no every, an unpadded time: kept whole, still behaves the same
    expect(round({ schedule: odd }).schedule).toEqual(odd);
  });
  it("permissions: W3C names where one exists, ours otherwise; every v1 permission has a v2 name that comes back", () => {
    const grants = two({ permissions: [...PERMISSIONS] }).permissions.grants;
    expect(grants).toContain("geolocation");
    expect(grants).toContain("notifications");
    expect(grants).toContain("camera");
    expect(grants).toContain("ai");
    expect(new Set(grants).size).toBe(PERMISSIONS.length);
    expect(round({ permissions: [...PERMISSIONS] }).permissions).toEqual([...PERMISSIONS]);
    expect(Object.keys(PERMISSION_V2).every((p) => (PERMISSIONS as readonly string[]).includes(p))).toBe(true);
    expect(valid(v1to2(app({ permissions: [...PERMISSIONS], hosts: ["example.com"], reads: ["a.b"] })))).toEqual([]);
    expect(valid(v1to2(app({ permissions: ["location"] }))).length).toBe(0);
    expect(valid({ ...v1to2(app({})), utopia: { id: "t", permissions: { grants: ["location"] } } }).length).toBeGreaterThan(0); // v1's name is not the W3C one
  });
  it("theme is DTCG 2025.10 (a color is {colorSpace, components, hex}, a dimension {value, unit}); capabilities stay a stub", () => {
    const base = v1to2(app({})) as J, theme = (c: unknown, d: unknown) => ({ ...base, utopia: { ...base.utopia, theme: { bg: { $type: "color", $value: c }, gap: { $type: "dimension", $value: d } }, capabilities: ["x"] } });
    expect(valid(theme({ colorSpace: "srgb", components: [0, 0.5, 1], hex: "#0080ff" }, { value: 8, unit: "px" }))).toEqual([]);
    expect(valid(theme("#0080ff", { value: 8, unit: "px" })).join()).toContain("/utopia/theme");
    expect(valid(theme({ colorSpace: "srgb", components: [0, 0.5, 1] }, "8px")).join()).toContain("/utopia/theme");
  });
  it("what a v1 file keeps outside the parts stays where it was, extension keys too", () => {
    const u = { icon: "x", color: "#fff", category: "Tools", needs: ["component:Stat"], strings: { en: { a: "b" } }, "x-me-note": 1, widget: [{ label: "L", value: "/n" }] };
    expect(two(u)).toMatchObject({ id: "t", ...u });
    expect(round(u)).toMatchObject(u);
  });
});

describe("a conversion never changes what an app means", () => {
  const compiled = (u: J) => v2to1(json(v1to2(app(u)))), problems = (u: J) => check(v1to2(app(u)));
  it("RRULE: only what a v1 schedule says exactly is compiled; any other repeat is refused, never run another way", () => {
    const v2 = (rrule: string) => ({ ...v1to2(app({})), utopia: { ...two({ actions: { a: [{ toast: "x" }] } }), triggers: { schedule: [{ run: "a", rrule }] } } });
    expect(check(v2("FREQ=MONTHLY;BYMONTHDAY=15;BYHOUR=9;BYMINUTE=0")).join()).toMatch(/schedule 0: the repeat .*BYMONTHDAY=15/);
    expect(check(v2("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO")).join()).toMatch(/schedule 0: the repeat/);
    expect(check(v2("FREQ=MONTHLY;BYDAY=MO")).join()).toMatch(/schedule 0: the repeat/);
    expect(check(v2("FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0"))).toEqual([]);
    expect(parsePackage(v2("FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0")).utopia.schedule).toEqual([{ run: "a", every: "month", at: "09:00" }]);
    expect(scheduleOf({ run: "a", rrule: "FREQ=MONTHLY;BYMONTHDAY=15" })).toBeUndefined(); // an entry that slipped through never runs (not daily)
  });
  it("JSON Patch: v1 set replaces; it is RFC 6902 add only where that sets (an object member), the named step set where add would insert", () => {
    const steps = (p: string) => two({ actions: { a: [{ set: p, to: 1 }] } }).actions.a[0];
    expect(steps("/list/name")).toEqual({ op: "add", path: "/list/name", value: 1 });
    for (const p of ["/list/0", "/list/-", "/list/${i}"]) expect(steps(p)).toEqual({ op: "set", path: p, value: 1 });
    expect(round({ actions: { a: [{ set: "/list/0", to: 1 }, { set: "/x", to: 2 }] } }).actions.a).toEqual([{ set: "/list/0", to: 1 }, { set: "/x", to: 2 }]);
    expect(valid(v1to2(app({ actions: { a: [{ set: "/list/0", to: 1 }] } })))).toEqual([]);
    // a standard consumer's `add` at an index inserts: v1 cannot say that, so it is refused, not read as a replace
    const add = { ...v1to2(app({ actions: { a: [{ set: "/x", to: 1 }] } })) } as J;
    add.utopia = { ...add.utopia, actions: { a: [{ op: "add", path: "/list/0", value: 1 }] } };
    expect(check(add).join()).toMatch(/unknown op/);
  });
  it("JSON Schema: a constraint a v1 field type cannot hold is refused, not dropped", () => {
    const list = (field: J) => ({ ...v1to2(app({})), utopia: { ...two({}), data: { schema: { type: "object", properties: { l: { type: "array", items: { type: "object", properties: { n: field } } } } } } } });
    expect(check(list({ type: "number" }))).toEqual([]);
    for (const k of [{ type: "number", minimum: 0 }, { type: "string", pattern: "^a" }, { type: "string", enum: ["a"] }, { type: "string", maxLength: 3 }]) expect(check(list(k)).join(), JSON.stringify(k)).toMatch(/JSON Schema keyword (minimum|pattern|enum|maxLength)/);
    const settings = (schema: J) => ({ ...v1to2(app({})), utopia: { ...two({}), data: { settings: [{ path: "/s", schema: { title: "S", ...schema } }] } } });
    expect(check(settings({ type: "number", minimum: 0, maximum: 5 }))).toEqual([]); // v1 settings carry min and max
    expect(check(settings({ type: "string", maxLength: 4 })).join()).toMatch(/JSON Schema keyword maxLength/);
    expect(check(settings({ type: "number", exclusiveMinimum: 0 })).join()).toMatch(/keyword exclusiveMinimum/);
    expect(problems({ lists: { l: { n: "number" } } })).toEqual([]);
    expect((compiled({ lists: { l: { n: "number" } } }) as J).utopia.lists).toEqual({ l: { n: "number" } });
  });
});

describe("the runtime reads both", () => {
  it("parsePackage compiles v2 into the v1 the runtime holds", () => {
    for (const [f, p] of files.slice(0, 40)) expect(sorted(parsePackage(p)), f).toEqual(sorted(v2to1(p)));
  });
  it("a newer spec is refused with a message that says to update; spec 1 is refused as an old format", () => {
    expect(check({ ...v1to2(app({})), spec: "4" })).toEqual([expect.stringContaining("update Utopia")]);
    expect(majorOf(app({}))).toBe("1");
    expect(majorOf(v1to2(app({})))).toBe("2");
    expect(check(app({}), false, false)).toEqual(["This app is an old format (spec 1): get it again from Discover"]);
    expect(check(v1to2(app({})))).toEqual([]);
    expect(v1to2(v1to2(app({})))).toEqual(v1to2(app({}))); // idempotent
    expect(v2to1(app({}))).toEqual(app({}));
  });
});
