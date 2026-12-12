// Todoist export → task rows. CSV (backup/template) or JSON (Sync-API export). Pure.
import { parseCsv } from "../../src/utopia/csvText";
import type { ImportRow } from ".";

const str = (v: unknown) => (v == null ? "" : String(v));

/** Sync-API JSON: an array of items, or an object with an `items` array (projects/labels ignored). */
function fromJson(text: string): ImportRow[] {
  const root: unknown = JSON.parse(text);
  const items = Array.isArray(root) ? root : Array.isArray((root as { items?: unknown })?.items) ? (root as { items: unknown[] }).items : [];
  return items.filter((it): it is Record<string, unknown> => !!it && typeof it === "object").map((it) => {
    const due = it.due as { date?: string; string?: string } | string | null | undefined;
    const row: ImportRow = { title: str(it.content), $raw: it };
    if (it.id != null) row.externalId = str(it.id);
    if (it.description) row.notes = str(it.description);
    const d = typeof due === "string" ? due : due?.date ?? due?.string;
    if (d) row.due = d;
    if (it.priority != null) row.priority = Number(it.priority) || str(it.priority);
    row.done = it.checked === 1 || it.checked === true || !!it.completed_at || !!it.completed_date;
    if (Array.isArray(it.labels) && it.labels.length) row.labels = it.labels.map(str);
    return row;
  });
}

/** CSV: the `TYPE,CONTENT,DESCRIPTION,PRIORITY,…,DATE,…` layout; only `task` rows are kept. */
function fromCsv(text: string): ImportRow[] {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const idx = Object.fromEntries(head.map((h, i) => [h.trim().toUpperCase(), i]));
  const at = (r: string[], k: string) => (idx[k] != null ? r[idx[k]] ?? "" : "");
  return rows.filter((r) => (idx.TYPE == null ? true : at(r, "TYPE").toLowerCase() === "task") && at(r, "CONTENT").trim()).map((r) => {
    const row: ImportRow = { title: at(r, "CONTENT") };
    if (at(r, "ID")) row.externalId = at(r, "ID");
    if (at(r, "DESCRIPTION")) row.notes = at(r, "DESCRIPTION");
    if (at(r, "DATE")) row.due = at(r, "DATE");
    if (at(r, "PRIORITY")) row.priority = Number(at(r, "PRIORITY")) || at(r, "PRIORITY");
    return row;
  });
}

/** JSON when the file starts with `{` or `[`, else CSV. */
export function parseTodoist(text: string): ImportRow[] {
  const s = text.replace(/^﻿/, "").trimStart();
  return s.startsWith("{") || s.startsWith("[") ? fromJson(text) : fromCsv(text);
}
