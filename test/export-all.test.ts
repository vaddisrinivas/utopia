// @no-shell
// H090: every catalog app can hand its data back in an open format. Each list exports as CSV that its own importer reads back whole;
// the app's data as a whole is plain JSON (the backup's own shape); apps with date fields also yield ICS.
import { readFileSync } from "node:fs";
import { keptFiles } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { columns, csvLists, exportCsv, parseImport } from "@utopia/import/csvApp";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { parseCsv } from "@utopia/blocks/csvText";
import { writeIcs } from "@utopia/blocks/calendar";

const apps = keptFiles("apps/").map((f) => [f, parsePackage(JSON.parse(readFileSync(f, "utf8")))] as const);

describe("guaranteed open-format export (H090)", () => {
  it("every app with a list exports it as CSV whose header is its fields and that imports back", () => {
    let withLists = 0;
    const bad: string[] = [];
    for (const [f, pkg] of apps) {
      const data = initialData(pkg), lists = csvLists(pkg, data).filter((l) => Object.keys(columns(pkg, data, l)).length); // a game's built-in word list of plain text has no fields: not the person's data
      if (lists.length) withLists++;
      for (const list of lists) {
        const cols = Object.keys(columns(pkg, data, list)), csv = exportCsv(pkg, data, list), [head] = parseCsv(csv);
        if (JSON.stringify(head) !== JSON.stringify(cols)) bad.push(`${f}/${list}: header`);
        const items = Array.isArray(data[list]) ? (data[list] as unknown[]).length : 0;
        if (items && cols.length) { const back = parseImport(pkg, data, list, csv); if (back.items.length !== items || back.unknown.length) bad.push(`${f}/${list}: round trip`); }
      }
    }
    expect(bad).toEqual([]);
    expect(withLists).toBeGreaterThan(apps.length * 0.8); // the rest are calculators and timers with nothing to keep
  });
  it("every app's data is plain JSON that survives a round trip", () => {
    for (const [, pkg] of apps) { const d = initialData(pkg); expect(JSON.parse(JSON.stringify(d))).toEqual(d); }
  });
  it("dated items become an ICS calendar", () => {
    const ics = writeIcs([{ id: "1", title: "Visit", date: "2026-03-01", time: "10:00" }]);
    expect(ics).toMatch(/BEGIN:VCALENDAR[\s\S]*SUMMARY:Visit[\s\S]*END:VCALENDAR/);
  });
});
