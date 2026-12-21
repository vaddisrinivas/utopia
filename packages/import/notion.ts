// Notion export → rows. A database exports as CSV (one row per record); a page exports as Markdown (one row). Pure.
import { strFromU8, unzipSync } from "fflate";
import { parseCsvRows } from "@utopia/runtime/formats/csv";
import type { ImportRow } from ".";

/** A `# Title` heading, then optional `Key: value` property lines, then the body. Matches Notion's Markdown page export. */
function parseNotionMarkdown(text: string): ImportRow {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const title = lines[i]?.replace(/^#\s+/, "").trim() ?? "";
  i++;
  const row: ImportRow = { title, $raw: text };
  while (i < lines.length && !lines[i].trim()) i++;
  // Property lines sit right under the title as `Key: value`; stop at the first line that isn't one.
  while (i < lines.length) {
    const m = /^([A-Za-z][\w /-]*):\s*(.*)$/.exec(lines[i].trim());
    if (!m || !lines[i].trim()) break;
    row[m[1].trim().toLowerCase()] = m[2].trim();
    i++;
  }
  const body = lines.slice(i).join("\n").trim();
  if (body) row.text = body;
  return row;
}

/** Markdown when the first non-blank line is a `#` heading; otherwise treat the file as a database CSV. */
export function parseNotion(text: string): ImportRow[] {
  return text.replace(/^﻿/, "").trimStart().startsWith("#") ? [parseNotionMarkdown(text)] : parseCsvRows(text);
}

/** A Notion "Export" zip (Markdown & CSV): every page `.md` is a row, every database `.csv` its records (`*_all.csv` repeats the plain one, so it is skipped). Not a zip: read as text. */
export function parseNotionBytes(data: Uint8Array): ImportRow[] {
  if (data[0] !== 0x50 || data[1] !== 0x4b) return parseNotion(strFromU8(data));
  const files = unzipSync(data, { filter: (f) => /\.(md|csv)$/i.test(f.name) && !/_all\.csv$/i.test(f.name) && !f.name.startsWith("__MACOSX") });
  return Object.keys(files).sort().flatMap((n) => parseNotion(strFromU8(files[n])).map((r) => (/\.md$/i.test(n) ? { ...r, folder: n.split("/").slice(-2, -1)[0] ?? "" } : r)));
}
