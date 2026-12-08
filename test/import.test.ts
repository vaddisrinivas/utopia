// Importers (N3): each parser turns a synthetic export into normalised rows; toImport maps those rows onto a real app's list by field name.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parsePackage } from "../src/utopia/package";
import { toImport, SOURCES } from "../src/utopia/import";
import { parseCsvRows } from "../src/utopia/import/csv";
import { parseNotion } from "../src/utopia/import/notion";
import { parseTodoist } from "../src/utopia/import/todoist";
import { parseKeep } from "../src/utopia/import/keep";
import { parseAppleNotes } from "../src/utopia/import/apple";

const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const habits = app("habits"), actions = app("action-items"), notesApp = app("field-notes");
const strip = (l: Record<string, unknown>[]) => l.map(({ id: _, ...r }) => r);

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
    expect(parseNotion(md)).toEqual([{ title: "Launch plan", status: "In progress", owner: "Team", text: "First draft of the body.\nSecond line." }]);
  });

  it("Todoist: JSON items map to task rows", () => {
    const json = JSON.stringify({ items: [{ content: "Buy milk", description: "2%", due: { date: "2026-01-02" }, priority: 3, checked: 0 }, { content: "Call plumber", completed_at: "2026-01-01", labels: ["home"] }] });
    expect(parseTodoist(json)).toEqual([
      { title: "Buy milk", notes: "2%", due: "2026-01-02", priority: 3, done: false },
      { title: "Call plumber", done: true, labels: ["home"] },
    ]);
  });

  it("Todoist: CSV keeps task rows only", () => {
    const csv = "TYPE,CONTENT,DESCRIPTION,PRIORITY,DATE\ntask,Water plants,weekly,2,2026-03-01\nnote,ignore me,,,\n";
    expect(parseTodoist(csv)).toEqual([{ title: "Water plants", notes: "weekly", due: "2026-03-01", priority: 2 }]);
  });

  it("Keep: a single note, a checklist, and an array; trashed is skipped", () => {
    const note = { title: "Groceries", textContent: "eggs and bread", createdTimestampUsec: 1_700_000_000_000_000, labels: [{ name: "shopping" }] };
    expect(parseKeep(JSON.stringify(note))[0]).toMatchObject({ title: "Groceries", text: "eggs and bread", labels: ["shopping"] });
    expect(String(parseKeep(JSON.stringify(note))[0].created)).toMatch(/^20\d\d-/);
    const checklist = { title: "Pack", listContent: [{ text: "socks", isChecked: true }, { text: "charger", isChecked: false }] };
    expect(parseKeep(JSON.stringify(checklist))[0]).toEqual({ title: "Pack", text: "[x] socks\n[ ] charger", done: false });
    const arr = [{ title: "Keep", textContent: "x" }, { title: "Gone", isTrashed: true }];
    expect(parseKeep(JSON.stringify(arr)).map((r) => r.title)).toEqual(["Keep"]);
  });

  it("Apple Notes: plain text and HTML both give title + body", () => {
    expect(parseAppleNotes("Shopping\nMilk\nEggs")).toEqual([{ title: "Shopping", text: "Milk\nEggs" }]);
    expect(parseAppleNotes("<div>Trip<br>Pack bags</div>")).toEqual([{ title: "Trip", text: "Pack bags" }]);
  });

  it("registers one parser per source", () => expect(SOURCES.map((s) => s.id).sort()).toEqual(["apple", "csv", "keep", "notion", "todoist"]));
});

describe("toImport mapping", () => {
  it("maps by exact field name and coerces", () => {
    const r = toImport(habits, undefined, "habits", [{ name: "Swim", done: "yes", streak: "3" }, { name: "Walk", done: "no", streak: "x" }]);
    expect(r.mapped).toEqual(["name", "done", "streak"]);
    expect(r.unknown).toEqual([]);
    expect(strip(r.items)).toEqual([{ name: "Swim", done: true, streak: 3 }, { name: "Walk", done: false, streak: "x" }]);
  });

  it("maps normalised keys onto an app's own fields by alias (title→action), lists unmatched", () => {
    const rows = parseTodoist(JSON.stringify({ items: [{ content: "Fix sink", due: { date: "2026-02-02" }, checked: 1, description: "n" }] }));
    const r = toImport(actions, undefined, "actions", rows);
    expect(r.mapped.sort()).toEqual(["action", "done", "due"]);
    expect(r.unknown).toEqual(["notes"]); // action-items has no notes field
    expect(strip(r.items)).toEqual([{ action: "Fix sink", due: "2026-02-02", done: true }]);
  });

  it("maps a note onto a notes app (text→detail, created→date)", () => {
    const rows = parseKeep(JSON.stringify({ title: "Trail", textContent: "muddy", createdTimestampUsec: 1_700_000_000_000_000 }));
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
