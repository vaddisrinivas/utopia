// Notion export → rows. A database exports as CSV (one row per record); a page exports as Markdown (one row). Pure.
import { parseCsvRows } from "./csv";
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
