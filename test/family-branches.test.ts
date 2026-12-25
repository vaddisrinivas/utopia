// What derive() hands the parts today, for each kind of field and variant, so it can be split without changing an app.
import { describe, expect, it } from "vitest";
import { derive, type Field, type Variant } from "@utopia/ai/family";

type O = Record<string, any>;
const f = (key: string, type: Field["type"], over: Partial<Field> = {}): Field => ({ key, type, label: key[0].toUpperCase() + key.slice(1), ...over });
const TITLE = f("title", "text");
const variant = (over: Partial<Variant> = {}): Variant => ({ family: "x", id: "a", name: "A", icon: "i", color: "#1", desc: "d", item: "row", items: "rows", fields: [TITLE], seed: [], ...over });
const d = (fields: Field[] = [TITLE], over: Partial<Variant> = {}): O => derive(variant({ fields, ...over }));
const pick = (o: O, ...keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k]]));
const P = (path: string) => ({ "@path": path });
const C = (fn: string, args: O = {}) => ({ "@call": fn, args });
const count = { id: "st_count", component: "Stat", label: "Rows", value: P("/view/s/count") };

describe("derive", () => {
  it("one text field and no rows: the whole answer", () => {
    const out = d();
    const nodes = [{ id: "floor", kind: "plane", size: [3, 3], rotation: [-90, 0, 0], material: { preset: "matte", color: "raised" } }];
    const input = { id: "in_title", component: "TextField", label: "Title", variant: "shortText", value: P("/draft/title"), "@checks": [{ condition: C("required", { value: P("/draft/title") }), message: "Title is required" }] };
    expect(JSON.parse(JSON.stringify(out))).toStrictEqual(JSON.parse(JSON.stringify({
      vegaX: "title", vegaXType: "nominal", chartHow: "sum", everyExpr: "", sceneNodes: nodes, arNodes: [{ ...nodes[0], size: [0.75, 0.75] }], scoreItem: { title: "Run" }, nextItem: { title: P("/ui/row/title") },
      ocrInto: "title", quickOk: true, quickHint: "e.g. row tomorrow", widgetLines: [{ label: "Rows", value: "/view/s/count" }], homeLines: [{ label: "Rows", value: "/view/s/count" }],
      stats: [count], statIds: ["st_count"], widgetStats: [{ label: "Rows", value: "/view/s/count" }],
      app: "A", id: "a", items: "rows", item: "row", Items: "Rows", Item: "Row", many: "rows", byWhat: "By undefined", AddItem: "Row", kind: "list", desc: "d",
      title: "title", titleLabel: "Title", numUnit: "", today: C("today"), sortKey: "title", sortDesc: false, meta: [], inputs: [input], inputIds: ["in_title"], photoOk: true, placeOk: true, gridMeta: [],
      blankItem: { title: "New row" }, draft: { title: "" }, fromDraft: { title: P("/draft/title") }, shape: { title: "text" }, seed: [], fieldLabels: { title: "Title" },
      placeholder: "New row", searchPlaceholder: "Find rows…", shareLabel: "Share rows", editLabel: "Edit row", deleteLabel: "Delete row",
      people: C("pluck", { list: P("/view/list"), field: "title" }), sortOptions: [{ label: "Title", value: "title" }], descExpr: false, rowCtx: { id: P("id"), title: P("title") }, rowItem: { title: P("/$event/title") },
    })));
  });

  it("names, seed rows and words", () => {
    const out = d([TITLE, f("photo", "text"), f("place", "text"), f("folder", "text"), f("parent", "text")], { item: "bookmarked", items: "bookmarked_pages", seed: [{ title: "One", id: "own" }, { title: 3 }], tip: "t" });
    expect(pick(out, "many", "Items", "Item", "AddItem", "tip", "photoOk", "placeOk", "folderOk", "parentOk", "placeholder", "quickHint", "seed", "captionKey", "text2", "meta")).toEqual({
      many: "bookmarked_pages", Items: "Bookmarked_pages", Item: "Bookmarked", AddItem: "Add", tip: "t", photoOk: undefined, placeOk: undefined, folderOk: true, parentOk: true,
      placeholder: "e.g. One", quickHint: "e.g. One tomorrow", seed: [{ id: "own", title: "One" }, { id: "s2", title: 3 }], captionKey: "photo", text2: "photo", meta: ["photo", "place", "folder", "parent"],
    });
    expect([out.stats[0].label, out.inputs[0].placeholder, out.inputs[1].placeholder]).toEqual(["Bookmarked pages", "e.g. One", undefined]); // the tile says what it counts
    expect(d([TITLE], { plural: "people", seed: [{ title: 1 }] })).toMatchObject({ many: "people", Items: "People", searchPlaceholder: "Find people…", placeholder: "New row", quickHint: "e.g. row tomorrow" });
    expect(d([f("code", "number")]).quickOk).toBeUndefined();
    expect(d([f("code", "number")]).title).toBe("code");
  });

  it("how each field is entered", () => {
    const fields = [TITLE, f("note", "longtext", { unit: "w" }), f("kg", "number", { unit: "kg" }), f("pct", "number", { min: 1, max: 101, as: "big" }), f("low", "number", { max: 100 }), f("wide", "number", { max: 101 }),
      f("on", "bool", { unit: "x" }), f("day", "date"), f("pick", "choice", { options: ["a"] }), f("none", "choice", { options: [] }),
      f("from", "number", { as: "wave", with: "to", unit: "s", max: 9 }), f("to", "number", { as: "skip" }), f("bare", "number", { as: "wave", with: "ghost" }), f("x", "number", { as: "pad", with: "y", min: -1, max: 1 }), f("y", "number", { as: "skip", min: -2, max: 2 })];
    const out = d(fields);
    const byId = Object.fromEntries(out.inputs.map((i: O) => [i.id, i]));
    expect(out.inputIds).toEqual(["title", "note", "kg", "pct", "low", "wide", "on", "day", "pick", "none", "from", "bare", "x"].map((k) => `in_${k}`));
    expect(byId.in_note).toEqual({ id: "in_note", component: "TextField", label: "Note (w)", variant: "longText", value: P("/draft/note") });
    expect(byId.in_kg).toEqual({ id: "in_kg", component: "TextField", label: "Kg (kg)", variant: "number", value: P("/draft/kg") });
    expect(byId.in_pct).toEqual({ id: "in_pct", component: "Slider", label: "Pct", min: 1, max: 101, steps: 100, size: "large", value: P("/draft/pct") });
    expect(byId.in_low).toEqual({ id: "in_low", component: "Slider", label: "Low", min: 0, max: 100, steps: 100, value: P("/draft/low") });
    expect(byId.in_wide.component).toBe("TextField");
    expect(byId.in_on).toEqual({ id: "in_on", component: "CheckBox", label: "On", value: P("/draft/on") });
    expect(byId.in_day).toEqual({ id: "in_day", component: "DateTimeInput", enableDate: true, quick: false, label: "Day", value: P("/draft/day") });
    expect(byId.in_pick).toEqual({ id: "in_pick", component: "ChoicePicker", displayStyle: "chips", label: "Pick", value: P("/draft/pick"), options: [{ label: "a", value: "a" }] });
    expect(byId.in_from).toMatchObject({ component: "Waveform", label: "From – To (s)", max: 9, start: P("/draft/from"), end: P("/draft/to") });
    expect([byId.in_from.peaks.length, byId.in_from.peaks[0], byId.in_from.peaks[1]]).toEqual([48, 0.25, 0.69]);
    expect(byId.in_bare.label).toBe("Bare – undefined");
    expect(byId.in_x).toEqual({ id: "in_x", component: "Pad", label: "X, Y", min: -1, max: 1, yMin: -2, yMax: 2, x: P("/draft/x"), y: P("/draft/y") });
    expect(pick(out, "draft", "blankItem", "fromDraft")).toMatchObject({ draft: { kg: 0, pct: 1, on: false, pick: ["a"], none: [""], day: "" }, blankItem: { title: "New row", kg: 0, pct: 1, on: false, pick: "a", none: "" }, fromDraft: { pick: C("first", { value: P("/draft/pick") }), kg: P("/draft/kg") } });
    expect(out.gridMeta).toEqual([{ field: "kg", label: "Kg", editable: "number", total: "sum" }, { field: "pct", label: "Pct", editable: "number", total: "sum" }, { field: "low", label: "Low", editable: "number", total: "sum" }, { field: "wide", label: "Wide", editable: "number", total: "sum" }, { field: "day", label: "Day" }]); // five at most
    expect(out.sortOptions.map((o: O) => o.value)).toEqual(["title", "kg", "pct", "low", "wide", "day", "pick", "from", "bare", "x"]);
  });

  it("the grid: checks, other types, and numbers that are not totalled", () => {
    const fields = [TITLE, f("day", "date"), f("n", "number", { sum: false }), f("on", "bool")];
    expect(d(fields).gridMeta).toEqual([{ field: "day", label: "Day" }, { field: "n", label: "N", editable: "number" }, { field: "on", label: "On", editable: "check" }]);
    expect(d([TITLE, f("sub", "text")]).gridMeta).toEqual([{ field: "sub", label: "Sub", editable: true }]);
    for (const w of ["signed", "currency", "refunds"]) expect(d([TITLE, f("n", "number")], { with: [w] }).gridMeta).toEqual([{ field: "n", label: "N", editable: "number" }]);
    expect(d([TITLE, f("n", "number")], { with: ["photo"] }).gridMeta[0].total).toBe("sum");
  });

  it("a number: totals, averages and their short names", () => {
    const out = d([TITLE, f("km", "number", { unit: "km" }), f("other", "number")]);
    expect(out.stats).toEqual([count, { id: "st_total", component: "Stat", label: "Total Km", value: P("/view/s/total"), caption: "km" }, { id: "st_avg", component: "Stat", label: "Avg Km", value: P("/view/s/avg"), caption: "km" }]);
    expect(out.widgetStats).toEqual([{ label: "Rows", value: "/view/s/count" }, { label: "Total Km", value: "/view/s/total", unit: "km" }, { label: "Avg Km", value: "/view/s/avg", unit: "km" }]);
    expect(pick(out, "kind", "num", "numLabel", "numUnit", "num2", "num2Label", "totalLabel", "sumNum", "byWhat", "lone", "log", "counter", "hasNum", "altUnit", "timed", "healthType", "scoreItem")).toEqual({
      kind: "log", num: "km", numLabel: "Km", numUnit: "km", num2: "other", num2Label: "Other", totalLabel: "Total Km", sumNum: "km", byWhat: "Km by undefined", lone: true, log: true, counter: undefined, hasNum: true, altUnit: "mi", timed: undefined, healthType: undefined,
      scoreItem: { title: "Run", km: P("/$event/score"), other: 0 },
    });
    const long = d([TITLE, f("n", "number", { label: "Total distance run" })], { kind: "counter" });
    expect([long.stats[1], long.stats[2], long.totalLabel, long.counter]).toEqual([{ id: "st_total", component: "Stat", label: "Total", value: P("/view/s/total"), caption: "Total distance run" }, { id: "st_avg", component: "Stat", label: "Average", value: P("/view/s/avg"), caption: "Total distance run" }, "Total distance run", true]);
    expect(d([TITLE, f("n", "number", { label: "Total" })]).stats[1].label).toBe("Total");
    expect(d([TITLE, f("n", "number", { sum: false, avg: false })])).toMatchObject({ statIds: ["st_count"], sumNum: undefined, lone: true, byWhat: "By undefined", hasNum: true });
    expect(d([TITLE, f("n", "number")], { kind: "list" }).statIds).toEqual(["st_count", "st_avg"]);
    expect([d([f("n", "number")]).lone, d([TITLE, f("n", "number"), f("b", "bool")]).lone, d([TITLE, f("n", "number"), f("day", "date")]).lone]).toEqual([undefined, undefined, undefined]);
  });

  it("what a timer and the health data can fill", () => {
    for (const unit of ["h", "Hours", "hour"]) expect(d([f("n", "number", { unit })]).timed, unit).toEqual(C("round", { value: C("div", { a: P("/ui/ran"), b: 60 }), digits: 2 }));
    for (const unit of ["min", "mins", "Minutes"]) expect(d([f("n", "number", { unit })]).timed, unit).toEqual(P("/ui/ran"));
    expect([d([f("n", "number", { unit: "kg", label: "Weight" })]).healthType, d([f("n", "number", { unit: "kg", label: "kg" })]).healthType, d([f("n", "number", { unit: "kg", label: "Flour" })]).healthType, d([f("n", "number")]).altUnit]).toEqual(["weight", "weight", undefined, undefined]);
  });

  it("yes/no and choice fields", () => {
    const out = d([TITLE, f("done", "bool", { label: "Packed" }), f("kind", "choice", { label: "Type", options: ["a", "b"] })], { seed: [{ title: "x", kind: "b" }] });
    expect(out.stats).toEqual([count, { id: "st_done", component: "Stat", label: "Packed", value: C("formatString", { value: "${/view/s/done}/${/view/s/count}" }) }]);
    expect(out.widgetStats[1]).toEqual({ label: "Packed", value: "/view/s/done", of: "/view/s/count" });
    expect(out.homeLines).toEqual([{ label: "Rows", value: "/view/s/count" }]);
    expect(pick(out, "kind", "bool", "boolLabel", "choice", "choiceLabel", "choiceValues", "choiceOptions", "columnsData", "captionKey", "byWhat", "vegaX", "nextItem")).toEqual({
      kind: "checklist", bool: "done", boolLabel: "Packed", choice: "kind", choiceLabel: "Type", choiceValues: ["a", "b"], choiceOptions: [{ label: "All", value: "" }, { label: "a", value: "a" }, { label: "b", value: "b" }],
      columnsData: [{ name: "a", label: "a", value: "a" }, { name: "b", label: "b", value: "b" }], captionKey: "kind", byWhat: "By Type", vegaX: "kind", nextItem: { title: P("/ui/row/title"), done: false, kind: P("/ui/row/kind") },
    });
    expect([out.sceneNodes[1].kind, out.sortOptions.at(-1)]).toEqual(["box", { label: "Type", value: "kind" }]);
    const gap = d([f("done", "bool"), f("m", "number")]);
    expect([gap.title, gap.gridMeta.map((g: O) => g.field)]).toEqual(["done", ["m", "done"]]);
  });

  it("dates: past ones, ones ahead, an end date, and notes", () => {
    const past = d([TITLE, f("day", "date", { label: "Logged" }), f("out", "date", { label: "Out" }), f("memo", "longtext", { label: "Memo" }), f("km", "number")]);
    expect(pick(past, "date", "dateLabel", "end", "endLabel", "notes", "notesLabel", "ocrInto", "back", "future", "sortKey", "sortDesc", "vegaX", "vegaXType", "captionKey")).toEqual({
      date: "day", dateLabel: "Logged", end: "out", endLabel: "Out", notes: "memo", notesLabel: "memo", ocrInto: "memo", back: true, future: undefined, sortKey: "day", sortDesc: true, vegaX: "day", vegaXType: "temporal", captionKey: "day",
    });
    expect(past.stats).toEqual([count, { id: "st_total", component: "Stat", label: "Total Km", value: P("/view/s/total") }, { id: "st_week", component: "Stat", label: "This week", value: P("/view/s/week") }]);
    expect(past.descExpr).toEqual(C("or", { values: [C("eq", { a: P("/view/sortBy"), b: "day" }), C("eq", { a: P("/view/sortBy"), b: "km" })] }));
    expect(past.scoreItem).toMatchObject({ day: C("today"), memo: "" });
    const ahead = d([TITLE, f("due", "date")]);
    expect([ahead.future, ahead.back, ahead.sortDesc, ahead.descExpr, ahead.statIds, ahead.stats[1]]).toEqual([true, undefined, false, false, ["st_count", "st_soon"], { id: "st_soon", component: "Stat", label: "Next 7 days", value: P("/view/s/soon") }]);
    expect(ahead.nextItem.due).toEqual(C("nextDate", { date: P("/ui/row/due"), every: "" }));
    expect([ahead.repeat, ahead.anchorExpr, ahead.sameRow]).toEqual([undefined, undefined, undefined]);
  });

  it("a repeating row counts on from the day its series started", () => {
    const rep = (options: string[]) => f("repeat", "choice", { options });
    const out = d([TITLE, rep(["Never", "Daily", "Weekly", "Monthly", "Annually"]), f("due", "date")]);
    const is = (b: string, then: string, other: unknown) => C("if", { condition: C("eq", { a: P("/ui/row/repeat"), b }), then, else: other });
    const every = is("Daily", "day", is("Weekly", "week", is("Monthly", "month", is("Annually", "year", ""))));
    const date = P("/ui/row/due"), anchor = P("/ui/row/anchor"), blank = C("isEmpty", { value: date });
    const from = (days: unknown) => C("addDays", { date: C("if", { condition: blank, then: C("today"), else: date }), days });
    const next = C("if", { condition: blank, then: C("nextDate", { date, every }), else: C("nextDate", { date: P("/ui/anchor"), every, from: from(C("if", { condition: C("eq", { a: P("/ui/row/repeat"), b: "Monthly" }), then: 7, else: 0 })) }) });
    expect([out.repeat, out.everyExpr]).toEqual(["repeat", every]);
    expect(out.sameRow).toEqual({ title: P("/ui/row/title"), due: next });
    expect(out.nextItem.due).toEqual(next);
    expect(out.anchorExpr).toEqual(C("if", { condition: C("isEmpty", { value: anchor }), then: date, else: C("if", { condition: C("eq", { a: C("nextDate", { date: anchor, every, from: from(-1) }), b: date }), then: anchor, else: date }) }));
    const weekly = d([TITLE, rep(["every week", "year", "day"]), f("due", "date")]);
    expect(weekly.sameRow.due.args.else.args.from.args.days).toBe(0);
    expect(weekly.everyExpr.args.then).toBe("week");
    expect(d([TITLE, rep(["Weekly"])])).toMatchObject({ repeat: "repeat", sameRow: undefined, anchorExpr: undefined });
    expect(d([TITLE, f("repeat", "text")]).repeat).toBeUndefined();
  });
});
