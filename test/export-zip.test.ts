// Any app goes out as a ZIP of Markdown and CSV, and the same ZIP reads back equal (ADR 0177).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { zipOut } from "../src/shell/sys/zipOut";
import { readZip, zipNotes, zipRows } from "@utopia/import/zip";
import { parsePackage } from "@utopia/runtime/package";
import { mdToBlocks } from "@utopia/blocks/noteMd";
import { make } from "@utopia/blocks/editor";
import { notionDb } from "@utopia/blocks/notionRows";

const app = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const names = (z: Uint8Array) => Object.keys(unzipSync(z)).sort();
const PNG = "f-notes-0123456789abcdef.png", bytes = new Uint8Array([137, 80, 78, 71, 1]);
const get = async (n: string) => (n === PNG ? { bytes, mime: "image/png" } : null);

describe("out as a ZIP and back", () => {
  it("an app's lists: one CSV each, equal when read again", async () => {
    const pkg = app("habits"), data = { habits: [{ id: "a", name: "Run, \"fast\"", done: true }, { id: "b", name: "Read\ntwice", done: false }] };
    const { bytes: z } = await zipOut(pkg, data as never, get), rows = zipRows(readZip(z, "zip"), "habits");
    expect(names(z)).toEqual(["habits.csv"]);
    expect(rows.map((r) => [r.name, r.done])).toEqual([["Run, \"fast\"", "true"], ["Read\ntwice", "false"]]);
  });
  it("Notes: pages, sub-pages, folders, tags, a table with a record's page, links and a picture", async () => {
    const { schema, rows } = notionDb([{ id: "r1", t: "Milk", n: 2, ok: true, d: "2026-12-03" }, { id: "r2", t: "Milk", n: 3, ok: false }], { id: "db", title: "Shop", props: [{ name: "Name", field: "t", type: "title" }, { name: "Qty", field: "n", type: "number" }, { name: "Got", field: "ok", type: "checkbox" }, { name: "Day", field: "d", type: "date" }] });
    rows[1]!.children = mdToBlocks("From the **farm**");
    const db = { ...make("child_database"), child_database: { title: "Shop", views: [], database: { schema, rows } } } as never;
    const pages = [
      { id: "p", title: "Trip: a/b?", folder: "Travel", tags: ["x", "y"], children: [...mdToBlocks(`See [[Sub]].\n\n![me](file:///phone/${PNG})\n\n\`\`\`\n[[Sub]]\n\`\`\``), db] },
      { id: "c", title: "Sub", parent: "p", children: mdToBlocks("## Head\n- [x] one\n  - two") },
      { id: "old", title: "Sub", body: "plain", parent: "gone" },
      { id: "t", title: "Binned", trashed: true, children: [] },
    ];
    const { bytes: z, left } = await zipOut(app("notes"), { pages } as never, get);
    expect(left).toEqual([]);
    expect(names(z)).toEqual(["Sub.md", "Travel/Trip a b.md", "Travel/Trip a b/Shop.csv", "Travel/Trip a b/Shop/Milk.md", "Travel/Trip a b/Sub.md", `files/${PNG}`]);
    expect(strFromU8(unzipSync(z)["Travel/Trip a b/Shop.csv"]!)).toBe("Name,Qty,Got,Day\nMilk,2,Yes,2026-12-03\nMilk,3,No,");
    const back = zipNotes(readZip(z, "zip")).items, trip = back.find((r) => r.title === "Trip: a/b?")!;
    expect(back).toHaveLength(3);
    expect(trip).toMatchObject({ folder: "Travel", tags: ["x", "y"] });
    expect(back.filter((r) => r.title === "Sub").map((r) => [r.parent, r.body]).sort()).toEqual([["", "plain"], [trip.id, "## Head\n- [x] one\n  - two"]]);
    const kids = trip.children as { type: string; code?: { rich_text: { plain_text: string }[] }; child_database?: { database: { rows: { properties: unknown; children?: unknown[] }[] } } }[];
    expect(kids.map((b) => b.type)).toEqual(["paragraph", "image", "code", "child_database"]);
    expect(kids[2]!.code!.rich_text[0]!.plain_text).toBe("[[Sub]]");
    const again = kids[3]!.child_database!.database.rows;
    expect(again.map((r) => r.children?.length ?? 0)).toEqual([0, 1]);
    expect(again.map((r) => (r.properties as { Qty: { number: number } }).Qty.number)).toEqual([2, 3]);
  });
  it("names a picture that isn't on this device", async () => {
    const { left } = await zipOut(app("notes"), { pages: [{ id: "p", title: "P", children: mdToBlocks("![x](media:f-notes-ffffffffffffffff.png)") }] } as never, get);
    expect(left).toEqual(["f-notes-ffffffffffffffff.png"]);
  });
});
