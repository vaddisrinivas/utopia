// Today's answers of check() and lint(), every branch of checkAll and lint, so they can be simplified without changing them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CATALOG_ID, KEYS, LEVEL, LIMITS, check, lint, type UtopiaPackage } from "@utopia/runtime/package";
import { registerTools } from "@utopia/runtime/toolhost";

type O = Record<string, any>;
const NOTES = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"));
const text = (id: string, over: O = {}): O => ({ id, component: "Text", text: "x", ...over });
/** A clean app in the runtime's own shape: `meta` goes into utopia, `comps` under the root column, `data` is the starting data. */
const app = (meta: O = {}, comps: O[] = [], data: O = {}, over: O = {}): any => ({
  name: "T", description: "d", utopia: { v: 1, id: "t", ...meta },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: data, components: [{ id: "root", component: "Column", children: comps.map((c) => c.id) }, ...comps] } }],
  ...over,
});
const button = (id: string, name: unknown, over: O = {}): O[] => [{ id, component: "Button", child: `${id}t`, action: { event: { name } }, ...over }, text(`${id}t`)];
/** An app whose button runs `go_`, so actions under test are never "no button triggers it". */
const acting = (ops: unknown, meta: O = {}, data: O = {}) => app({ ...meta, actions: { go_: ops, ...(meta.actions ?? {}) } }, button("b", "go_"), data);
const linted = (p: any, ...rest: [any?, boolean?]) => lint(p as UtopiaPackage, ...rest);
const checked = (p: unknown, system = false) => check(p, system, true);

describe("check", () => {
  const cases: [string, unknown, string[], boolean?][] = [
    ["a clean app", app(), []],
    ["not an object", 7, ["package must be a JSON object"]],
    ["spec 4", { spec: "4" }, ['This app is spec "4": update Utopia to open it (this one reads spec 2)']],
    ["a v1 permission name in spec 2", { ...NOTES, permissions: { grants: ["location", "toString", 4] } }, ['permissions.grants: "location" is "geolocation" in spec 2']],
    ["a spec 2 file that can't be read", { spec: "2" }, ["the file is malformed (Cannot read properties of undefined (reading 'schedule')): a crafted file must be refused, not crash"]],
    ["no name, no description", app({}, [], {}, { name: "", description: 3 }), ["name is required", "description is required"]],
    ["needs a later level", app({ needs: LEVEL + 1 }), ["This app needs a newer Utopia"]],
    ["needs a feature this build lacks", app({ needs: ["component:Nope", "native:nah"] }), ["This app needs a newer Utopia: it uses component:Nope, native:nah"]],
    ["a wanted component is let through", app({ wants: ["component:Nope"] }, [{ id: "n", component: "Nope" }]), []],
    ["no id", app({ id: undefined }), ['utopia needs an "id" of small letters, digits and dashes, like my-counter']],
    ["wrong v", app({ v: 2 }), ['utopia needs an "id" of small letters, digits and dashes, like my-counter']],
    ["bad id", app({ id: "My App" }), ['utopia.id "My App" must be small letters, digits and dashes, like my-counter']],
    ["reserved id", app({ id: "secret" }), ["id \"secret\" is Utopia's own (its system apps run as it); pick another"]],
    ["id utopia", app({ id: "utopia" }), ["id \"utopia\" is Utopia's own (its system apps run as it); pick another"]],
    ["capabilities outside system", app({ capabilities: ["x"] }), ["capabilities is only for Utopia's own apps"]],
    ["capabilities not a list", app({ capabilities: 1 }), ["capabilities: a list of capability names"], true],
    ["unsupported schema keywords", app({ lists: { a: "(list: unsupported oneOf)" }, settings: "(unsupported: allOf)" }), ["data: the JSON Schema keyword oneOf can't be applied by this Utopia, so the app is refused rather than run without it", "data: the JSON Schema keyword allOf can't be applied by this Utopia, so the app is refused rather than run without it"]],
    ["a repeat that can't be kept", app({ actions: {}, schedule: [{ rrule: "FREQ=YEARLY" }] }, [], {}, { messages: [] }), ['schedule 0: the repeat "FREQ=YEARLY" is more than this Utopia can run (hourly, daily or weekly on set days, monthly on the 1st, at a time), so the app is refused rather than run differently', "messages must be a non-empty A2UI message list"]],
    ["messages not a list", app({}, [], {}, { messages: {} }), ["messages must be a non-empty A2UI message list"]],
    ["nested too deep", app({ x: Array.from({ length: 70 }).reduce((a) => [a], 1) }), ["the file is nested more than 64 levels deep"]],
    ["too big", app({}, [], { blob: "a".repeat(LIMITS.fileKB * 1024) }), [`the file is ${LIMITS.fileKB + 1} KB; the limit is ${LIMITS.fileKB} KB: split the app, or load big starting data from a file at run time`]],
  ];
  it.each(cases)("%s", (_, input, out, system) => expect(checked(input, system)).toEqual(out));

  it("an old file is refused unless it is the runtime's own", () => expect(check(app())).toEqual(["This app is an old format (spec 1): get it again from Discover"]));
  it("spec 3 is converted and checked as spec 2, or says why not", () => {
    expect(check({ ...NOTES, spec: "3" })).toEqual([]);
    expect(check({ ...NOTES, spec: "3", permissions: { grants: ["location"] } })).toEqual(['permissions.grants: "location" is "geolocation" in spec 2']);
    expect(check({ spec: "3", utopia: { actions: { a: [{ native: "tool", args: { id: "pdf.merge" } }] } } })).toEqual(['This app is spec 3 and calls the tool "pdf.merge" (or uses it in a way spec 2 cannot say), which this Utopia cannot run: update Utopia to open it']);
  });

  const parts: [string, unknown, string[]][] = [
    ["about", app({ about: 5 }), ["utopia.about must be an object"]],
    ["targets", app({ targets: 5 }), ['targets must be an object like {"devices": ["phone"], "input": ["tilt"], "orientation": "portrait", "bestOn": ["phone"]}']],
    ["a surface with no root and an unknown catalog", app({ computed: 3 }, [], {}, { messages: [{ version: "1.0", createSurface: { surfaceId: "a", catalogId: "nah", components: [text("x")] } }, { version: "1.0", createSurface: { surfaceId: "b", components: [] } }] }), ["A2UI /0/createSurface/catalogId: Unsupported catalog nah", `surface b: catalogId must be "${CATALOG_ID}" or "https://apps.thetechcruise.com/contracts/a2ui/notion/v1/catalog.json"`, 'surface b: needs a component with id "root"']],
    ["a message that is no object is refused, not a crash", app({}, [], {}, { messages: [...app().messages, 5] }), ["the file is malformed (Cannot use 'in' operator to search for 'createSurface' in 5): a crafted file must be refused, not crash"]],
    ["A2UI errors and no surface", app({}, [], {}, { messages: [{ version: "1.0", updateComponents: { surfaceId: "ghost", components: [] } }] }), ["A2UI /0/updateComponents: Unknown surface ghost", "no createSurface message"]],
    ["unknown permission", app({ permissions: ["fly"] }), ["unknown permission fly"]],
    ["uses", app({ uses: ["food/meals", "Food/x", "pdf.merge", "data.sort"] }), ['uses: "Food/x" must look like "food/meals"']],
    ["topics", app({ reads: ["food.meals", "bad"], writes: ["x.*", "X.y"], subscribes: ["y"] }), ['reads: "bad" must be a topic like "food.meals" or "food.*"', 'writes: "X.y" must be a topic like "food.meals" or "food.*"', 'subscribes: "y" must be a topic like "food.meals" or "food.*"']],
    ["replaces", app({ replaces: ["old", "t", "B b"] }), ["replaces: \"t\" must be another app's kebab id", "replaces: \"B b\" must be another app's kebab id"]],
    ["hosts", app({ hosts: ["openlibrary.org", "https://x"] }), ['hosts: "https://x" must be a hostname like "openlibrary.org"', 'hosts need permission "web"']],
    ["hosts with web", app({ hosts: ["a.org"], permissions: ["web"] }), []],
    ["connectors not a list", app({ connectors: "notion" }), ["connectors must be a list"]],
    ["connector ids", app({ connectors: ["notion", "No Good", "notion"] }), ['connectors: "No Good" must be a connector id like "notion"', "connectors: each id once", 'connectors need permission "web"']],
    ["an own connector's problems", app({ connectors: [7], permissions: ["web"] }), ["connectors[0] must be an object"]],
    ["no connectors", app({ connectors: [] }), []],
    ["shares", app({ shares: ["ok_1", "no way"] }, [], { ok_1: [], "no way": [] }), ['shares: "no way" must be a top-level data key']],
    ["actions built in", acting([], { actions: { back: [] } }), ['action back: "back" is built in (navigation); pick another name']],
    ["an event without action", app({}, button("b", "nah")), ['surface home component b: event "nah" has no utopia.actions entry']],
    ["an event name not a string", app({}, button("b", 5)), ['surface home component b: event "5" has no utopia.actions entry']],
    ["go and back are built in", app({}, [...button("b", "go"), ...button("c", "back")]), []],
    ["missing children", app({}, [{ id: "c", component: "Card", child: "no1" }, { id: "m", component: "Modal", trigger: "no2", content: "no3" }, { id: "t", component: "Tabs", tabs: [{ title: "a", child: "no4" }] }, { id: "l", component: "List", children: { componentId: "no5", path: "/l" } }, { id: "r", component: "Row", children: ["no6", 7] }], { l: [] }), [...[["c", '"no1"'], ["m", '"no2"'], ["m", '"no3"'], ["t", '"no4"'], ["l", '"no5"'], ["r", '"no6"'], ["r", "7"]].map(([c, r]) => `surface home component ${c}: references missing component ${r}`)]],
    ["/$sys in a person's app", acting([{ set: "/x", to: { "@path": "/$sys/name" } }], {}, { x: 1 }), ["action go_ op 0: /$sys/name: /$sys is only for Utopia's own apps"]],
    ["schedule runs", app({ actions: { a: [{ set: "/x", to: 1 }], s: [{ native: "scan", into: "/x" }] }, schedule: [{ run: "a" }, { run: "s" }, { run: "nope" }, {}, 4] }, [], { x: 1 }), ['action s op 0: native scan needs permission "camera"', "schedule 1: s uses scan, which needs the app on screen; a schedule runs without it", 'schedule 2: run "nope" isn\'t one of its actions; use a, s', "schedule 3: run must name one of its actions; use a, s", "schedule 4: run must name one of its actions; use a, s"]],
    ["schedule with no actions", app({ schedule: [{ run: "a" }] }), ['schedule 0: run "a" isn\'t one of its actions; add it to actions']],
    ["functions not an object", app({ functions: [] }), ["functions: must be an object of name → {params, body}"]],
    ["computed", app({ computed: { nope: 1, "/a": { "@path": "/a" }, "/b": { "@path": "/c" }, "/c": { "@path": "/b" } } }), ["computed: bad path nope", "computed: /a reads itself", "computed: /b and /c read each other"]],
    ["widget", app({ widget: [{ value: "x" }, { of: "/n" }, null] }, [], { n: 1 }), ["widget: bad path x"]],
    ["unknown roots", app({}, [text("a", { text: { "@path": "/count" } }), text("b", { text: { "@path": "/zzzzzz" } }), text("c", { text: { "@path": "/" } })], { counts: 1 }), ['surface home component a: /count: "count" isn\'t in the starting data or computed; did you mean counts?', 'surface home component b: /zzzzzz: "zzzzzz" isn\'t in the starting data or computed; add it to a dataModel']],
    ["a list op on a value", acting([{ add: "/n", item: {} }, { add: "/l", item: {} }, { add: "/e", item: {} }], {}, { n: 3, l: [], e: null }), ["action go_ op 0: add needs a list at /n, but it starts as 3"]],
    ["a computed root counts", app({ computed: { "/sum/a": 1 } }, [text("a", { text: { "@path": "/sum/a" } })]), []],
  ];
  it.each(parts)("%s", (_, input, out) => expect(checked(input)).toEqual(out));

  it("a tool the build does not have, when it says which it has", () => {
    registerTools({ info: () => [{ id: "pdf.merge" }] } as never);
    expect(checked(app({ uses: ["pdf.merge", "data.sort", "pdf.nope"] }))).toEqual(['uses: no tool "pdf.nope" (a tool is like "pdf.merge"; another app\'s data is like "food/meals")']);
    registerTools(undefined as never);
  });
  it("a good model over a list with no starting data", () => expect(checked(app({ lists: { items: { name: "text" } }, model: { items: { unique: [{ fields: ["name"] }] } } }, [], { items: 3 }))).toMatchInlineSnapshot(`[]`));

  it("a system app may read /$sys", () => expect(checked(acting([{ set: "/x", to: { "@path": "/$sys/name" } }], {}, { x: 1 }), true)).toEqual([]));
  it("a model that is wrong, and starting data that breaks a good one", () => {
    expect(checked(app({ model: 4 }))).toEqual(['model must look like {"<list>": {"relations": …, "unique": …, "required": …, "checks": …, "states": …}}']);
    expect(checked(app({ model: { items: { unique: [{ fields: ["name"] }] } } }, [], { items: [{ id: "a", name: "x" }, { name: "x" }, 5, { id: "c", name: "y" }] }))).toEqual(["model items: starting item a: name: already used", "model items: starting item : name: already used"]);
    expect(checked(app({ model: { items: { required: ["name"] } } }, [], { items: 3 }))).toEqual(['model items: "items" is not a list with a shape; declare its fields in utopia.lists or give it a starting item']);
  });
});

describe("lint", () => {
  const cases: [string, unknown, string[]][] = [
    ["a clean app", app(), []],
    ["a non-object actions block", app({ actions: 5, functions: 5 }), []],
  ];
  it.each(cases)("%s", (_, input, out) => expect(linted(input)).toEqual(out));

  it("past the readable number of actions and functions", () => {
    const actions = Object.fromEntries(Array.from({ length: LIMITS.actions + 1 }, (_, i) => [`a${i}`, [{ call: `a${(i + 1) % (LIMITS.actions + 1)}` }]]));
    const functions = Object.fromEntries(Array.from({ length: LIMITS.functions + 1 }, (_, i) => [`f${i}`, { body: 1 }]));
    expect(linted(app({ actions, functions })).filter((w) => !w.includes("calls 1001 actions deep"))).toEqual([`${LIMITS.actions + 1} actions; past ${LIMITS.actions} the action list is hard to read: split the app into child apps`, `functions: ${LIMITS.functions + 1}; past ${LIMITS.functions} they are hard to read: fold similar ones together`]);
  });

  it("what triggers an action", () => {
    const actions = { tap: [], timed: [], option: [], short: [], called: [], idle: [] };
    expect(linted(app({ actions: { ...actions, tap: [{ call: "called" }] }, schedule: [{ run: "timed" }, null], settings: [{ label: "A", type: "switch", path: "/a", run: "option" }], contributes: { shortcuts: [{ action: "short" }, 1] } }, button("b", "tap")))).toEqual(["action idle: no button triggers it"]);
    expect(linted(app({ contributes: { shortcuts: 1 }, schedule: 1 }))).toEqual(['schedule: must look like [{"run": "<action>", "every": "day", "at": "HH:MM"}]']);
  });

  it("unknown keys of the utopia block", () => {
    expect(linted(app({ permisions: [], zzzzzzzzzz: 1, "x-me-thing": 1, "com.example.a": 1, capabilities: [] }))).toEqual([
      'utopia: unknown key "permisions"; did you mean permissions?',
      `utopia: unknown key "zzzzzzzzzz"; use ${KEYS.utopia.join(", ")}; a key of your own is named x-<you>-zzzzzzzzzz or com.example.zzzzzzzzzz`,
    ]);
  });

  it("ops: typos, emptying a list, repeats, calls, branches", () => {
    const notify = (repeat: unknown) => ({ native: "notify", args: { body: "b", repeat } });
    const ops = [4, { toast: "a", too: 1 }, { remove: "/l" }, { remove: "/l", id: "1" }, { remove: "/l", all: true }, { remove: "/n" }, { remove: "bad" },
      notify("fortnight"), notify("day"), notify("${x}"), notify({ "@path": "/n" }), { native: "notify", args: 1 }, { call: "nah" }, { if: true, then: [{ call: "no1" }], else: [{ call: "no2" }] }, { each: "/l", do: [{ call: "no3" }] }];
    expect(linted(acting(ops, { permissions: ["notify"] }, { l: [], n: 1 }))).toEqual([
      'action go_ op 1: toast has no "too"; it takes no other keys',
      'action go_ op 2: remove without "id" empties the whole list; add "all": true if that\'s meant',
      'action go_ op 7: notify repeat "fortnight" isn\'t known, so it fires once; use day, week, month, year or weekdays like ["mon","thu"]',
      'action go_ op 12: call "nah" isn\'t one of its actions',
      'action go_ op 13 then op 0: call "no1" isn\'t one of its actions',
      'action go_ op 13 else op 0: call "no2" isn\'t one of its actions',
      'action go_ op 14 do op 0: call "no3" isn\'t one of its actions',
    ]);
    expect(linted(app({ actions: { a: [{ call: "a" }] } }))).toEqual([]);
  });

  it("a number that is really a code", () => {
    expect(linted(app({ lists: { a: { zip: "number", order_no: "number", price: "number", pin: "text" }, b: 1 } }, [], { a: [], b: [] }))).toEqual([
      'lists a: zip looks like an identifier; type "id" keeps leading zeros and is never summed (a "number" is for amounts)',
      'lists a: order_no looks like an identifier; type "id" keeps leading zeros and is never summed (a "number" is for amounts)',
      'lists b: must look like {"<field>": "<type>"}',
    ]);
  });

  it("a model whose rules never run", () => {
    const model = { a: { required: ["n"] }, b: { checks: [{ test: true, message: "m" }] }, c: { required: ["n"] }, d: {}, e: null };
    const actions = { go_: [{ add: "/a", item: {} }, { if: true, then: [{ patch: "/b", id: "1", item: {} }], do: [{ add: "/c", submit: true, item: {} }, { add: "/d", item: {} }, { add: "/e", item: {} }] }, { add: "/c", item: {} }, { add: "/a/0/x", item: {} }, 3] };
    const said = (k: string) => `model ${k}: it has required fields or checks, but no action saves it with "submit": true, so they never run and every record stays a draft`;
    expect(linted(app({ model, actions }, button("b", "go_"), { a: [], b: [], c: [], d: [], e: [] })).filter((w) => w.startsWith("model "))).toEqual([said("a"), said("b")]);
    expect(linted(app({ model: 1 }))).toEqual([]);
  });

  it("the widget shows three entries", () => {
    expect(linted(app({ widget: [1, 2, 3, 4] }))).toEqual(["widget: the home screen shows only the first 3 entries"]);
  });

  it("settings", () => {
    expect(linted(app({ settings: {} }))).toEqual(['settings: must be a list like [{"label": "Focus minutes", "type": "number", "path": "/cfg/mins"}]']);
    const s = (over: O) => ({ label: "L", type: "text", path: "/c/x", ...over });
    const settings = [1, s({ lable: 1 }), s({ label: " " }), s({ type: "slider" }), s({ type: undefined, path: 4 }), s({ path: "bad" }), s({ type: "choice" }), s({ type: "choice", options: [] }), s({ type: "choice", options: ["a"] }), s({ type: "time", default: "7" }), s({ type: "time", default: "07:30" }), s({ type: "time" }), s({ run: "nah" }), s({ run: 2 }), s({ run: "scan" }), s({ run: "ok" })];
    expect(linted(app({ settings, permissions: ["camera"], actions: { scan: [{ native: "scan", into: "/x" }], ok: [] } }, [...button("b", "scan"), ...button("c", "ok")])).filter((w) => w.startsWith("settings"))).toEqual([
      "settings 0: must be an object",
      'settings 1: unknown key "lable"; did you mean label?',
      "settings 2: needs a label",
      'settings 3: type "slider" isn\'t known; use switch, choice, number, text, time',
      "settings 4: type undefined isn't known; use switch, choice, number, text, time",
      'settings 4: path must be a data path like "/cfg/mins"',
      'settings 5: path must be a data path like "/cfg/mins"',
      "settings 6: a choice needs options",
      "settings 7: a choice needs options",
      "settings 9: a time's default looks like \"07:30\"",
      'settings 12: run "nah" isn\'t one of its actions',
      "settings 13: run 2 isn't one of its actions",
      "settings 14: run scan uses scan, which needs the app on screen; it runs without it",
    ]);
  });

  it("category and permissions", () => {
    expect(linted(app({ category: "Fod", permissions: ["camera", "flows", "fly"] }))).toMatchInlineSnapshot(`
      [
        "category: unknown category "Fod"; did you mean Food?",
        "permission camera: no op needs it; remove it",
      ]
    `);
    expect(linted(app({ category: "Food" }))).toEqual([]);
  });

  it("needs, wants and strings", () => {
    expect(linted(app({ needs: -1, wants: ["thing"], strings: { en: 1 } }))).toEqual([
      'needs: must be a whole number, 0 or more, or a list of feature names like "component:Gauge", not -1',
      'wants: must be a list of feature names like "component:Gauge" or "native:nfc"',
      'strings: must look like {"en": {"key": "text"}, "de": {"key": "Text"}}',
    ]);
    expect(linted(app({ needs: [1], wants: 3, strings: 3 })).length).toBe(3);
    expect(linted(app({ needs: 0, wants: ["component:Gauge"], strings: { en: { a: "A" }, de: { a: "B", b: "C" } } }))).toEqual(['strings.de.b: English has no "b" (the fallback); add it to "en"']);
    expect(linted(app({ needs: ["component:Text"], strings: { de: { a: "B" } } }))).toEqual([]);
    expect(linted(app({ strings: { en: { a: 1 } } }))).toEqual(['strings: must look like {"en": {"key": "text"}, "de": {"key": "Text"}}']);
  });

  it("data version and migrations", () => {
    expect(linted(app({ dataVersion: 1, migrations: { "1": [{ do: "rename" }] } }))).toEqual([]);
    expect(linted(app({ actions: 5, dataVersion: 1, migrations: { "1": [{ nope: 1 }, { call: "x" }] } }))).toMatchInlineSnapshot(`
      [
        "migrations 1 op 0: unknown op {"nope":1}; use one of set, add, remove, patch, toggle, inc, move, reset, go, back, if, each, toast, ask, native, call, script",
        "migrations 1 op 1: a migration only changes data, so call fails it; use set, add, remove, patch, toggle, inc, move, reset, if, each",
        "migrations 1 op 1: call "x" isn't one of its actions",
      ]
    `);
    expect(linted(app({ dataVersion: 1.5, migrations: 3 }))).toEqual(["dataVersion: must be a whole number, 0 or more, not 1.5", 'migrations: must look like {"<version>": [ops]}']);
    const migrations = { "0": [], "3": [], "2": "x", "1": [{ toast: "hi" }, { set: "/a", to: 1 }] };
    expect(linted(app({ dataVersion: 2, migrations }, [], { a: 0 }))).toMatchInlineSnapshot(`
      [
        "migrations 0: "0" isn't a whole-number version, so it never runs",
        "migrations 1 op 0: a migration only changes data, so toast fails it; use set, add, remove, patch, toggle, inc, move, reset, if, each",
        "migrations 2: must be a list of ops",
        "migrations 3: it's above dataVersion (2), so it never runs",
      ]
    `);
    expect(linted(app({ dataVersion: 1, migrations: { "1": { rename: {} } } }))).toMatchInlineSnapshot(`
      [
        "migrations 1: must be a list of ops",
      ]
    `);
  });

  it("schedules", () => {
    const e = (over: O) => ({ run: "a", ...over });
    const schedule = [4, e({ evry: "day" }), e({ every: "year" }), e({ at: "7" }), e({ at: "07:30", every: "day" }), e({ every: "month", days: ["mon"] }), e({ days: "mon" }), e({ days: ["xx"] }), e({ days: ["mon"] })];
    expect(linted(app({ actions: { a: [] }, schedule }))).toEqual([
      'schedule 1: unknown key "evry"; did you mean every?',
      'schedule 2: every "year" isn\'t known, so it never runs; use hour, day, week, month',
      'schedule 3: at "7" isn\'t a time like "07:30", so it never runs',
      "schedule 5: a month runs on the 1st, so days are left out",
      'schedule 6: days must be weekdays like ["mon","thu"], so it never runs',
      'schedule 7: days must be weekdays like ["mon","thu"], so it never runs',
    ]);
  });

  it("a function nothing provides", () => {
    expect(linted(app({ functions: { mine: { body: 1 } } }, [text("a", { text: { "@call": "mnie", args: {} } })]))).toMatchInlineSnapshot(`
      [
        "unknown function "mnie": it shows nothing; did you mean min?",
      ]
    `);
    expect(linted(app({}, [text("a", { text: { "@call": "zzzzzzzzzzzz", args: {} } })]))[0]).toMatch(/^unknown function "zzzzzzzzzzzz": it shows nothing; use .*formatString/);
  });

  it("another app's list", () => {
    const meals = app({ shares: ["meals", "blank"], lists: { meals: { name: "text" } } }, [], { meals: [], blank: [] }, { name: "Food" });
    const p = app({ uses: ["food/meals", "food/other", "food/blank", "gone/x", "pdf.merge"], computed: { "/view/a": { "@call": "sum", args: { list: { "@path": "/$apps/food/meals" }, field: "nam" } }, "/view/b": { "@call": "filter", args: { list: { "@path": "/$apps/food/meals" }, where: { name: "x" } } }, "/view/c": { "@call": "sum", args: { list: { "@path": "/$apps/food/blank" }, field: "q" } } } });
    expect(linted(p, (id: string) => (id === "food" ? meals : undefined))).toEqual([
      "uses food/meals: reads \"nam\", which Food's meals doesn't have; did you mean name?",
      'uses food/other: Food doesn\'t share "other"',
    ]);
    expect(linted(p)).toEqual([]);
    expect(linted(app({ uses: ["food/meals"] }), () => app({}))).toEqual(['uses food/meals: T doesn\'t share "meals"']);
  });

  it("variants, unknown keys and an app's own chrome", () => {
    const comps = [{ id: "f", component: "TextField", variant: "numbr", label: "L", value: "" }, { id: "g", component: "TextField", variant: "number", label: "L", value: "" }, ...button("b", "go", { variant: "big" }),
      text("k", { checks: [], colour: 1, "@x": 1, weight: 1 }), text("s", { fontSize: 9, color: "#fff" }), text("t", { color: "muted" }), text("u", { color: { "@path": "/c" } }), { id: "v", component: "Svg", opacity: 1 }, { id: "w", component: "Nope", zzz: 1 }, { id: "z", component: "Icon", name: "share", color: "#000", gap: 1, radius: 2 }];
    expect(linted(app({ wants: ["component:Nope"] }, comps, { c: "text" }))).toMatchInlineSnapshot(`
      [
        "TextField f: unknown variant "numbr", shown as plain text; did you mean number?",
        "Button b: unknown variant "big", shown as a plain button; use default, primary, borderless, danger",
        "Text k: unknown key "checks", ignored; did you mean @checks?",
        "Text k: unknown key "colour", ignored; did you mean color?",
        "Icon z: unknown key "color", ignored; use name",
        "Text s: fontSize would restyle the platform's look; the theme sets type, spacing and corners (an app's own colour is its accent)",
        "Text s: color "#fff" isn't a theme colour; use text, muted, accent, danger, good, warn, onFill",
        "Icon z: gap, radius would restyle the platform's look; the theme sets type, spacing and corners (an app's own colour is its accent)",
      ]
    `);
    expect(linted(app({}, [], {}, { messages: [{ version: "1.0", createSurface: { surfaceId: "a", catalogId: CATALOG_ID, components: 3 } }, { version: "1.0", createSurface: { surfaceId: "b", catalogId: CATALOG_ID, components: [1, null] } }] }))).toEqual([]);
  });

  it("lists that don't match their starting data", () => {
    expect(linted(app({ lists: 1 }))).toEqual(['lists: must look like {"<list key>": {"<field>": "<type>"}}']);
    const lists = { meals: { name: "text", kcal: "numbr", n: "number", constructor: "text" }, meal: { a: "text" }, zzzzzzzz: {}, odd: 3 };
    const meals: unknown[] = [{ id: "1", at: 1, name: "a", kcal: "x", n: 1, nmae: "b" }, { n: "two", nmae: "c", toString: 1 }, { n: "three" }, 5, 6];
    expect(linted(app({ lists, sample: ["meals"] }, [], { meals, odd: [] }))).toMatchInlineSnapshot(`
      [
        "lists meals: kcal has an unknown type "numbr"; did you mean number?",
        "lists meals: item 0 has "nmae", which isn't in its shape; did you mean name?",
        "lists meals: item 1 n is "two", not number",
        "lists meals: item 1 has "toString", which isn't in its shape; use name, kcal, n, constructor",
        "lists meals: item 3 isn't an object",
        "lists meal: the starting data has no list "meal"; did you mean meals?",
        "lists zzzzzzzz: the starting data has no list "zzzzzzzz"",
        "lists odd: must look like {"<field>": "<type>"}",
      ]
    `);
  });

  it("types and accepts", () => {
    expect(linted(app({ types: 1, accepts: 1 }))).toEqual(['types: must look like {"<list key>": "<type name>"}', 'accepts: must look like {"<list key>": {"text": "<field>", "url": "<field>", "file": "<field>", "date": "<field>"}}']);
    const meta = { lists: { a: { name: "text" } }, sample: ["b", "c"], types: { a: "task", b: 3, c: "nah", d: "task" }, accepts: { d: {}, b: 2, a: { txt: "name", url: "", text: 4, date: "nmae", file: "name" }, c: { text: "anything" } } };
    expect(linted(app(meta, [], { a: [], b: [], c: [] }))).toMatchInlineSnapshot(`
      [
        "types b: unknown type 3; use task, event, contact, note, place",
        "types c: unknown type "nah"; use task, event, contact, note, place",
        "types d: no list "d" in lists or the starting data; did you mean a?",
        "accepts d: no list "d" in lists or the starting data; did you mean a?",
        "accepts b: must look like {"text": "<field>", "url": "<field>", "file": "<field>", "date": "<field>"}",
        "accepts a: unknown role "txt"; did you mean text?",
        "accepts a: url must name a field",
        "accepts a: text must name a field",
        "accepts a: date is "nmae", which a doesn't have; did you mean name?",
      ]
    `);
  });

  it("starting rows no sample names are said once", () => {
    expect(linted(app({}, [], { rows: [{ id: "1" }] }))).toEqual(["rows: this list is kept as real content, rows and all; mark it sample (utopia.data.sample) if it is demo data"]);
  });
});
