// @no-shell
// Rows belong to a thing by id (packages/runtime/links.ts): two things with one name keep their own rows, a rename keeps them, and old data by name is linked when it is opened.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import { link, linked, linkId } from "@utopia/runtime/links";

type Row = Record<string, unknown>;
const pkg = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const open = (id: string, saved: Row, toasts: string[] = []) => {
  let kept: Row = saved;
  const p = pkg(id), rt = new AppRuntime(p, saved as never, { save: (d) => void (kept = d as Row), toast: (m) => void toasts.push(m), native: async () => undefined });
  return { p, rt, toasts, kept: () => kept, rows: (path: string) => (rt.read(path) ?? []) as Row[], calc: (e: unknown, scope = ROOT_SCOPE) => evaluate(e, { data: rt.read("") as never, functions: (rt as unknown as { fns: never }).fns, scope } as never) };
};
/** The app's data as it was saved before ids: at the version before, with these lists. */
const old = (id: string, lists: Row): Row => { const { $version, ...d } = initialData(pkg(id)) as Row; return { ...d, ...lists, ...(Number($version) > 1 && { $version: Number($version) - 1 }) }; };

describe("a name and an id", () => {
  const to = [{ id: "a", name: "Ana" }, { id: "b", name: "Ana" }, { id: "c", name: "Cy" }];
  it("a name means the only thing that has it, or the one that was picked; never one of two", () => {
    expect([linkId(to, "Cy"), linkId(to, "Ana"), linkId(to, "Ana", undefined, "b"), linkId(to, "Cy", undefined, "b"), linkId(to, "Dee"), linkId(to, "")]).toEqual(["c", "", "b", "c", "", ""]);
  });
  it("a row with an id is that thing's alone; a row with a name only is found by its name", () => {
    const list = [{ id: 1, who: "Ana", whoId: "a" }, { id: 2, who: "Ana" }, { id: 3, who: "Old name", whoId: "a" }, { id: 4 }];
    expect(linked(list, "who", "a", "Ana").map((r) => r.id)).toEqual([1, 2, 3]);
    expect(linked(list, "who", "b", "Ana").map((r) => r.id)).toEqual([2]);
    expect(linked(list, "who", "", "")).toEqual([]);
  });
  it("linking old rows keeps every row and field, and twice is the same as once", () => {
    const list = [{ id: 1, who: "Ana", n: 1 }, { id: 2, who: "Cy", n: 2 }, { id: 3, who: "Gone" }, { id: 4 }, "odd"], once = link(list, "who", to);
    expect(once).toEqual([{ id: 1, who: "Ana", n: 1 }, { id: 2, who: "Cy", n: 2, whoId: "c" }, { id: 3, who: "Gone" }, { id: 4 }, "odd"]);
    expect(link(once, "who", to)).toEqual(once);
  });
});

/** Every app that ties a list to a thing: the list, its field, the things, the field with their name; `trip`: only within one trip. */
const APPS: [id: string, rows: string, field: string, to: string, by: string, extra?: Row][] = [
  ...["billable-hours", "invoice-simple-bills"].flatMap((id): [string, string, string, string, string][] => [[id, "entries", "client", "clients", "name"], [id, "entries", "project", "projects", "name"], [id, "invoices", "client", "clients", "name"], [id, "expenses", "client", "clients", "name"], [id, "projects", "client", "clients", "name"]]),
  ["book-notes", "notes", "book", "books", "title"], ["reading-log", "sessions", "book", "books", "title"], ["notes", "quotes", "book", "books", "title"],
  ["kid-bank", "tx", "kid", "kids", "name"], ["trip-pot", "costs", "paid", "people", "name"], ["travel", "spend", "who", "people", "name", { trip: "t1" }],
  ["money", "expenses", "account", "accounts", "name"], ["envelope-budget", "transactions", "account", "accounts", "name"],
  ["learning-lab", "reviews", "student", "students", "name"], ["learning-lab", "attempts", "student", "students", "name"], ["nutri-meal-plan-week", "shop", "recipe", "recipes", "name"]
];
describe("data saved by name", () => {
  it.each(APPS)("%s: %s.%s", async (id, rows, field, to, by, extra = {}) => {
    const things = [{ id: "one", [by]: "Only", ...extra }, { id: "twin1", [by]: "Twin", ...extra }, { id: "twin2", [by]: "Twin", ...extra }];
    const saved = [{ id: "r1", [field]: "Only", keep: 1, ...extra }, { id: "r2", [field]: "Twin", keep: 2, ...extra }, { id: "r3", [field]: "Nobody", keep: 3, ...extra }, { id: "r4", [field]: "", keep: 4, ...extra }];
    await loadTypes(pkg(id)); // as the app does when it opens: a computed value may call one of the libraries that load then
    const app = open(id, old(id, { [to]: things, [rows]: saved })), now = app.rows(`/${rows}`), alone = rows === to ? 0 : 1;
    expect(app.rt.failures).toEqual([]);
    expect(now).toEqual(saved.map((r, i) => (i === 0 && alone ? { ...r, [`${field}Id`]: "one" } : r)));
    const of = (t: Row) => linked(now, field, t.id, t[by]).map((r) => r.id);
    expect(things.map(of)).toEqual([["r1"], ["r2"], ["r2"]]); // what each showed before, by name
  });
  it("people of another trip are other people", () => {
    const app = open("travel", old("travel", { people: [{ id: "m1", trip: "t1", name: "Ana" }, { id: "m4", trip: "t2", name: "Ana" }], spend: [{ id: "s1", trip: "t2", who: "Ana", amt: 5 }] }));
    expect(app.rows("/spend")[0].whoId).toBe("m4");
  });
});

describe("two things with one name", () => {
  it("each client's hours are their own, and a new name keeps them", async () => {
    const app = open("billable-hours", old("billable-hours", { clients: [{ id: "c1", name: "Sam", email: "", currency: "USD", rate: 10 }], projects: [], entries: [{ id: "e1", task: "Old", client: "Sam", project: "", hours: 2, rate: 10, date: "2026-12-01", invoiced: false }], invoices: [], expenses: [] }));
    await app.rt.call("newClient"); app.rt.write("/cd/name", "Sam"); await app.rt.call("saveClient");
    const second = app.rows("/clients").find((c) => c.id !== "c1")!.id;
    await app.rt.call("newEntry"); await app.rt.call("pickEdClient", { id: second, name: "Sam", rate: 5 }); app.rt.write("/ed/task", "New"); app.rt.write("/ed/hours", 1); await app.rt.call("saveEntry");
    const of = (id: unknown) => linked(app.rows("/entries"), "client", id, "Sam").map((r) => r.task);
    expect([of("c1"), of(second)]).toEqual([["Old"], ["New"]]);
    await app.rt.call("editClient", { id: "c1" }); app.rt.write("/cd/name", "Sam Lee"); await app.rt.call("saveClient");
    expect(app.rows("/entries").map((e) => [e.task, e.client])).toEqual([["New", "Sam"], ["Old", "Sam Lee"]]);
  });
  it("a book's notes, sessions and quotes are its own", async () => {
    const books = [{ id: "b1", title: "Poems", page: 5, shelf: "Reading" }, { id: "b2", title: "Poems", page: 7, shelf: "Reading" }];
    const r = open("reading-log", old("reading-log", { books, sessions: [] }));
    await r.rt.call("log"); await r.rt.call("pick_book", { id: "b2", title: "Poems" }); r.rt.write("/draft/pages", 10); await r.rt.call("log_save");
    expect(r.rows("/sessions").map((s) => s.bookId)).toEqual(["b2"]);
    expect(r.rows("/books").map((b) => b.page)).toEqual([5, 17]);
    const n = open("notes", old("notes", { books, quotes: [] }));
    await n.rt.call("quote_new"); n.rt.write("/qd/pick", ["b2"]); n.rt.write("/qd/note", "Hm"); await n.rt.call("quote_save");
    expect(n.rows("/quotes").map((q) => [q.book, q.bookId])).toEqual([["Poems", "b2"]]);
    const k = open("book-notes", old("book-notes", { books, notes: [] }));
    await k.rt.call("book_open", { id: "b1" }); await k.rt.call("note_for"); k.rt.write("/draft/note", "A long enough thought"); k.rt.write("/draft/page", 3); await k.rt.call("save");
    expect(k.rows("/view/bnotes")).toHaveLength(1);
    await k.rt.call("book_open", { id: "b2" });
    expect(k.rows("/view/bnotes")).toHaveLength(0);
  });
  it("removing one planned recipe leaves the other one's shopping", async () => {
    const recipes = [{ id: "r1", name: "Soup" }, { id: "r2", name: "Soup" }], ingredients = [{ id: "i1", recipe: "Soup", recipeId: "r1", item: "leek", qty: "" }, { id: "i2", recipe: "Soup", recipeId: "r2", item: "corn", qty: "" }];
    const app = open("nutri-meal-plan-week", old("nutri-meal-plan-week", { recipes, ingredients, meals: [], shop: [] })), plan = (id: string) => app.rt.call("plan_recipe", { id, name: "Soup", slot: "Dinner", prep: 1, kcal: 1, protein: 1, carbs: 1, fat: 1 });
    await plan("r1"); await plan("r2");
    await app.rt.call("plan_edit", { id: app.rows("/meals").find((m) => m.recipeId === "r1")!.id }); await app.rt.call("plan_rm");
    expect(app.rows("/shop").map((s) => s.item)).toEqual(["corn"]);
  });
  it("a renamed student and a renamed account keep what they did", async () => {
    const s = open("learning-lab", old("learning-lab", { students: [{ id: "st1", name: "Ada" }], reviews: [{ id: "r1", student: "Ada", card: "c1", date: "2026-12-01", q: 4 }] }));
    await s.rt.call("edit_student", { id: "st1" }); s.rt.write("/draft/student/name", "Ada L"); await s.rt.call("save_student");
    expect(linked(s.rows("/reviews"), "student", "st1", s.rows("/students")[0].name)).toHaveLength(1);
    const m = open("money", old("money", { accounts: [{ id: "a1", name: "Bank", kind: "Asset", balance: 1, cur: "USD", base: 1 }], expenses: [{ id: "e1", name: "Tea", amount: 2, cat: "Food", date: "2026-12-01", account: "Bank", cleared: false }] }));
    await m.rt.call("edit_acct", { id: "a1" }); m.rt.write("/adraft/name", "Main"); await m.rt.call("save_acct");
    await m.rt.call("reconcile", { id: "a1" });
    expect(m.rt.read("/view/rec/open")).toBe(1);
  });
});

describe("a name that is the key (a picker shows only the name)", () => {
  it.each([
    ["my-day", "projects", "proj_new", "/pdraft/name", "proj_save"], ["where-to-eat", "options", "", "/draft/opt", "addOption"], ["where-to-eat", "people", "", "/draft/person", "addPerson"],
    ["trip-pot", "people", "", "/draft/person", "addPerson"], ["kid-bank", "kids", "", "/draft/kid", "addKid"], ["money", "accounts", "new_acct", "/adraft/name", "save_acct"], ["envelope-budget", "accounts", "new_acct", "/adraft/name", "save_acct"],
    ["money", "budgets", "", "/cdraft/name", "add_cat"], ["envelope-budget", "envelopes", "new", "/draft/name", "save"]
  ])("%s: a second one in %s is refused, and says so", async (id, list, start, path, save) => {
    const app = open(id, initialData(pkg(id)) as Row), has = app.rows(`/${list}`), name = has[0].name ?? has[0].cat;
    if (start) await app.rt.call(start);
    app.rt.write(path, name); await app.rt.call(save);
    expect(app.rows(`/${list}`)).toHaveLength(has.length);
    expect(app.toasts.join()).toMatch(/already/);
    if (start) await app.rt.call(start);
    app.rt.write(path, "Something new"); await app.rt.call(save);
    expect(app.rows(`/${list}`)).toHaveLength(has.length + 1);
  });
  it("a trip takes a name once, another trip may have it too", async () => {
    const app = open("travel", initialData(pkg("travel")) as Row), n = () => app.rows("/people").length, was = n();
    app.rt.write("/ui/trip", "t1"); app.rt.write("/ui/pn", "Cy"); await app.rt.call("add_person");
    expect(n()).toBe(was);
    app.rt.write("/ui/trip", "t2"); app.rt.write("/ui/pn", "Cy"); await app.rt.call("add_person");
    expect(n()).toBe(was + 1);
  });
});
