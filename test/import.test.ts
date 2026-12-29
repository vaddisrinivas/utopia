// Importers (N3): each parser turns a synthetic export into normalised rows; toImport maps those rows onto a real app's list by field name.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { forge } from "@utopia/ai/forge";
import { proposeApp } from "@utopia/import/propose";
import { toImport, SOURCES } from "@utopia/import/index"; // not the bare name: from a lane worktree that resolves to the main checkout
import { exportLoss, parseImport, withItems } from "@utopia/import/csvApp";
import { parseCsvRows } from "@utopia/runtime/formats/csv";
import { parseNotion } from "@utopia/import/notion";
import { readRows } from "@utopia/import/rows";
import { parseNotionBytes } from "@utopia/import/notion";
import { strToU8, zipSync } from "fflate";
import { parseAppleNotes } from "@utopia/import/apple";

const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const habits = app("habits"), actions = app("action-items"), notesApp = app("field-notes");
const nr = (l: Record<string, unknown>[]) => l.map(({ $raw: _, ...r }) => r); // the rows also carry the original record in $raw
const strip = (l: Record<string, unknown>[]) => l.map(({ id: _, $raw: __, ...r }) => r);

describe("import parsers", () => {
  it("plain CSV → rows keyed by header, empty cells dropped", () => {
    expect(parseCsvRows("name,done,streak\nSwim,yes,3\nWalk,,\n")).toEqual([{ name: "Swim", done: "yes", streak: "3" }, { name: "Walk" }]);
  });

  it("Notion: a database CSV is rows", () => {
    expect(parseCsvRows).toBeDefined();
    expect(parseNotion("Name,Status\nShip it,Done\n")).toEqual([{ Name: "Ship it", Status: "Done" }]);
  });

  it("Notion: a Markdown page is one row with title, properties and body", () => {
    const md = "# Launch plan\n\nStatus: In progress\nOwner: Team\n\nFirst draft of the body.\nSecond line.";
    expect(nr(parseNotion(md))).toEqual([{ title: "Launch plan", status: "In progress", owner: "Team", text: "First draft of the body.\nSecond line." }]);
  });

  it("Todoist: JSON items map to task rows", () => {
    const json = JSON.stringify({ items: [{ content: "Buy milk", description: "2%", due: { date: "2026-01-02" }, priority: 3, checked: 0 }, { content: "Call plumber", completed_at: "2026-01-01", labels: ["home"] }] });
    expect(nr(readRows("todoist", json))).toEqual([
      { title: "Buy milk", notes: "2%", due: "2026-01-02", priority: 3, done: false },
      { title: "Call plumber", done: true, labels: ["home"] },
    ]);
  });

  it("Todoist: CSV keeps task rows only", () => {
    const csv = "TYPE,CONTENT,DESCRIPTION,PRIORITY,DATE\ntask,Water plants,weekly,2,2026-03-01\nnote,ignore me,,,\n";
    expect(nr(readRows("todoist", csv))).toEqual([{ title: "Water plants", notes: "weekly", due: "2026-03-01", priority: 2 }]);
  });

  it("Keep: a single note, a checklist, and an array; trashed is skipped", () => {
    const note = { title: "Groceries", textContent: "eggs and bread", createdTimestampUsec: 1_700_000_000_000_000, labels: [{ name: "shopping" }] };
    expect(readRows("keep", JSON.stringify(note))[0]).toMatchObject({ title: "Groceries", text: "eggs and bread", labels: ["shopping"] });
    expect(String(readRows("keep", JSON.stringify(note))[0].created)).toMatch(/^20\d\d-/);
    const checklist = { title: "Pack", listContent: [{ text: "socks", isChecked: true }, { text: "charger", isChecked: false }] };
    expect(nr(readRows("keep", JSON.stringify(checklist)))[0]).toEqual({ title: "Pack", text: "[x] socks\n[ ] charger", done: false });
    const arr = [{ title: "Keep", textContent: "x" }, { title: "Gone", isTrashed: true }];
    expect(readRows("keep", JSON.stringify(arr)).map((r) => r.title)).toEqual(["Keep"]);
  });

  it("Apple Notes: plain text and HTML both give title + body", () => {
    expect(parseAppleNotes("Shopping\nMilk\nEggs")).toEqual([{ title: "Shopping", text: "Milk\nEggs" }]);
    expect(parseAppleNotes("<div>Trip<br>Pack bags</div>")).toEqual([{ title: "Trip", text: "Pack bags" }]);
  });

  it("registers one parser per source", () => expect(SOURCES.map((s) => s.id).sort()).toEqual(["anki", "apkg", "apple", "csv", "enex", "fit", "goodreads", "gpx", "ical", "keep", "letterboxd", "linear", "markdown", "notion", "recipe", "tcx", "things", "ticktick", "todoist", "trello", "vcard", "ynab", "zip"]));
});

describe("L25 importers (pick a file, no network)", () => {
  it("Notion export zip: pages and database records become rows, *_all.csv skipped", () => {
    const zip = zipSync({ "Export/Ideas/Plan.md": strToU8("# Plan\nStatus: Open\n\nBody"), "Export/Tasks.csv": strToU8("Name,Status\nA,Done\n"), "Export/Tasks_all.csv": strToU8("Name,Status\nA,Done\n") });
    expect(parseNotionBytes(zip)).toMatchObject([{ title: "Plan", status: "Open", text: "Body", folder: "Ideas" }, { Name: "A" }]);
    expect(parseNotionBytes(strToU8("Name\nX\n"))).toEqual([{ Name: "X" }]);
  });
  it("Todoist CSV and JSON give the same task", () => {
    expect(readRows("todoist", "TYPE,CONTENT,PRIORITY,DATE\ntask,Pay rent,1,2026-01-01\nsection,Home,,\n")).toMatchObject([{ title: "Pay rent", due: "2026-01-01" }]);
    expect(readRows("todoist", '[{"id":1,"content":"Pay rent"}]')).toMatchObject([{ title: "Pay rent", externalId: "1" }]);
  });
  it("YNAB CSV: inflow positive, outflow negative, memo kept", () => {
    const r = readRows("ynab", "Account,Date,Payee,Category,Memo,Outflow,Inflow\nCheck,2026-01-02,Shop,Food,milk,$4.50,$0.00\nCheck,2026-01-03,Boss,Income,,$0.00,\"$1,000.00\"\n");
    expect(r.map((x) => x.amount)).toEqual([-4.5, 1000]);
    expect(r[0]).toMatchObject({ name: "Shop", category: "Food", notes: "milk", date: "2026-01-02" });
  });
});

describe("toImport mapping", () => {
  it("maps by exact field name and coerces", () => {
    const r = toImport(habits, undefined, "habits", [{ name: "Swim", done: "yes", streak: "3" }, { name: "Walk", done: "no", streak: "x" }]);
    expect(r.mapped).toEqual(["name", "done", "streak"]);
    expect(r.unknown).toEqual([]);
    expect(strip(r.items)).toEqual([{ name: "Swim", done: true, streak: 3 }, { name: "Walk", done: false, streak: "x" }]);
  });

  it("maps normalised keys onto an app's own fields by alias (title→action), lists unmatched", () => {
    const rows = readRows("todoist", JSON.stringify({ items: [{ content: "Fix sink", due: { date: "2026-02-02" }, checked: 1, description: "n" }] }));
    const r = toImport(actions, undefined, "actions", rows);
    expect(r.mapped.sort()).toEqual(["action", "done", "due"]);
    expect(r.unknown).toEqual(["notes"]); // action-items has no notes field
    expect(strip(r.items)).toEqual([{ action: "Fix sink", due: "2026-02-02", done: true }]);
  });

  it("maps a note onto a notes app (text→detail, created→date)", () => {
    const rows = readRows("keep", JSON.stringify({ title: "Trail", textContent: "muddy", createdTimestampUsec: 1_700_000_000_000_000 }));
    const r = toImport(notesApp, undefined, "notes", rows);
    expect(r.mapped.sort()).toEqual(["date", "detail", "title"]);
    expect(r.items[0]).toMatchObject({ title: "Trail", detail: "muddy" });
  });

  it("throws when no field matches", () => {
    expect(() => toImport(habits, undefined, "habits", [{ foo: "1", bar: "2" }])).toThrow(/No field matches/);
  });

  it("joins an array into a text field but keeps it for a choice field", () => {
    const withTags = app("book-notes"); // notes.tags is a choice
    const r = toImport(withTags, undefined, "notes", [{ labels: ["a", "b"], title: "T" }]);
    expect(r.items[0].tags).toEqual(["a", "b"]);
  });
});

describe("stable ids and what is not kept (U058, U062)", () => {
  const todoist = SOURCES.find((s) => s.id === "todoist")!;
  const json = (content: string) => JSON.stringify([{ id: "77", content, checked: 0, labels: [] }, { id: "78", content: "Other" }]);
  it("a source's own key becomes the item id, the same on every import", () => {
    const a = toImport(actions, undefined, "actions", todoist.parse(json("First")), todoist), b = toImport(actions, undefined, "actions", todoist.parse(json("First")), todoist);
    expect(a.items.map((i) => i.id)).toEqual(["todoist-77", "todoist-78"]);
    expect(b.items.map((i) => i.id)).toEqual(a.items.map((i) => i.id));
    expect(toImport(actions, undefined, "actions", [{ title: "No key" }]).items[0].id).toMatch(/^(?!todoist)/);
  });
  it("importing again fills in what is missing, keeps the person's values and puts the file's different ones beside them", () => {
    const first = toImport(actions, undefined, "actions", todoist.parse(json("First")), todoist);
    const data = withItems(undefined, "actions", first.items.map((i, n) => (n ? i : { ...i, extra: "mine", action: "Edited by me" })), "append");
    const again = toImport(actions, data, "actions", todoist.parse(json("Renamed")), todoist);
    const out = withItems(data, "actions", again.items, "append").actions as Record<string, unknown>[];
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: "todoist-77", extra: "mine", action: "Edited by me", $alt: { action: "Renamed" } });
    expect(out[1].$alt).toBeUndefined(); // unchanged in the file: nothing to keep beside it
    expect(withItems(data, "actions", first.items, "append").actions).toHaveLength(2);
  });
  it("lists what is not kept: the source's and the file's own columns", () => {
    const r = toImport(habits, undefined, "habits", [{ name: "Swim", colour: "red" }], todoist);
    expect(r.lost).toEqual([...todoist.lost, "column colour (kept with each item in $raw)"]);
    expect(r.items[0].$raw).toMatchObject({ columns: { colour: "red" } });
    expect(SOURCES.every((s) => Array.isArray(s.lost))).toBe(true);
    expect(SOURCES.find((s) => s.id === "csv")!.lost).toEqual([]);
  });
  it("Keep and CSV carry their keys too", () => {
    expect(readRows("keep", JSON.stringify({ title: "t", createdTimestampUsec: 1700000000000000 }))[0].externalId).toBe("1700000000000000");
    expect(parseCsvRows("id,title\n9,Hello")).toEqual([{ externalId: "9", title: "Hello" }]);
  });
  it("a CSV export says what it leaves out, and a CSV import reads an id column", () => {
    const data = { habits: [{ id: "h1", name: "Swim", done: true, streak: 1, secret: "x" }], other: [{ id: "o" }] } as never;
    expect(exportLoss(habits, data, "habits")).toEqual({ pictures: false, files: false, lists: ["other"], fields: ["secret"] });
    const r = parseImport(habits, undefined, "habits", "id,name,wat\nA 1,Swim,x");
    expect(r.items[0].id).toMatch(/^csv-A_1\+/); // was "csv-A_1", which "A_1" also got: a key with other characters now carries its hash (the old id is still matched on re-import)
    expect(r.lost).toEqual(["column wat (kept with each item in $raw)"]);
    expect(r.items[0].$raw).toEqual({ columns: { wat: "x" } });
  });
});

describe("spreadsheet → proposed app (U077)", () => {
  const sheet = "Title,Pages,Started,Read,Genre,Shelf code\nDune,412,2026-01-02,yes,SF,007\nEmma,474,2026-02-03,no,Classic,012\nHyperion,482,2026-03-04,yes,SF,013\nPersuasion,249,2026-04-05,yes,Classic,020\nNeuromancer,271,2026-05-06,no,SF,021\nUlysses,730,2026-06-07,no,Classic,022\n";
  it("infers field types and keeps codes as text", () => {
    const { spec } = proposeApp(sheet, "My Books");
    expect(spec.id).toBe("my-books");
    expect(spec.fields.map((f) => [f.key, f.type])).toEqual([["title", "text"], ["pages", "number"], ["started", "date"], ["read", "bool"], ["genre", "choice"], ["shelfCode", "text"]]);
    expect(spec.seed[0]).toEqual({ title: "Dune", pages: 412, started: "2026-01-02", read: true, genre: ["SF"], shelfCode: "007" });
  });
  it("forges an app that installs, and the spec is the editable part", () => {
    const { app, spec, notes } = proposeApp(sheet, "My Books");
    expect(check(app)).toEqual([]);
    expect(notes).toEqual(expect.arrayContaining([expect.stringContaining("Genre"), expect.stringContaining("Shelf code")]));
    spec.fields[1].type = "text"; // the author changes a type, forges again
    expect(check(forge({ ...spec, seed: spec.seed.map((r) => ({ ...r, pages: String(r.pages) })) }))).toEqual([]);
  });
  it("refuses a sheet with no rows", () => expect(() => proposeApp("Title\n", "x")).toThrow(/at least one row/));
});

describe("nothing the file said is thrown away", () => {
  const todoist = SOURCES.find((x) => x.id === "todoist")!;
  it("the file's own record, unmatched columns and values before conversion are kept in $raw", () => {
    const rows = todoist.parse(JSON.stringify([{ id: "9", content: "Swim", priority: 4, color: "red", sub: [1] }]));
    const r = toImport(habits, undefined, "habits", [{ name: "Swim", done: "yes", streak: "1,200", colour: "red", $raw: rows[0].$raw }], todoist);
    expect(r.items[0].$raw).toEqual({ record: { id: "9", content: "Swim", priority: 4, color: "red", sub: [1] }, columns: { colour: "red" }, original: { done: "yes", streak: "1,200" } });
    expect(r.items[0]).toMatchObject({ done: true, streak: 1200 });
  });
  it("a value that cannot become the field's type stays as written", () => {
    expect(toImport(habits, undefined, "habits", [{ name: "x", streak: "lots" }]).items[0]).toMatchObject({ streak: "lots" });
  });
  it("a clean row has no sidecar", () => expect(toImport(habits, undefined, "habits", [{ name: "x", streak: 2 }]).items[0].$raw).toBeUndefined());
});
describe("tables from other places", () => {
  it("reads a file whose cells are parted by ; or that starts with Excel's sep= line", () => {
    const l = { ...habits, utopia: { ...habits.utopia } };
    expect(parseImport(l, undefined, "habits", "name;streak\nBread;2,5").items[0]).toMatchObject({ name: "Bread", streak: 2.5 });
    expect(proposeApp("a;b\n1;2", "x").spec.fields.map((f) => f.key)).toEqual(["a", "b"]);
    expect(parseCsvRows("sep=;\na;b\n1;2")).toEqual([{ a: "1", b: "2" }]);
  });
  it("keeps both of two columns with one name", () => expect(parseCsvRows("a,a\n1,2")).toEqual([{ a: "1", "a 2": "2" }]));
  it("a written-out entity in an Apple note stays as written, a numbered one is its letter", () => expect(parseAppleNotes("<div>T</div><div>a &amp;lt; b &#8217;</div>")[0].text).toBe("a &lt; b ’"));
});
