// A ZIP of Markdown and CSV comes in (ADR 0177). The Notion shapes here are written from its help pages and the source of open parsers, not from a real export.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync, type Zippable } from "fflate";
import { readZip, zipNotes, zipRows, ZIPS } from "@utopia/import/zip";
import { parseNotionBytes } from "@utopia/import/notion";

const N = "0123456789abcdef0123456789abcde", id = (n: number) => N + n.toString(16);
const zip = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])) as Zippable);
const notion = (files: Record<string, string | Uint8Array>) => readZip(zip(files), "notion");
const tasks = `Tasks ${id(1)}`;
const TASKS = {
  [`${tasks}.csv`]: "\uFEFFName,Status\nPay rent,Done\n",
  [`${tasks}_all.csv`]: "\uFEFFName,Status,Due,Paid,Project\nPay rent,Done,\"December 3, 2026\",Yes,Home (Home%20" + id(9) + ".md)\nCall Ann,Open,\"December 4, 2026\",No,../Home%20" + id(9) + ".md\n",
  [`${tasks}/Pay rent ${id(2)}.md`]: "# Pay rent\n\nStatus: Done\nDue: December 3, 2026\nPaid: Yes\n\nAsk for a receipt.\n",
};

describe("a ZIP of Markdown and CSV", () => {
  it("reads every record once: the full table wins over its view, and a record's own page joins its row", () => {
    const b = notion({ ...TASKS, "__MACOSX/._x.md": "junk", ".DS_Store": "junk" });
    expect(b.skipped).toEqual([]);
    expect(zipRows(b).map(({ externalId: _e, ...r }) => r)).toEqual([
      { Name: "Pay rent", Status: "Done", Due: "2026-12-03", Paid: "Yes", Project: "Home", text: "Ask for a receipt." },
      { Name: "Call Ann", Status: "Open", Due: "2026-12-04", Paid: "No", Project: "Home" },
    ]);
  });
  it("reads a ZIP inside the ZIP, in parts, where the reader before this one found nothing", () => {
    const outer = zip({ "ExportBlock-1-Part-1.zip": zip(TASKS), "ExportBlock-1-Part-2.zip": zip({ [`Plan ${id(3)}.md`]: "# Plan\n\nBody" }) });
    expect(parseNotionBytes(outer)).toEqual([]);
    const b = readZip(outer, "notion");
    expect([b.tables.length, b.pages.map((p) => p.title)]).toEqual([1, ["Plan"]]);
  });
  it("names a file it can't read and brings in the others", () => {
    const good = zip({ "a.md": "# A\n\nfine", "c.csv": "Name\nX\n" }), b = notion({ "a.md": "# A\n\nfine", "bad.md": new Uint8Array([0xff, 0xfe, 0, 1]), "bad.csv": "Name\n\"open\n", "Part-1.zip": "not a zip", "in.zip": good });
    expect(b.skipped.map((s) => s.title).sort()).toEqual(["Part-1.zip", "bad.csv", "bad.md"]);
    expect([b.pages.length, b.tables.length]).toEqual([1, 1]); // the same page in both is one page
  });
  it("a file whose packed bytes are broken doesn't stop the rest", () => {
    const z = zipSync({ "a.md": strToU8("# A\n\n" + "alpha ".repeat(50)), "b.md": strToU8("# B\n\n" + "beta ".repeat(50)) }), at = 30 + "a.md".length;
    z.fill(0xff, at, at + 12);
    const b = readZip(z, "notion");
    expect([b.pages.map((p) => p.title), b.skipped.map((s) => s.title)]).toEqual([["B"], ["a.md"]]);
  });
  it("never trusts a path: .. and a leading / stay inside", () => {
    const b = notion({ "../../etc/Plan.md": "# Plan", "/abs/__proto__.csv": "__proto__,Name\nx,Y\n", "a\\b\\Win.md": "# Win" });
    expect(b.pages.map((p) => p.path).sort()).toEqual(["a/b/Win", "etc/Plan"]);
    expect(b.tables[0]!.path).toBe("abs/__proto__");
    expect(JSON.stringify(zipRows(b))).not.toContain("\"__proto__\"");
    expect(({} as Record<string, unknown>).Name).toBeUndefined();
  });
  it("refuses one that unpacks too large, before unpacking it, and one nested too deep", () => {
    const z = zip({ "a.md": "# A" }), huge = zip({ "a.md": new Uint8Array(101 * 2 ** 20) });
    expect(huge.length).toBeLessThan(2 ** 20);
    expect(() => readZip(huge, "notion")).toThrow(/more than 100 MB/);
    expect(() => readZip(zip({ "in.zip": huge }), "notion")).toThrow(/more than 100 MB/);
    let deep = z;
    for (let i = 0; i < 5; i++) deep = zip({ "in.zip": deep });
    expect(() => readZip(deep, "notion")).toThrow(/more than 3 deep/);
    expect(() => readZip(strToU8("PK\u0003\u0004nope"), "notion")).toThrow(/couldn't be read/);
  });
  it("a file that says it is smaller than it is can't grow past what it says", () => {
    const z = zip({ "a.md": "# A\n\n" + "x".repeat(5000) }), v = new DataView(z.buffer, z.byteOffset);
    for (let i = 0; i < z.length - 28; i++) if (v.getUint32(i, true) === 0x02014b50) v.setUint32(i + 24, 10, true);
    const b = readZip(z, "notion");
    expect(b.pages.every((p) => p.body.length < 10)).toBe(true);
  });
  it("a list of the same name takes only its own table", () => {
    const b = readZip(zip({ "habits.csv": "name\nRun\n", "log.csv": "name\nMonday\n", "Read me.md": "# Read me" }), "zip");
    expect(zipRows(b, "habits").map((r) => r.name)).toEqual(["Run"]);
    expect(zipRows(b, "other")).toHaveLength(3);
  });
  it("front matter (Obsidian) gives a page its tags", () => expect(zipNotes(readZip(zip({ "N.md": "---\ntags: [a, b]\n---\nHi" }), "zip")).items[0]).toMatchObject({ title: "N", tags: ["a", "b"], body: "Hi" }));
  it("the sources are data: each row has what the reader asks for", () => { for (const s of ZIPS) for (const k of ["skip", "cut", "zips"] as const) expect(() => new RegExp(s[k])).not.toThrow(); });
});

describe("into Notes", () => {
  const files = { [`Home ${id(9)}.md`]: `# Home\n\nSee [Sub](Home%20${id(9)}/Sub%20${id(8)}.md).\n\n[Tasks](Home%20${id(9)}/${encodeURI(tasks)}.csv)\n\n![pic](Home%20${id(9)}/a%20(1).png)`, [`Home ${id(9)}/Sub ${id(8)}.md`]: "# Sub\n\n- [x] one", [`Home ${id(9)}/a (1).png`]: new Uint8Array([1, 2]), ...Object.fromEntries(Object.entries(TASKS).map(([k, v]) => [`Home ${id(9)}/${k}`, v])) };
  it("keeps pages under their page, the table where it stood with typed columns, links and pictures", () => {
    const { items } = zipNotes(notion(files)), home = items.find((r) => r.title === "Home")!, sub = items.find((r) => r.title === "Sub")!;
    expect(items).toHaveLength(2);
    expect(sub.parent).toBe(home.id);
    const blocks = home.children as { type: string; child_database: { database: { schema: { properties: Record<string, { type: string }> }; rows: { children?: unknown[] }[] } } }[];
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "child_database", "image"]);
    const db = blocks[1]!.child_database.database;
    expect(Object.fromEntries(Object.entries(db.schema.properties).map(([k, v]) => [k, v.type]))).toEqual({ Name: "title", Status: "rich_text", Due: "date", Paid: "checkbox", Project: "rich_text" });
    expect(db.rows.map((r) => r.children?.length ?? 0)).toEqual([1, 0]);
    expect(home.body).toContain("[[Sub]]");
    expect(JSON.stringify(blocks[2])).toContain("zip:");
  });
  it("the same file again adds nothing; a page in Trash comes back as a new one", () => {
    const b = notion(files), first = zipNotes(b).items, again = zipNotes(notion(files), first);
    expect([again.items, again.had.sort()]).toEqual([[], ["Home", "Sub"]]);
    const back = zipNotes(b, first.map((r) => ({ ...r, trashed: true }))).items;
    expect(back.filter((r) => first.some((f) => f.id === r.id))).toEqual([]);
    expect(back).toHaveLength(2);
  });
});
