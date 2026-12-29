// Interchange formats: every format reads a small real-shaped file and writes rows back that read the same (round trip).
import { describe, expect, it } from "vitest";
import { FORMATS, readFile, writeFile } from "@utopia/runtime/formats/formats";
import { SOURCES } from "@utopia/import";
import { utopiaFunctions as U } from "@utopia/runtime/functions";

const strip = (l: Record<string, unknown>[], ...drop: string[]) => l.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !drop.includes(k))));
const trip = (f: string, text: string, ...drop: string[]) => { const a = readFile(f, text), b = readFile(f, writeFile(f, a)); return [strip(a, ...drop), strip(b, ...drop)]; };

describe("interchange formats", () => {
  it("vCard: contacts with several phones round trip", () => {
    const v = "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:u1\r\nFN:Ada Lovelace\r\nTEL;TYPE=CELL:+1 555 0100\r\nTEL:+1 555 0101\r\nEMAIL:ada@example.com\r\nORG:Analytical Engines\r\nBDAY:1815-12-10\r\nNOTE:Hi\\, there\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Bob\r\nEND:VCARD\r\n";
    const rows = readFile("vcard", v);
    expect(rows[0]).toMatchObject({ title: "Ada Lovelace", phone: ["+1 555 0100", "+1 555 0101"], email: "ada@example.com", org: "Analytical Engines", notes: "Hi, there" });
    expect(rows[0].birthday).toBe("1815-12-10");
    expect(rows[1]).toEqual({ title: "Bob" });
    const [a, b] = trip("vcard", v);
    expect(b[0]).toEqual(a[0]);
    expect(b).toEqual(a);
  });

  it("iCalendar: reuses the calendar engine", () => {
    const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//x//EN\r\nBEGIN:VEVENT\r\nUID:e1\r\nDTSTART:20261201T090000Z\r\nDTEND:20261201T100000Z\r\nSUMMARY:Standup\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    const rows = readFile("ical", ics);
    expect(rows[0]).toMatchObject({ title: "Standup", externalId: "e1" });
    expect(readFile("ical", writeFile("ical", rows))[0].title).toBe("Standup");
  });

  it("GPX: a track and a waypoint round trip with distance", () => {
    const g = `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="51.5" lon="-0.12"><ele>11</ele><name>Start</name></wpt><trk><name>Morning run</name><trkseg><trkpt lat="51.5" lon="-0.12"><ele>10</ele><time>2026-12-01T08:00:00Z</time></trkpt><trkpt lat="51.51" lon="-0.12"><ele>12</ele><time>2026-12-01T08:05:00Z</time></trkpt></trkseg></trk></gpx>`;
    const rows = readFile("gpx", g);
    expect(rows[0]).toMatchObject({ kind: "track", title: "Morning run", distance: 1.11, minutes: 5, track: { type: "LineString", coordinates: [[-0.12, 51.5, 10], [-0.12, 51.51, 12]] } });
    expect(rows[1]).toMatchObject({ kind: "waypoint", title: "Start", lat: 51.5, lon: -0.12, ele: 11 });
    const [a, b] = trip("gpx", g);
    expect(b).toEqual(a);
  });

  it("FIT: a binary activity reads as one track and writes back", () => {
    const track = { type: "LineString", coordinates: [[-0.12, 51.5, 100], [-0.12, 51.501, 101], [-0.12, 51.502, 102]] };
    const b64 = writeFile("fit", [{ date: "2026-12-01T08:00:00Z", track, times: ["2026-12-01T08:00:00Z", "2026-12-01T08:00:10Z", "2026-12-01T08:00:20Z"] }]);
    const [t] = readFile("fit", b64);
    expect(t).toMatchObject({ kind: "track", date: "2026-12-01T08:00:00.000Z", minutes: 0 });
    const c = (t.track as { coordinates: number[][] }).coordinates;
    expect(c).toHaveLength(3);
    expect(c[2][1]).toBeCloseTo(51.502, 4);
    expect(c[2][2]).toBeCloseTo(102, 0);
  });

  it("Markdown: front matter, title, body and tags (Obsidian) round trip, several notes on form feeds", () => {
    const m = "---\ntitle: Plan\ntags: [work, q4]\ndue: 2026-12-20\n---\n\nShip it #urgent and see [[Roadmap]].\n";
    const [r] = readFile("markdown", m);
    expect(r).toMatchObject({ title: "Plan", due: "2026-12-20", labels: ["work", "q4", "urgent"], text: "Ship it #urgent and see [[Roadmap]]." });
    expect(readFile("markdown", "# Just a note\n\nBody here")[0]).toEqual({ title: "Just a note", text: "Body here" });
    const two = writeFile("markdown", [{ title: "A", text: "one" }, { title: "B", text: "two", labels: ["x"] }]);
    expect(readFile("markdown", two).map((x) => x.title)).toEqual(["A", "B"]);
    const [a, b] = trip("markdown", m);
    expect(b).toEqual(a);
  });

  it("Trello: cards, lists, labels and checklists; writes a board back", () => {
    const j = JSON.stringify({ lists: [{ id: "l1", name: "Doing" }], cards: [{ id: "c1", name: "Fix bug", desc: "Crash", due: "2026-12-09T00:00:00.000Z", dueComplete: true, idList: "l1", labels: [{ name: "bug", color: "red" }], shortUrl: "https://trello.com/c/x", closed: false, idChecklists: ["k1"] }], checklists: [{ id: "k1", idCard: "c1", checkItems: [{ name: "repro" }] }] });
    expect(readFile("trello", j)[0]).toMatchObject({ title: "Fix bug", notes: "Crash", list: "Doing", done: true, labels: ["bug"], subtasks: ["repro"], externalId: "c1" });
    const back = readFile("trello", writeFile("trello", readFile("trello", j)));
    expect(back[0]).toMatchObject({ title: "Fix bug", list: "Doing", labels: ["bug"], done: true });
  });

  it("Linear: nodes in any wrapper; writes issues back", () => {
    const j = JSON.stringify({ data: { issues: { nodes: [{ identifier: "ENG-1", title: "Ship", description: "now", priority: 2, state: { name: "In Progress" }, assignee: { name: "Sam" }, labels: { nodes: [{ name: "api" }] }, dueDate: "2026-12-30", url: "https://linear.app/x" }] } } });
    const rows = readFile("linear", j);
    expect(rows[0]).toMatchObject({ externalId: "ENG-1", title: "Ship", status: "In Progress", priority: 2, assignee: "Sam", labels: ["api"], due: "2026-12-30" });
    expect(readFile("linear", writeFile("linear", rows))[0]).toMatchObject({ title: "Ship", status: "In Progress", priority: 2, labels: ["api"] });
  });

  it("Anki: tab separated text with directives round trips, tags from their column", () => {
    const a = "#separator:tab\n#html:true\n#tags column:3\nbonjour\thello\tfr basics\nmerci\tthanks\tfr\n";
    const rows = readFile("anki", a);
    expect(rows).toEqual([{ front: "bonjour", back: "hello", labels: ["fr", "basics"] }, { front: "merci", back: "thanks", labels: ["fr"] }]);
    expect(readFile("anki", writeFile("anki", rows))).toEqual(rows);
  });

  it("Goodreads and Letterboxd CSV round trip", () => {
    const g = 'Book Id,Title,Author,ISBN13,My Rating,Number of Pages,Year Published,Date Read,Date Added,Bookshelves,Exclusive Shelf,My Review\n42,"Dune, Part 1",Frank Herbert,"=""9780441172719""",5,412,1965,2026/11/03,2026/10/01,"sci-fi, classics",read,Great\n';
    expect(readFile("goodreads", g)[0]).toMatchObject({ externalId: "42", title: "Dune, Part 1", isbn: "9780441172719", rating: 5, finished: "2026-11-03", status: "read", labels: ["sci-fi", "classics"] });
    const [a, b] = trip("goodreads", g);
    expect(b).toEqual(a);
    const l = "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-12-02,Heat,1995,https://boxd.it/abc,4.5,Yes,crime,2026-12-01\n";
    expect(readFile("letterboxd", l)[0]).toMatchObject({ title: "Heat", year: 1995, rating: 4.5, rewatch: true, watched: "2026-12-01", labels: ["crime"] });
    const [c, d] = trip("letterboxd", l);
    expect(d).toEqual(c);
  });

  it("Recipe: JSON-LD bare, in @graph, or inside a page; durations and steps", () => {
    const ld = { "@context": "https://schema.org", "@graph": [{ "@type": "WebSite" }, { "@type": "Recipe", name: "Pancakes", recipeIngredient: ["1 cup flour", "1 egg"], recipeInstructions: [{ "@type": "HowToStep", text: "Mix" }, { "@type": "HowToSection", itemListElement: [{ "@type": "HowToStep", text: "Fry" }] }], prepTime: "PT10M", cookTime: "PT15M", recipeYield: ["4 servings", "4"], author: { name: "Sam" }, keywords: "breakfast, easy" }] };
    const page = `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head></html>`;
    for (const src of [JSON.stringify(ld), page]) expect(readFile("recipe", src)[0]).toMatchObject({ title: "Pancakes", ingredients: ["1 cup flour", "1 egg"], steps: ["Mix", "Fry"], minutes: 25, servings: "4 servings", author: "Sam", labels: ["breakfast", "easy"] });
    const [a, b] = trip("recipe", page);
    expect(b).toEqual(a);
  });

  it("formulas and the Import list use the one registry", () => {
    expect(U.readFile.run({ format: "anki", text: "a\tb\n" }, {} as never)).toEqual([{ front: "a", back: "b" }]);
    expect(U.readFile.run({ format: "nope", text: "x" }, {} as never)).toEqual([]);
    expect(U.writeFile.run({ format: "anki", list: [{ front: "a", back: "b" }] }, {} as never)).toContain("a\tb\t");
    expect((U.fileFormats.run({}, {} as never) as { value: string }[]).map((f) => f.value)).toEqual(Object.keys(FORMATS));
    for (const f of Object.values(FORMATS).filter((x) => !x.binary)) expect(SOURCES.some((s) => s.id === f.id), f.id).toBe(true);
  });
});
describe("nothing a file says is lost", () => {
  it("a recipe's time with years and months in it, as many sites write it", () => {
    const m = (totalTime: string) => readFile("recipe", JSON.stringify({ "@type": "Recipe", name: "x", totalTime }))[0].minutes;
    expect([m("P0Y0M0DT0H35M0.000S"), m("PT1H5M"), m("P1DT2H"), m("P20M")]).toEqual([35, 65, 1560, 20]);
  });
  it("Markdown keeps a row's notes beside its text, or as the text when that is empty", () => {
    expect(readFile("markdown", writeFile("markdown", [{ title: "a", text: "", notes: "keep" }]) as string)[0]).toMatchObject({ text: "keep" });
    expect(readFile("markdown", writeFile("markdown", [{ title: "a", text: "one", notes: "two" }]) as string)[0]).toMatchObject({ text: "one", notes: "two" });
  });
  it("a tag of two words in a YAML list is one tag", () => expect(readFile("markdown", "---\ntags: [To Read, b]\n---\nx")[0].labels).toEqual(["To Read", "b"]));
  it("Anki text parted by a colon or by the sign itself", () => { for (const [name, by] of [["Colon", ":"], [";", ";"]]) expect(readFile("anki", `#separator:${name}\na${by}b`)[0]).toMatchObject({ front: "a", back: "b" }); });
});
describe("lists and dates in formulas", () => {
  const run = (n: string, a: object) => U[n].run(a as never, {} as never);
  it("the largest and smallest of a very long list", () => { const list = Array.from({ length: 200_000 }, (_, n) => ({ n })); expect([run("max", { list, field: "n" }), run("min", { list, field: "n" })]).toEqual([199_999, 0]); });
  it("search finds quotes, and words without their accents", () => { const list = [{ t: 'the "big" café' }]; expect(['"big"', "cafe", "CAFÉ", "tea"].map((search) => run("count", { list, search }))).toEqual([1, 1, 1, 0]); });
});
