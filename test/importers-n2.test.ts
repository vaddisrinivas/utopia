// Lane N2 importers: Anki .apkg, Evernote .enex, Garmin/Strava .tcx, Things 3 JSON, TickTick CSV, each from a small hand-written file in the real format, mapped onto a catalog app and re-imported without duplicates.
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { parseV1 as parsePackage } from "./support/v1";
import { SOURCES, toImport, type ImportRow } from "@utopia/import";
import { readFile } from "@utopia/runtime/formats/formats";
import { parseApkg, ankiText } from "@utopia/runtime/formats/apkg";
import { parseEnex } from "@utopia/runtime/formats/enex";
import { parseTcx } from "@utopia/runtime/formats/tcx";
import { parseThings } from "@utopia/runtime/formats/things";
import { parseTickTick } from "@utopia/runtime/formats/ticktick";
import { quickAdd } from "@utopia/import/quickadd";
import { SqliteFile } from "@utopia/runtime/formats/sqlite";
import { barcode } from "@utopia/blocks/barcode";
import { withItems } from "@utopia/import/csvApp";
import { b64 } from "@utopia/util/bytes";

const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const into = (a: string, list: string, rows: ImportRow[], src: string) => { const p = app(a); return toImport(p, undefined, list, rows, SOURCES.find((s) => s.id === src)); };
/** Importing the same file twice leaves the list as it was after the first time. */
const twice = (items: Record<string, unknown>[], list: string) => { const once = withItems({}, list, items, "append"), again = withItems(once, list, items, "append"); return [once, again]; };

const collection = readFileSync("test/fixtures/import/collection.anki2");
const apkg = zipSync({ "collection.anki2": new Uint8Array(collection), media: strToU8(JSON.stringify({ 0: "hablar.mp3" })), 0: strToU8("RIFF-not-really-audio") });

describe("SQLite reader", () => {
  it("lists tables and reads rows with the rowid as the primary key", () => {
    const db = new SqliteFile(new Uint8Array(collection));
    expect(db.tables()).toEqual(expect.arrayContaining(["col", "notes", "cards", "revlog"]));
    const notes = [...db.table("notes", true)];
    expect(notes.map((n) => [n[0], n[1]])).toEqual([[1001, "guidAAA"], [1002, "guidBBB"]]);
    expect([...db.table("nothing")]).toEqual([]);
  });
  it("a file whose pages point round is refused, not read without end", () => {
    const b = new Uint8Array(512);
    b.set(strToU8("SQLite format 3"));
    b[16] = 2; // pages of 512 bytes
    b[100] = 5; b[111] = 1; // the first page is its own child
    expect(() => new SqliteFile(b).tables()).toThrow("Unsupported SQLite page");
  });
});

describe("Anki .apkg", () => {
  const rows = parseApkg(apkg);
  it("one row per card: question and answer by template, deck, tags, FSRS schedule, media attached", () => {
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ externalId: "guidAAA-0", question: "hablar", answer: "to **speak**", deck: "Spanish::Verbs", labels: ["verbs", "spanish"], state: 2, stability: 30, scheduled_days: 30, reps: 6, lapses: 1, due: "2025-01-21T00:00:00.000Z", last_review: "2024-12-22T00:00:00.000Z" });
    expect(rows[0].difficulty).toBeCloseTo(5.09, 1);
    expect(rows[0].files).toEqual([{ name: "hablar.mp3", size: 21, data: b64(strToU8("RIFF-not-really-audio")) }]);
    expect(rows[1]).toMatchObject({ externalId: "guidAAA-1", question: "to **speak**", answer: "hablar", state: 0 }); // the reversed card
    expect(rows[1].stability).toBeUndefined(); // a new card has no schedule: ts-fsrs reads it as new
  });
  it("cloze cards blank the hole and keep the Extra field; a learning card is due at its epoch second", () => {
    expect(rows[2]).toMatchObject({ question: "Madrid is the capital of [...]", answer: "Madrid is the capital of Spain\nEurope", deck: "Default", state: 1, due: "2026-01-01T00:00:00.000Z" });
  });
  it("keeps the note's fields and the card's own columns in $raw", () => {
    expect((rows[0].$raw as { note: { fields: Record<string, string> } }).note.fields).toEqual({ Front: "hablar", Back: "to <b>speak</b>&nbsp;[sound:hablar.mp3]" });
    expect((rows[0].$raw as { card: { ivl: number } }).card.ivl).toBe(30);
  });
  it("lands in the flashcards app and a second import adds nothing", () => {
    const imp = into("flashcards", "cards", rows, "apkg");
    expect(imp.mapped).toEqual(expect.arrayContaining(["question", "answer", "deck", "due"]));
    const [once, again] = twice(imp.items, "cards");
    expect((once.cards as unknown[]).length).toBe(3);
    expect(again).toEqual(once);
    expect(imp.items[0].id).toBe("apkg-guidAAA-0");
  });
  it("the newest Anki format says what to do; a non-zip is refused", () => {
    expect(() => parseApkg(zipSync({ "collection.anki21b": strToU8("x"), "collection.anki2": strToU8("x"), media: strToU8("{}") }))).not.toThrow(/newest/); // an older collection is still read first, if it parses
    expect(() => parseApkg(zipSync({ "collection.anki21b": strToU8("x") }))).toThrow(/Support older Anki versions/);
    expect(() => parseApkg(zipSync({ "readme.txt": strToU8("x") }))).toThrow(/Not an Anki package/);
  });
  it("is a binary source the picker reads as bytes; readFile takes it as base64", () => {
    expect(SOURCES.find((s) => s.id === "apkg")?.bytes?.(apkg)).toHaveLength(3);
    expect(readFile("apkg", b64(apkg))).toHaveLength(3);
  });
  it("strips Anki's HTML to Markdown", () => expect(ankiText("a<br>b <i>c</i>&amp;<div>d</div>[sound:x.mp3]<img src=\"p.png\">")).toBe("a\nb *c*&d\n![](p.png)"));
});

const ENEX = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
<en-export export-date="20261201T120000Z" application="Evernote" version="10.1">
<note><title>Trip plan</title><created>20261101T090000Z</created><updated>20261102T101500Z</updated><tag>travel</tag><tag>2026</tag>
<note-attributes><author>Sam</author><source-url>https://example.com/plan</source-url><latitude>51.5</latitude></note-attributes>
<content><![CDATA[<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note><div><b>Flights</b> and <a href="https://example.com">hotel</a></div><div><en-todo checked="true"/>Book flight</div><div><en-todo/>Pack</div><ul><li>Passport</li><li>Charger</li></ul><h2>Map</h2><en-media type="image/png" hash="0123456789abcdef0123456789abcdef"/></en-note>]]></content>
<resource><data encoding="base64">aGVsbG8=</data><mime>image/png</mime><resource-attributes><file-name>map.png</file-name></resource-attributes></resource></note>
<note><title>Empty one</title><created>20261105T000000Z</created><content><![CDATA[<en-note><div><br/></div></en-note>]]></content></note>
</en-export>`;

describe("Evernote .enex", () => {
  const rows = parseEnex(ENEX);
  it("title, dates, tags, source url, author and the body as Markdown", () => {
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ title: "Trip plan", created: "2026-11-01T09:00:00Z", updated: "2026-11-02T10:15:00Z", labels: ["travel", "2026"], url: "https://example.com/plan", author: "Sam" });
    expect(rows[0].text).toBe("**Flights** and [hotel](https://example.com)\n- [x] Book flight\n- [ ] Pack\n- Passport\n- Charger\n## Map\n![map.png](map.png)");
  });
  it("attachments become files with their bytes; the original ENML and other fields stay in $raw", () => {
    expect(rows[0].files).toEqual([{ name: "map.png", mime: "image/png", size: 5, data: "aGVsbG8=" }]);
    expect((rows[0].$raw as { enml: string; "note-attributes": { latitude: string } }).enml).toContain("<en-todo checked=\"true\"/>");
    expect((rows[0].$raw as { "note-attributes": { latitude: string } })["note-attributes"].latitude).toBe("51.5");
    expect(rows[1].text).toBe("");
  });
  it("lands in field notes and re-imports in place", () => {
    const imp = into("field-notes", "notes", rows, "enex");
    expect(imp.mapped).toContain("title");
    const [once, again] = twice(imp.items, "notes");
    expect(again).toEqual(once);
    expect((once.notes as unknown[]).length).toBe(2);
  });
  it("reads a large export a note at a time", () => {
    const many = `<en-export>${Array.from({ length: 2000 }, (_, i) => `<note><title>n${i}</title><created>20261101T090000Z</created><content><![CDATA[<en-note>x</en-note>]]></content></note>`).join("")}</en-export>`;
    expect(parseEnex(many)).toHaveLength(2000);
  });
});

const TCX = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Activities>
<Activity Sport="Running"><Id>2026-12-01T08:00:00.000Z</Id>
<Lap StartTime="2026-12-01T08:00:00.000Z"><TotalTimeSeconds>300</TotalTimeSeconds><DistanceMeters>1000</DistanceMeters><Calories>80</Calories><AverageHeartRateBpm><Value>140</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>160</Value></MaximumHeartRateBpm><Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>
<Track><Trackpoint><Time>2026-12-01T08:00:00.000Z</Time><Position><LatitudeDegrees>51.5</LatitudeDegrees><LongitudeDegrees>-0.12</LongitudeDegrees></Position><AltitudeMeters>10</AltitudeMeters><DistanceMeters>0</DistanceMeters><HeartRateBpm><Value>120</Value></HeartRateBpm></Trackpoint>
<Trackpoint><Time>2026-12-01T08:05:00.000Z</Time><Position><LatitudeDegrees>51.51</LatitudeDegrees><LongitudeDegrees>-0.12</LongitudeDegrees></Position><AltitudeMeters>12</AltitudeMeters><DistanceMeters>1000</DistanceMeters><HeartRateBpm><Value>160</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:Speed>3.3</ns3:Speed></ns3:TPX></Extensions></Trackpoint></Track></Lap>
<Lap StartTime="2026-12-01T08:05:00.000Z"><TotalTimeSeconds>300</TotalTimeSeconds><DistanceMeters>1100</DistanceMeters><Calories>85</Calories><AverageHeartRateBpm><Value>150</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>170</Value></MaximumHeartRateBpm><Track><Trackpoint><Time>2026-12-01T08:10:00.000Z</Time><HeartRateBpm><Value>170</Value></HeartRateBpm></Trackpoint></Track></Lap>
<Creator xsi:type="Device_t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Name>Forerunner</Name></Creator></Activity>
<Activity Sport="Biking"><Id>2026-12-02T09:00:00.000Z</Id><Lap StartTime="2026-12-02T09:00:00.000Z"><TotalTimeSeconds>1800</TotalTimeSeconds><DistanceMeters>10000</DistanceMeters></Lap></Activity>
</Activities></TrainingCenterDatabase>`;

describe("TCX", () => {
  const rows = parseTcx(TCX);
  it("one row per activity: sport, start, minutes, km, calories, heart rate, laps", () => {
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ externalId: "2026-12-01T08:00:00.000Z", kind: "track", title: "Running", type: "running", date: "2026-12-01T08:00:00.000Z", minutes: 10, distance: 2.1, calories: 165, avgHr: 145, maxHr: 170 });
    expect(rows[0].laps).toEqual([
      { n: 1, start: "2026-12-01T08:00:00.000Z", seconds: 300, meters: 1000, calories: 80, avgHr: 140, maxHr: 160, intensity: "Active", trigger: "Manual" },
      { n: 2, start: "2026-12-01T08:05:00.000Z", seconds: 300, meters: 1100, calories: 85, avgHr: 150, maxHr: 170 },
    ]);
    expect(rows[1]).toMatchObject({ type: "biking", minutes: 30, distance: 10 });
  });
  it("track points with a position become a GeoJSON line; every point's heart rate is kept", () => {
    expect(rows[0].track).toEqual({ type: "LineString", coordinates: [[-0.12, 51.5, 10], [-0.12, 51.51, 12]] });
    expect(rows[0].times).toEqual(["2026-12-01T08:00:00.000Z", "2026-12-01T08:05:00.000Z"]);
    expect((rows[0].samples as { hr: number }[]).map((s) => s.hr)).toEqual([120, 160, 170]);
    expect((rows[0].$raw as { Creator: { Name: string } }).Creator.Name).toBe("Forerunner");
  });
  it("lands in a workout log (minutes → mins) and re-imports in place", () => {
    const imp = into("fit-workout-streak", "workouts", rows, "tcx");
    expect(imp.mapped).toEqual(expect.arrayContaining(["name", "date", "mins", "type"]));
    expect(imp.items[0]).toMatchObject({ name: "Running", mins: 10, type: "running" });
    const [once, again] = twice(imp.items, "workouts");
    expect(again).toEqual(once);
  });
});

const THINGS = JSON.stringify([
  { type: "project", attributes: { title: "Garden", notes: "Spring", area: "Home", tags: ["outdoor"], deadline: "2027-03-01", items: [] }, items: [
    { type: "heading", attributes: { title: "Beds" } },
    { type: "to-do", attributes: { title: "Buy seeds", notes: "Tomatoes", when: "2026-12-20", deadline: "2026-12-31", tags: ["shop", "urgent"], "checklist-items": [{ type: "checklist-item", attributes: { title: "Basil", completed: true } }, { type: "checklist-item", attributes: { title: "Mint" } }], "creation-date": "2026-12-01T10:00:00Z" } },
    { type: "to-do", attributes: { title: "Dig", completed: true, "completion-date": "2026-12-02T10:00:00Z" } },
  ] },
  { type: "to-do", attributes: { title: "Call mum", when: "today" } },
]);

describe("Things 3", () => {
  it("projects, headings, to-dos, checklists, when and deadline", () => {
    const rows = parseThings(THINGS), by = (t: string) => rows.find((r) => r.title === t)!;
    expect(rows.map((r) => r.title)).toEqual(["Garden", "Buy seeds", "Dig", "Call mum"]);
    expect(by("Garden")).toMatchObject({ kind: "project", notes: "Spring", due: "2027-03-01", labels: ["outdoor"], area: "Home", done: false });
    expect(by("Buy seeds")).toMatchObject({ kind: "todo", project: "Garden", heading: "Beds", notes: "Tomatoes", due: "2026-12-31", scheduled: "2026-12-20", labels: ["shop", "urgent"], checklist: [{ title: "Basil", done: true }, { title: "Mint", done: false }], created: "2026-12-01T10:00:00Z", done: false });
    expect(by("Dig")).toMatchObject({ done: true, completed: "2026-12-02T10:00:00Z" });
    expect(by("Call mum")).toMatchObject({ scheduled: "today" });
    expect((by("Buy seeds").$raw as { attributes: { notes: string } }).attributes.notes).toBe("Tomatoes");
  });
  it("a flat dump and a things:///json link read too", () => {
    const flat = parseThings(JSON.stringify({ areas: [{ uuid: "a1", title: "Home" }], todos: [{ uuid: "t1", title: "Fix tap", status: "completed", deadline: "2026-12-05", area_title: "Home", project_title: "House", tags: "diy, tools", stop_date: "2026-12-04" }, { uuid: "t2", title: "Skip", status: "canceled" }] }));
    expect(flat.map((r) => r.externalId)).toEqual(["a1", "t1", "t2"]);
    expect(flat[1]).toMatchObject({ done: true, due: "2026-12-05", area: "Home", project: "House", labels: ["diy", "tools"] });
    expect(flat[2]).toMatchObject({ done: false, canceled: true });
    expect(parseThings(`things:///json?data=${encodeURIComponent(THINGS)}`)).toHaveLength(4);
  });
  it("lands in action items and re-imports in place", () => {
    const imp = into("action-items", "actions", parseThings(THINGS), "things");
    expect(imp.mapped).toEqual(expect.arrayContaining(["action", "due", "done"]));
    const [once, again] = twice(imp.items, "actions");
    expect(again).toEqual(once);
    expect((once.actions as unknown[]).length).toBe(4);
  });
});

const TICKTICK = `"Date: 2026-12-10+0000"\n"Version: 6.0"\n"Status: 0 Normal 1 Completed 2 Archived"\n` +
  `"Folder Name","List Name","Title","Kind","Tags","Content","Is Check list","Start Date","Due Date","Reminder","Repeat","Priority","Status","Created Time","Completed Time","Order","Timezone","Is All Day","Is Floating","Column Name","Column Order","View Mode","taskId","parentId"\n` +
  `"Home","Chores","Water plants","TEXT","garden, weekly","Use the can\nnot the hose","N","2026-12-12T09:00:00+0000","2026-12-12T10:00:00+0000","TRIGGER:PT0S","RRULE:FREQ=WEEKLY;INTERVAL=1","5","0","2026-12-01T08:00:00+0000","","1","UTC","false","false","","","list","101",""\n` +
  `"Home","Chores","Shopping","CHECKLIST","","▫Milk\n▪Eggs","Y","","2026-12-14T00:00:00+0000","","","1","1","2026-12-01T08:00:00+0000","2026-12-13T18:00:00+0000","2","UTC","true","false","","","list","102",""\n` +
  `"","Inbox","Sub item","TEXT","","","N","","","","","0","2","","","3","UTC","false","false","","","list","103","101"\n`;

// Hand-written from the public descriptions of the formats; no real export has been read.
describe("one odd card or row never stops an import", () => {
  it("a suspended or buried learning card keeps its epoch due; a card that can't be read is left out and named", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const dir = mkdtempSync(join(tmpdir(), "anki-")), file = join(dir, "c.anki2");
    try {
      copyFileSync("test/fixtures/import/collection.anki2", file);
      const db = new DatabaseSync(file), ids = db.prepare("select id from cards order by id").all().map((c) => Number(c.id));
      db.prepare("update cards set type = 3, queue = -1, due = 1770000000 where id = ?").run(ids[0]);
      db.prepare("update cards set type = 2, queue = 2, due = 500000000 where id = ?").run(ids[1]); // no such date
      db.close();
      const rows = parseApkg(zipSync({ "collection.anki2": new Uint8Array(readFileSync(file)) }));
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ state: 3, due: "2026-02-02T02:40:00.000Z" });
      expect(rows.skipped).toEqual([{ title: "hablar" }]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("TickTick: an all-day date is the day in the task's zone", () => {
    const due = (when: string, zone: string) => parseTickTick(`"List Name","Title","Due Date","Timezone","Is All Day"\n"Inbox","t","${when}","${zone}","true"\n`)[0].due;
    expect(due("2026-03-01T18:30:00+0000", "Asia/Kolkata")).toBe("2026-03-02");
    expect(due("2026-03-02T05:00:00+0000", "America/New_York")).toBe("2026-03-02");
    expect(due("2026-12-14T00:00:00+0000", "UTC")).toBe("2026-12-14");
    expect(due("2026-12-14T00:00:00+0000", "")).toBe("2026-12-14");
    expect(due("soon", "Asia/Kolkata")).toBe("soon");
  });
  it("Anki text: id, note type and deck columns are not the card, and HTML becomes text", () => {
    const file = "#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\nkX3$f\tBasic\tSpanish::Verbs\t<b>hablar</b>\tto speak<br>&#99999999;\tverbs spanish\n";
    expect(readFile("anki", file)).toEqual([{ externalId: "kX3$f", deck: "Spanish::Verbs", front: "**hablar**", back: "to speak\n&#99999999;", labels: ["verbs", "spanish"] }]);
  });
});

describe("TickTick", () => {
  const rows = parseTickTick(TICKTICK);
  it("skips the preamble; list, tags, priority, recurrence, checklist, status", () => {
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ externalId: "101", title: "Water plants", notes: "Use the can\nnot the hose", labels: ["garden", "weekly"], list: "Chores", folder: "Home", priority: 1, rule: "FREQ=WEEKLY;INTERVAL=1", repeat: "week", due: "2026-12-12T10:00:00+0000", done: false });
    expect(rows[1]).toMatchObject({ checklist: [{ title: "Milk", done: false }, { title: "Eggs", done: true }], priority: 3, done: true, due: "2026-12-14", completed: "2026-12-13T18:00:00+0000" });
    expect(rows[2]).toMatchObject({ parent: "101", archived: true, done: false });
    expect((rows[0].$raw as Record<string, string>).Timezone).toBe("UTC");
  });
  it("lands in action items and re-imports in place", () => {
    const imp = into("action-items", "actions", rows, "ticktick");
    const [once, again] = twice(imp.items, "actions");
    expect(again).toEqual(once);
    expect(imp.items.map((i) => i.id)).toEqual(["ticktick-101", "ticktick-102", "ticktick-103"]);
  });
  it("a file with no header has nothing to import", () => expect(parseTickTick("a,b\n1,2")).toEqual([]));
});

describe("quick add", () => {
  const now = new Date(2026, 11, 14, 9, 0);
  it("a line becomes fields, with !high, !medium, !low as priorities", () => {
    expect(quickAdd("milk tomorrow 5pm #shop !high", ["title", "due", "time", "tags", "priority"], now)).toEqual({ title: "milk", due: "2026-12-15", time: "17:00", tags: ["shop"], priority: 1 });
    expect(quickAdd("call Sam !low", ["title", "priority"], now)).toEqual({ title: "call Sam", priority: 3 });
    expect(quickAdd("x !medium", undefined, now).priority).toBe(2);
    expect(quickAdd("milk !2", ["title", "priority"], now)).toEqual({ title: "milk", priority: 2 });
  });
});

describe("barcode kinds for the QR component", () => {
  it("draws code128, ean13, datamatrix and pdf417 as SVG", () => {
    for (const [kind, value] of [["code128", "ABC-123"], ["ean13", "5901234123457"], ["datamatrix", "hello"], ["pdf417", "hello"], ["qr", "hi"]]) expect(barcode(kind, value)).toMatch(/^<svg viewBox="0 0 \d+ \d+"/);
    expect(barcode("ean13", "12")).toBe(""); // a value the kind cannot hold draws nothing
  });
});
