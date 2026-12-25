// @no-shell
// The flagship Notes app (ADR 0027 row 1), driven through its own actions: capture, templates, search and filters, the Trash, the checklist,
// books and highlights, and the data it absorbs from the older Notes, Quick Pad and Book Notes. All data is made up.
import { compile } from "../scripts/lib/catalog";
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import type { JsonObject } from "@utopia/a2ui/types";
beforeAll(() => loadTypes(notes)); // Notes counts its week by the calendar: the date library is there before the app opens, as on the screen (useApp starts it again once it is in)

type Row = Record<string, unknown>;
const load = (id: string) => compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const notes = load("notes");

function open(saved?: JsonObject, linked?: JsonObject) {
  const toasts: string[] = [], shared: unknown[] = [];
  const rt = new AppRuntime(notes, saved, { toast: (m) => toasts.push(m), linked: linked ? () => linked : undefined, native: async (k, a) => (k === "share" ? void shared.push(a) : k === "unlock" ? true : undefined) });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = (p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data);
  return { rt, toasts, shared, act, set, v };
}
const titles = (rows: unknown) => (rows as Row[]).map((r) => r.title);

describe("Notes", () => {
  it("passes the app linter", () => expect(lint(notes)).toEqual([]));

  it("opens with real sample notes, a folder tree, templates and books", () => {
    const a = open();
    expect((a.v("view/pinned") as Row[]).length).toBeGreaterThan(2);
    expect(a.v("view/s/count")).toBe(13);
    expect(a.v("view/s/trash")).toBe(1);
    expect((a.v("templates") as Row[]).length).toBeGreaterThanOrEqual(8);
    expect((a.v("view/folders") as Row[]).map((f) => f.value)).toContain("Work/Projects");
    expect(a.v("view/s/books")).toBe(5);
    expect(a.rt.failures).toEqual([]);
  });

  it("quick capture lands in the Quick folder; a long jot keeps its whole text", async () => {
    const a = open();
    await a.act("quick");
    expect(a.toasts.at(-1)).toBe("Type a note first");
    await a.set("/ui/quick", "Book the dentist");
    await a.act("quick");
    const first = (a.v("pages") as Row[])[0];
    expect(first).toMatchObject({ title: "Book the dentist", folder: "Quick", tags: ["Quick"], body: "", trashed: false });
    const long = "Call the landlord about the leak under the sink and ask when someone can come round to look";
    await a.set("/ui/quick", long);
    await a.act("quick");
    expect((a.v("pages") as Row[])[0]).toMatchObject({ title: `${long.slice(0, 48)}…`, body: long });
    expect(a.v("ui/quick")).toBe("");
  });

  it("+ Note makes a blank page and opens it; a template makes one with its title, date, tags and text", async () => {
    const a = open();
    await a.act("new");
    expect(a.rt.current).toBe("page");
    expect((a.v("pages") as Row[])[0]).toMatchObject({ title: "", children: [], parent: "", archived: false, trashed: false });
    expect(a.v("ui/open")).toBe((a.v("pages") as Row[])[0].id);
    await a.act("back");
    await a.act("tpl", { icon: "🗓️", title: "Meeting", stamp: true, body: "## Agenda\n- ", tags: ["Work"], day: "2026-12-12" });
    expect(a.rt.current).toBe("page");
    expect((a.v("pages") as Row[])[0]).toMatchObject({ title: "Meeting — Dec 12", tags: ["Work"], body: "## Agenda\n- ", archived: false, trashed: false });
    const first = (a.v("pages") as Row[])[0].id;
    await a.act("back");
    await a.act("new_sub", { parent: first });
    expect((a.v("pages") as Row[])[0]).toMatchObject({ parent: first });
    expect(a.rt.failures).toEqual([]);
  });

  it("search, tag and folder filters narrow the list; pinned notes sort apart", async () => {
    const a = open();
    await a.set("/ui/tag", ["Work"]);
    expect(titles(a.v("view/pinned"))).toEqual(["Launch plan"]);
    expect(titles(a.v("view/rest"))).toEqual(["Team sync — Dec 9"]);
    await a.set("/ui/tag", [""]);
    await a.set("/ui/folder", ["Personal"]);
    expect(titles(a.v("view/rest"))).toContain("Lemon pasta"); // a folder holds the folders inside it
    await a.set("/ui/folder", [""]);
    await a.set("/ui/q", "plumber");
    expect(titles(a.v("view/rest"))).toEqual(["Call the plumber"]);
    await a.set("/ui/q", "");
    await a.set("/settings/sort", "title");
    expect(titles(a.v("view/rest"))[0]).toBe("Call the plumber");
    await a.set("/ui/arch", true);
    expect(titles(a.v("view/rest"))).toEqual(["Old wifi router settings"]);
  });

  it("the Trash: delete keeps the note, restore brings it back, delete for good takes its checklist too", async () => {
    const a = open();
    await a.act("open", { id: "p2", locked: false, body: "x" });
    expect(a.rt.current).toBe("page");
    await a.act("trash");
    expect(a.v("view/s/trash")).toBe(2);
    expect(titles(a.v("view/live"))).not.toContain("Groceries");
    await a.act("restore", { id: "p2" });
    expect(titles(a.v("view/live"))).toContain("Groceries");
    await a.act("open", { id: "p2", locked: false, body: "x" });
    await a.act("trash");
    await a.act("purge", { id: "p2" });
    expect((a.v("pages") as Row[]).some((p) => p.id === "p2")).toBe(false);
    expect((a.v("checks") as Row[]).some((c) => c.page === "p2")).toBe(false);
    await a.act("empty_trash");
    expect(a.v("view/s/trash")).toBe(0);
    expect(a.rt.failures).toEqual([]);
  });

  it("a note's checklist: add, tick, count, clear the ticked", async () => {
    const a = open();
    await a.act("open", { id: "p2", locked: false, body: "" });
    expect([a.v("view/s/ck_done"), a.v("view/s/ck_total")]).toEqual([1, 4]);
    await a.act("check_add");
    expect(a.toasts.at(-1)).toBe("Type an item first");
    await a.set("/ui/check", "Eggs");
    await a.act("check_add");
    expect(a.v("view/s/ck_total")).toBe(5);
    await a.act("check_toggle", { id: "c1", done: false });
    expect(a.v("view/s/ck_done")).toBe(2);
    await a.act("check_clear");
    expect([a.v("view/s/ck_done"), a.v("view/s/ck_total")]).toEqual([0, 3]);
  });

  it("pin, archive, duplicate, [[links]] and backlinks", async () => {
    const a = open();
    await a.act("pin_row", { id: "p3", pinned: false });
    expect(titles(a.v("view/pinned"))).toContain("Journal — Dec 10");
    await a.act("open", { id: "p1", locked: false, body: "" });
    expect(titles(a.v("view/backlinks"))).toEqual(["Welcome to Notes", "Team sync — Dec 9"]);
    await a.act("duplicate");
    expect((a.v("pages") as Row[])[0].title).toBe("Launch plan (copy)");
    await a.act("open", { id: "p4", locked: false, body: "" });
    await a.act("archive");
    expect(titles(a.v("view/live"))).not.toContain("App ideas");
    expect((a.v("pages") as Row[]).find((r) => r.id === "p1")).toMatchObject({ parent: "" });
    expect((a.v("pages") as Row[]).find((r) => r.id === "p5")).toMatchObject({ parent: "p1" }); // Team sync sits inside Launch plan
  });

  it("a locked note asks before it opens; the export leaves it out", async () => {
    const a = open();
    await a.act("open", { id: "p10", locked: true, body: "secret" });
    expect(a.rt.current).toBe("page");
    await a.act("export_all");
    const text = String(a.shared.at(-1));
    expect(text).toContain("# 🚀 Launch plan");
    expect(text).not.toContain("Gift ideas");
  });

  it("templates and tags can be added and removed", async () => {
    const a = open();
    await a.act("open", { id: "p6", locked: false, body: "" });
    await a.act("tpl_save");
    expect((a.v("templates") as Row[]).at(-1)).toMatchObject({ name: "Lemon pasta" });
    await a.act("tpl_del", { id: "tp1" });
    expect((a.v("templates") as Row[]).some((t) => t.id === "tp1")).toBe(false);
    await a.set("/ui/newtag", "Recipes");
    await a.act("tag_new");
    expect((a.v("view/tagopts") as Row[]).map((t) => t.value)).toContain("Recipes");
  });

  it("books: a shelf, progress that finishes a book, ratings, and a highlight tied to its book", async () => {
    const a = open();
    expect(a.v("view/s/reading")).toBe(2);
    await a.act("book_open", { id: "b2" });
    expect(a.rt.current).toBe("book");
    await a.set("/ui/page", 612);
    await a.act("set_page");
    expect(a.v("view/b/shelf")).toBe("Read");
    await a.act("rate", { r: 4 });
    expect(a.v("view/b/rating")).toBe(4);
    await a.act("quote_for");
    expect(a.v("qd/book")).toBe("Dune");
    await a.set("/qd/note", "A beginning is the time for taking the most delicate care.");
    await a.act("quote_save");
    expect((a.v("view/bnotes") as Row[]).some((q) => String(q.note).startsWith("A beginning"))).toBe(true);
    await a.act("quote_new");
    await a.act("quote_save");
    expect(a.toasts.at(-1)).toBe("Which book is it from?");
    expect(a.rt.failures).toEqual([]);
  });

  it("adding a book and a highlight", async () => {
    const a = open();
    await a.act("book_new");
    await a.set("/bd/title", "Test Book");
    await a.act("book_save");
    expect((a.v("books") as Row[])[0]).toMatchObject({ title: "Test Book", shelf: "Want to read" });
    await a.act("add_found", { title: "Another", author: "A. Writer", pages: 100, cover: "" });
    expect((a.v("books") as Row[])[0]).toMatchObject({ title: "Another", shelf: "Want to read" });
  });
});

describe("Notes keeps the data of the apps it absorbs (ADR 0027, nothing is lost)", () => {
  it("opens the data the old Notes saved, as it was", () => {
    const legacy = JSON.parse(readFileSync("test/fixtures/notes-legacy-data.json", "utf8")) as JsonObject;
    const a = open(legacy);
    expect(a.v("pages")).toEqual(legacy.pages);
    expect(a.v("checks")).toEqual(legacy.checks);
    expect(titles(a.v("view/live")).sort()).toEqual(["1:1 with Sam", "App ideas", "Groceries", "Journal — Dec 4", "Q1 roadmap"]);
    expect(titles(a.v("view/pinned")).sort()).toEqual(["App ideas", "Q1 roadmap"]);
    expect(a.v("view/s/trash")).toBe(0); // pages from before the Trash have no trashed flag, and stay
    expect(a.rt.failures).toEqual([]);
  });

  it("brings Quick Pad and Book Notes in: ids, folders, tags, checklists and highlights, and a second run adds nothing", async () => {
    const quick = load("notes-quick-pad"), book = load("book-notes");
    const linked = { "notes-quick-pad": AppRuntime.values(quick, undefined), "book-notes": AppRuntime.values(book, undefined) } as JsonObject;
    const old = linked["notes-quick-pad"] as { notes: Row[]; checks: Row[] }, bn = linked["book-notes"] as { notes: Row[]; books: Row[] };
    expect(old.notes.length).toBeGreaterThan(0);
    const a = open(undefined, linked);
    const before = (a.v("pages") as Row[]).length;
    expect(a.v("view/oldn")).toBe(old.notes.length + bn.notes.length + bn.books.length);
    expect((a.v("view/offer") as Row[]).length).toBe(1);
    await a.act("import_old");
    const pages = a.v("pages") as Row[];
    expect(pages.length).toBe(before + old.notes.length);
    for (const n of old.notes) expect(pages.find((p) => p.id === `qp-${n.id}`), `Quick Pad note ${n.title}`).toMatchObject({ title: n.title, body: n.body, tags: [n.label], trashed: false });
    for (const c of old.checks) expect((a.v("checks") as Row[]).find((x) => x.id === `qp-${c.id}`)).toMatchObject({ page: `qp-${c.note}`, text: c.text });
    for (const q of bn.notes) expect((a.v("quotes") as Row[]).find((x) => x.id === `bn-${q.id}`)).toMatchObject({ book: q.book, note: q.note, kind: q.kind });
    for (const b of bn.books) expect((a.v("books") as Row[]).find((x) => x.id === `bn-${b.id}`), `book ${b.title}`).toMatchObject({ title: b.title, shelf: b.shelf, rating: b.rating });
    const quotes = (a.v("quotes") as Row[]).length, books = (a.v("books") as Row[]).length, checks = (a.v("checks") as Row[]).length;
    expect(a.v("imported/done")).toBe(true);
    expect((a.v("view/offer") as Row[]).length).toBe(0);
    await a.act("import_old");
    expect((a.v("pages") as Row[]).length).toBe(before + old.notes.length);
    expect([(a.v("quotes") as Row[]).length, (a.v("books") as Row[]).length, (a.v("checks") as Row[]).length]).toEqual([quotes, books, checks]);
    expect(a.rt.failures).toEqual([]);
  });

  it("offers nothing when the old apps are not there", () => {
    const a = open();
    expect(a.v("view/oldn")).toBe(0);
    expect(a.v("view/offer")).toEqual([]);
  });
});
