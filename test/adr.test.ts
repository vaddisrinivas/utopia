// Decision records stay honest: the index lists every record with the record's own status and date, and an Accepted record
// doesn't say its work is "in progress" (that text drifted once: ADR 0017 stayed "In progress" after it shipped).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = "docs/decisions", read = (f: string) => readFileSync(`${dir}/${f}`, "utf8");
const files = readdirSync(dir).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
const rows = [...read("index.md").matchAll(/^\| \[(\d{4})\]\(([^)]+)\) \| (.+?) \| (\w+) \| (\d{4}-\d{2}-\d{2}) \|$/gm)].map(([, n, file, title, status, date]) => ({ n, file, title, status, date }));
const STATUSES = ["Proposed", "Accepted", "Deferred", "Superseded", "Rejected"];

describe("decision records", () => {
  it("every record is in the index once, and every row has its file", () => {
    expect(rows.map((r) => r.file)).toEqual(files);
    expect(files.map((f) => f.slice(0, 4))).toEqual(files.map((_, i) => String(i + 1).padStart(4, "0"))); // numbered 0001.. without gaps
  });
  it.each(files)("%s: index status and date match the record", (f) => {
    const text = read(f), row = rows.find((r) => r.file === f)!;
    expect(/^- Status: (\w+)/m.exec(text)?.[1], `${f} has no "- Status:" line`).toBe(row.status);
    expect(STATUSES).toContain(row.status);
    expect(/^- Date: (\d{4}-\d{2}-\d{2})/m.exec(text)?.[1], `${f} has no "- Date:" line`).toBe(row.date);
    expect(text.split("\n")[0], "the heading").toMatch(new RegExp(`^# ADR ${row.n}: `));
  });
  it("an Accepted record is finished: no 'in progress', 'not final' or TODO in it", () => {
    for (const f of files) if (rows.find((r) => r.file === f)!.status === "Accepted") expect(read(f), f).not.toMatch(/\bin progress\b|\bnot final\b|\bTODO\b|\bTBD\b/i);
  });
});
