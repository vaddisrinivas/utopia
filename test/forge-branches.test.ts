// What forge() lays out today for each kind of spec, every branch, so it can be simplified without changing apps.
// Words like "plant", "trip", "client" or "wine" in the id and names switch device features on; the plain spec avoids them all.
import { describe, expect, it } from "vitest";
import { forge, type Field, type Spec } from "@utopia/ai/forge";
import { validatePackage } from "@utopia/runtime/package";

type O = Record<string, any>;
const f = (key: string, type: Field["type"], over: Partial<Field> = {}): Field => ({ key, type, label: key[0].toUpperCase() + key.slice(1), ...over });
const TITLE = f("title", "text");
const spec = (over: Partial<Spec> = {}): Spec => ({ id: "zz", name: "Zz", icon: "i", color: "#111111", desc: "d", item: "row", items: "rows", fields: [TITLE], seed: [{ title: "One" }], ...over });
const build = (over: Partial<Spec> = {}, kit = false): O => forge(spec(over), kit);
const screen = (p: O, n = 0): O[] => p.messages[n].createSurface.components;
const get = (p: O, id: string, n = 0) => screen(p, n).find((c) => c.id === id);
const kids = (p: O, id: string, n = 0) => get(p, id, n)?.children;
const acts = (p: O) => Object.keys(p.utopia.actions);
const P = (path: string) => ({ "@path": path });
const C = (fn: string, args: O) => ({ "@call": fn, args });
const fmt = (value: string) => C("formatString", { value });

describe("forge", () => {
  it("refuses a list key the app itself uses", () => {
    for (const items of ["view", "ui", "draft"]) expect(() => build({ items })).toThrow(`items name "${items}" is reserved`);
  });

  it("a plain list", () => {
    const p = build();
    expect({ ...p.utopia, actions: acts(p) }).toEqual({
      v: 1, id: "zz", icon: "i", color: "#111111", permissions: ["share"], actions: ["save", "edit", "remove", "cancel", "share", "new"],
      computed: { "/view/list": C("sort", { by: "title", desc: false, list: C("filter", { list: P("/rows"), search: P("/ui/q") }) }), "/view/s/count": C("length", { value: P("/rows") }) },
      lists: { rows: { title: "text" } }, widget: [{ label: "Rows", value: "/view/s/count" }], shares: ["rows"], sample: ["rows"], accepts: { rows: { text: "title" } },
    });
    expect(p.messages[0].createSurface.dataModel).toEqual({ rows: [{ id: "s1", title: "One" }], draft: { title: "" }, ui: { q: "", f: [""], editing: "", heard: "", added: "", found: {} }, view: {} });
    expect(screen(p).map((c) => c.id)).toEqual(["root", "head", "share", "share_i", "title", "add", "add_t", "stats", "st_count", "search", "list", "row", "r_body", "r_info", "r_title", "r_edit", "r_edit_t", "empty"]);
    expect([kids(p, "root"), kids(p, "stats"), kids(p, "r_body"), kids(p, "r_info")]).toEqual([["head", "stats", "search", "list", "empty"], ["st_count"], ["r_info", "r_edit"], ["r_title"]]);
    expect(screen(p, 1).map((c) => c.id)).toEqual(["root", "title", "in_title", "save", "save_t", "cancel", "cancel_t"]);
    expect([kids(p, "root", 1), kids(p, "root", 2)]).toEqual([["title", "in_title", "save", "cancel"], ["title", "in_title", "save", "del", "cancel"]]);
    expect([get(p, "title", 1)!.text, get(p, "title", 2)!.text, get(p, "del_t", 2)!.text, get(p, "add_t")!.text]).toEqual(["## New row", "## Edit row", "Delete row", "+ Row"]);
    expect(get(p, "in_title", 1)).toEqual({ id: "in_title", component: "TextField", label: "Title", variant: "shortText", value: P("/draft/title"), placeholder: "e.g. One", "@checks": [{ condition: C("required", { value: P("/draft/title") }), message: "Title is required" }] });
    expect(p.utopia.actions.new).toEqual([{ reset: "/draft" }, { set: "/ui/editing", to: "" }, { go: "add" }]);
    expect(p.utopia.actions.save).toEqual([{ if: C("isEmpty", { value: P("/draft/title") }), then: [{ toast: "Title is required" }], else: [
      { if: C("isEmpty", { value: P("/ui/editing") }), then: [{ add: "/rows", top: true, item: { title: P("/draft/title") } }], else: [{ patch: "/rows", id: P("/ui/editing"), with: { title: P("/draft/title") } }] },
      { native: "haptic" }, { reset: "/draft" }, { set: "/ui/editing", to: "" }, { back: true }, { toast: "Row saved" }] }]);
    expect([p.name, p.description, "category" in p.utopia, "hosts" in p.utopia]).toEqual(["Zz", "d", false, false]);
    expect(validatePackage(p, { v1: true }).errors).toEqual([]);
  });

  it("category, tip and a list key with spaces", () => {
    const p = build({ category: "Food", tip: "Try me", items: "my rows" });
    expect([p.utopia.category, get(p, "tip"), kids(p, "root").slice(0, 3)]).toEqual(["Food", { id: "tip", component: "Text", text: "Try me", variant: "caption" }, ["head", "tip", "stats"]]);
    expect("shares" in p.utopia).toBe(false);
  });

  it("no text field: the first field names the row", () => {
    const p = build({ fields: [f("n", "number"), f("m", "number")], seed: [{ n: 1 }] });
    expect([get(p, "r_title")!.text, p.utopia.accepts, get(p, "in_n", 1)!.placeholder, p.utopia.computed["/view/list"].args.by]).toEqual([fmt("**${n}**"), undefined, undefined, "n"]);
    expect(build({ seed: [] }).messages[1].createSurface.components.find((c: O) => c.id === "in_title").placeholder).toBeUndefined();
    expect(get(build({ seed: [{ title: 4 }] }), "in_title", 1)!.placeholder).toBeUndefined();
  });

  it("every kind of field: inputs, drafts, row line", () => {
    const fields = [TITLE, f("pick", "choice", { options: ["a", "b"] }), f("bare", "choice", { options: [] }), f("on", "bool"), f("day", "date", { label: "Logged" }), f("pct", "number", { min: 10, max: 110, unit: "%" }),
      f("low", "number", { max: 100 }), f("big", "number", { max: 1000, unit: "g" }), f("note", "longtext", { label: "Notes" })];
    const p = build({ fields, seed: [] });
    expect(p.messages[0].createSurface.dataModel.draft).toEqual({ title: "", pick: ["a"], bare: [""], on: false, day: "", pct: 10, low: 0, big: 0, note: "", remind: false });
    const input = (k: string) => get(p, `in_${k}`, 1);
    expect(input("pick")).toEqual({ id: "in_pick", component: "ChoicePicker", label: "Pick", displayStyle: "chips", value: P("/draft/pick"), options: [{ label: "a", value: "a" }, { label: "b", value: "b" }] });
    expect(input("on")).toEqual({ id: "in_on", component: "CheckBox", label: "On", value: P("/draft/on") });
    expect(input("day")).toEqual({ id: "in_day", component: "DateTimeInput", label: "Logged", enableDate: true, quick: false, value: P("/draft/day") });
    expect(input("pct")).toEqual({ id: "in_pct", component: "Slider", label: "Pct (%)", min: 10, max: 110, steps: 100, value: P("/draft/pct") });
    expect([input("low")!.component, input("low")!.min, input("low")!.steps]).toEqual(["Slider", 0, 100]);
    expect(input("big")).toEqual({ id: "in_big", component: "TextField", label: "Big (g)", variant: "number", value: P("/draft/big") });
    expect(input("note")!.variant).toBe("longText");
    expect(get(p, "r_meta")!.text).toEqual(fmt("${pick} · ${bare} · ${formatDate(value: ${day}, format: 'MMM d')} · ${pct} % · ${low} · ${big} g"));
    expect(kids(p, "r_info")).toEqual(["r_title", "r_meta"]);
    expect([p.utopia.actions.save[0].else[0].then[0].item.pick, p.utopia.permissions]).toEqual([C("first", { value: P("/draft/pick") }), ["share", "notify", "calendar", "microphone"]]);
    expect([acts(p).includes("dictate"), kids(p, "root", 1).slice(-7)]).toEqual([true, ["in_low", "in_big", "in_note", "f_dict", "f_remind", "save", "cancel"]]);
    expect(p.utopia.actions.dictate).toEqual([{ native: "dictate", into: "/ui/heard" }, { set: "/draft/note", to: C("concat", { values: [P("/draft/note"), C("if", { condition: C("isEmpty", { value: P("/draft/note") }), then: "", else: " " }), P("/ui/heard")] }) }]);
    expect(get(p, "f_dict_t", 1)!.text).toBe("Dictate notes");
  });

  it("a yes/no field makes a checklist", () => {
    const p = build({ fields: [TITLE, f("done", "bool", { label: "Packed" })] });
    expect(kids(p, "root")).toEqual(["head", "stats", "progress", "search", "list", "empty"]);
    expect([kids(p, "stats"), get(p, "st_done")]).toEqual([["st_count", "st_done"], { id: "st_done", component: "Stat", label: "Packed", value: fmt("${/view/s/done}/${/view/s/count}") }]);
    expect(get(p, "progress")).toEqual({ id: "progress", component: "Progress", value: P("/view/s/done"), max: P("/view/s/count"), label: fmt("${/view/s/done} of ${/view/s/count} packed") });
    expect([kids(p, "r_body"), get(p, "r_check")!["@accessibility"].label]).toEqual([["r_check", "r_info", "r_edit"], C("if", { condition: P("done"), then: "Done", else: "Not done" })]);
    expect(p.utopia.computed["/view/s/done"]).toEqual(C("count", { list: P("/rows"), where: { done: true } }));
    expect(p.utopia.widget[1]).toEqual({ label: "Packed", value: "/view/s/done", of: "/view/s/count" });
    expect(p.utopia.actions.toggle).toEqual([{ patch: "/rows", id: P("/$event/id"), with: { done: C("not", { value: P("/$event/v") }) } }, { native: "haptic" }]);
    const k = build({ fields: [TITLE, f("done", "bool", { label: "Packed" })] }, true);
    expect([get(k, "progress"), get(k, "yay")!.component, kids(k, "root").at(-1), k.messages[0].createSurface.dataModel.ui.day]).toEqual([
      { id: "progress", component: "Ring", value: P("/view/s/done"), max: C("if", { condition: P("/view/s/count"), then: P("/view/s/count"), else: 1 }), size: 92, label: fmt("${/view/s/done} of ${/view/s/count} packed") }, "Confetti", "yay", ""]);
  });

  it("a number makes a log; a counter adds one", () => {
    const fields = [TITLE, f("km", "number", { unit: "km" })];
    const log = build({ fields });
    expect([kids(log, "stats"), get(log, "st_total"), get(log, "st_avg")]).toEqual([["st_count", "st_total", "st_avg"],
      { id: "st_total", component: "Stat", label: "Total Km", value: P("/view/s/total"), caption: "km" }, { id: "st_avg", component: "Stat", label: "Avg Km", value: P("/view/s/avg"), caption: "km" }]);
    expect([log.utopia.computed["/view/s/total"], log.utopia.computed["/view/s/avg"]]).toEqual([C("round", { value: C("sum", { list: P("/rows"), field: "km" }), digits: 2 }), C("round", { value: C("avg", { list: P("/rows"), field: "km" }), digits: 1 })]);
    expect([log.utopia.widget[1], acts(log).includes("bump"), log.utopia.accepts, get(log, "r_inc")]).toEqual([{ label: "Total Km", value: "/view/s/total", unit: "km" }, false, undefined, undefined]);
    const counter = build({ fields: [TITLE, f("n", "number", { label: "Total reps" })], kind: "counter" });
    expect([get(counter, "st_total")!.label, "caption" in get(counter, "st_total")!, kids(counter, "r_body")]).toEqual(["Total reps", false, ["r_info", "r_inc", "r_edit"]]);
    expect(counter.utopia.actions.bump).toEqual([{ patch: "/rows", id: P("/$event/id"), with: { n: C("add", { a: P("/$event/v"), b: 1 }) } }, { native: "haptic" }]);
    const list = build({ fields, kind: "list" });
    expect([kids(list, "stats"), list.utopia.accepts]).toEqual([["st_count", "st_avg"], { rows: { text: "title" } }]);
    expect(acts(build({ kind: "counter" }))).not.toContain("bump");
  });

  it("a choice filters and charts", () => {
    const pick = f("kind", "choice", { label: "Type", options: ["a"] });
    const p = build({ fields: [TITLE, pick] });
    expect(get(p, "filters")).toEqual({ id: "filters", component: "ChoicePicker", displayStyle: "chips", value: P("/ui/f"), options: [{ label: "All", value: "" }, { label: "a", value: "a" }] });
    expect([p.utopia.computed["/view/chart"], get(p, "chart")]).toEqual([C("groupCount", { list: P("/rows"), field: "kind" }), { id: "chart", component: "Chart", title: "By Type", data: P("/view/chart") }]);
    expect([p.utopia.computed["/view/list"].args.list.args.where, kids(p, "root")]).toEqual([{ kind: P("/ui/f/0") }, ["head", "stats", "filters", "search", "list", "empty", "chart"]]);
    const k = build({ fields: [TITLE, pick, f("km", "number")] }, true);
    expect([k.utopia.computed["/view/chart"], get(k, "chart")]).toEqual([C("groupSum", { list: P("/rows"), by: "kind", field: "km" }), { id: "chart", component: "Plot", variant: "donut", title: "Km by Type", data: P("/view/chart") }]);
    expect([kids(k, "r_body"), get(k, "r_tag")]).toEqual([["r_info", "r_tag", "r_edit"], { id: "r_tag", component: "Badge", text: P("kind"), tone: "accent" }]);
    expect(get(k, "r_av")).toEqual({ id: "r_av", component: "Avatar", name: P("title"), size: 36 });
  });

  it("a date that looks back draws a trend and this week", () => {
    const date = f("day", "date", { label: "Logged" });
    const p = build({ fields: [TITLE, date] });
    const day = (days: number) => ({ day: C("addDays", { date: C("startOf", { date: C("today", {}), unit: "week" }), days }) }), week = { above: day(-1), below: day(7) }; // from its first day to its last
    expect([p.utopia.computed["/view/list"].args.by, p.utopia.computed["/view/list"].args.desc]).toEqual(["day", true]);
    expect([p.utopia.computed["/view/trend"], p.utopia.computed["/view/s/week"]]).toEqual([C("daily", { list: P("/rows"), date: "day", days: 14 }), C("count", { list: P("/rows"), ...week })]);
    expect([get(p, "trend"), get(p, "st_week")]).toEqual([{ id: "trend", component: "Chart", variant: "columns", title: "Last 2 weeks", data: P("/view/trend") }, { id: "st_week", component: "Stat", label: "This week", value: P("/view/s/week") }]);
    const k = build({ fields: [TITLE, date, f("km", "number", { unit: "km" })] }, true);
    expect([k.utopia.computed["/view/trend"].args.field, k.utopia.computed["/view/s/week"]]).toEqual(["km", C("round", { value: C("sum", { list: C("filter", { list: P("/rows"), ...week }), field: "km" }), digits: 2 })]);
    expect([get(k, "trend")!.title, get(k, "st_week")!.caption, kids(k, "stats")]).toEqual(["Km · last 2 weeks", "km", ["st_count", "st_total", "st_week"]]);
    expect([get(k, "heat"), kids(k, "root").at(-1)]).toEqual([{ id: "heat", component: "Heatmap", title: "Rows by day", data: P("/rows"), dateKey: "day", weeks: 12 }, "heat"]);
    const listed = build({ fields: [TITLE, date, f("km", "number", { unit: "km" })], kind: "list" });
    expect([listed.utopia.computed["/view/trend"].args.field, listed.utopia.computed["/view/s/week"].args.above, get(listed, "trend")!.title, "caption" in get(listed, "st_week")!]).toEqual([undefined, week.above, "Last 2 weeks", false]);
  });

  it("a date that looks ahead sorts soonest first, reminds and fills the calendar", () => {
    const p = build({ fields: [TITLE, f("due", "date")], seed: [] });
    expect([p.utopia.computed["/view/list"].args.desc, "/view/trend" in p.utopia.computed, p.utopia.computed["/view/s/soon"].args.below.due.args.days, get(p, "st_soon")!.label]).toEqual([false, false, 8, "Next 7 days"]);
    expect([p.utopia.permissions, p.utopia.accepts, get(p, "in_due", 1)!.quick]).toEqual([["share", "notify", "calendar"], { rows: { text: "title", date: "due" } }, true]);
    expect([kids(p, "root", 1), kids(p, "root", 2)]).toEqual([["title", "in_title", "in_due", "f_remind", "save", "cancel"], ["title", "in_title", "in_due", "f_remind", "f_cal", "save", "del", "cancel"]]);
    expect([get(p, "f_remind", 1)!.label, p.messages[0].createSurface.dataModel.draft.remind]).toEqual(["Remind me on the due", false]);
    expect(p.utopia.actions.save[0].else[1].then[0]).toEqual({ native: "notify", args: { title: fmt("Zz: ${/draft/title}"), body: "Zz reminder", at: P("/draft/due"), follows: true } });
    expect([p.utopia.actions.new[2], p.utopia.actions.calendar[0].native]).toEqual([{ set: "/draft/due", to: C("today", {}) }, "addEvent"]);
    const k = build({ fields: [TITLE, f("due", "date")] }, true);
    expect(get(k, "cal")).toEqual({ id: "cal", component: "Calendar", data: P("/rows"), dateKey: "due", value: P("/ui/day") });
  });

  it("things worth a photo", () => {
    const p = build({ item: "plant" });
    expect([p.utopia.permissions, p.utopia.lists.rows.photo, p.utopia.accepts.rows.file, kids(p, "r_body")]).toEqual([["share", "camera"], "image", "photo", ["r_photo", "r_info", "r_edit"]]);
    expect([get(p, "r_photo"), kids(p, "root", 1)]).toEqual([{ id: "r_photo", component: "Image", variant: "avatar", url: P("photo"), description: fmt("${title}") }, ["title", "f_photo", "f_shot", "in_title", "save", "cancel"]]);
    expect([p.utopia.actions.photo, p.utopia.actions.save[0].else[0].then[0].item.photo, p.messages[0].createSurface.dataModel.draft.photo]).toEqual([[{ native: "pickImage", args: { camera: true }, into: "/draft/photo" }], P("/draft/photo"), ""]);
    expect(kids(build({ item: "client plant" }, true), "r_body")).toEqual(["r_photo", "r_info", "r_edit"]); // no avatar beside a photo
    expect(acts(build({ item: "plant", fields: [TITLE, f("photo", "text")] }))).not.toContain("photo");
  });

  it("places", () => {
    const p = build({ item: "trip" });
    expect([p.utopia.permissions, kids(p, "root", 1), kids(p, "root", 2)]).toEqual([["share", "location", "web"], ["title", "in_title", "f_place", "f_here", "save", "cancel"], ["title", "in_title", "f_place", "f_here", "f_map", "save", "del", "cancel"]]);
    expect([acts(p).filter((a) => a === "here" || a === "map"), p.utopia.lists.rows, p.messages[0].createSurface.dataModel.draft.place]).toEqual([["here", "map"], { title: "text" }, ""]);
    expect(p.utopia.actions.map).toEqual([{ if: C("isEmpty", { value: P("/$event/lat") }), then: [{ toast: "No place saved for this one" }], else: [{ native: "openUrl", args: fmt("https://maps.google.com/?q=${/$event/lat},${/$event/lng}") }] }]);
    expect(acts(build({ item: "trip", fields: [TITLE, f("place", "text")] }))).not.toContain("here");
  });

  it("people", () => {
    const p = build({ item: "client" });
    expect([p.utopia.permissions, kids(p, "root", 1), kids(p, "root", 2)]).toEqual([["share", "contacts"], ["title", "in_title", "f_contact", "f_who", "save", "cancel"], ["title", "in_title", "f_contact", "f_who", "f_reach", "save", "del", "cancel"]]);
    expect([acts(p).filter((a) => ["who", "call", "text"].includes(a)), p.messages[0].createSurface.dataModel.draft.contact, p.utopia.actions.save[0].else[0].then[0].item.contact]).toEqual([["who", "call", "text"], "", P("/draft/contact")]);
    expect(get(build({ item: "client" }, true), "r_av")!.component).toBe("Avatar");
    expect(acts(build({ item: "client", fields: [TITLE, f("contact", "text")] }))).not.toContain("who");
  });

  it("scanning a code, and looking the name up where there is an open database", () => {
    const wine = build({ item: "wine" });
    expect([wine.utopia.permissions, wine.utopia.hosts, wine.utopia.lists.rows.code]).toEqual([["share", "camera", "web"], ["openfoodfacts.org"], "text"]);
    expect(wine.utopia.actions.scan.slice(0, 3)).toEqual([{ native: "scan", into: "/draft/code" }, { native: "haptic" }, { native: "fetch", args: { url: fmt("https://world.openfoodfacts.org/api/v2/product/${/draft/code}.json?fields=product_name") }, into: "/ui/found" }]);
    expect(wine.utopia.actions.scan[3].then).toEqual([{ set: "/draft/title", to: P("/ui/found/product/product_name") }, { toast: fmt("Found ${/ui/found/product/product_name}") }]);
    expect([kids(wine, "root", 1), kids(wine, "root", 2)]).toEqual([["title", "f_photo", "f_shot", "f_code", "f_scan", "in_title", "save", "cancel"], ["title", "f_photo", "f_shot", "f_code", "f_scan", "f_look", "in_title", "save", "del", "cancel"]]);
    expect([wine.messages[0].createSurface.dataModel.draft.code, wine.utopia.actions.save[0].else[0].then[0].item.code, acts(wine).includes("look")]).toEqual(["", P("/draft/code"), true]);
    const book = build({ item: "book" });
    expect([book.utopia.hosts, book.utopia.actions.scan[2].args.url]).toEqual([["openlibrary.org"], fmt("https://openlibrary.org/isbn/${/draft/code}.json")]);
    for (const item of ["parcel", "tool library"]) {
      const p = build({ item });
      expect([p.utopia.hosts, p.utopia.actions.scan], item).toEqual([undefined, [{ native: "scan", into: "/draft/code" }, { native: "haptic" }]]);
    }
    expect(acts(build({ item: "booking" }))).not.toContain("scan");
    expect(acts(build({ item: "client parcel" }))).not.toContain("scan");
  });

  it("what a share can fill", () => {
    const link = build({ fields: [TITLE, f("url", "text"), f("n", "number")] });
    expect(link.utopia.accepts).toEqual({ rows: { text: "title", url: "url" } });
    expect(build({ accepts: { url: "title" } }).utopia.accepts).toEqual({ rows: { url: "title" } });
    expect(build({ fields: [f("pick", "choice", { options: ["a"] })] }).utopia.accepts).toBeUndefined();
  });
});
