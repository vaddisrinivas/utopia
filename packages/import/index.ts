// Importers (N3): pure parsers turn an exported file into normalised rows, then those rows map onto a target list's fields by name.
// The file picker and the Import screen live in shell/settings/import.tsx; nothing here touches storage.
// TODO(N1): when shared types land, map the normalised keys below (title/text/done/due/created/priority/url/labels) to the shared type for each app instead of the app's own list fields.
import type { JsonObject } from "../../src/a2ui";
import { newId } from "../../src/utopia/id";
import { coerce, type UtopiaPackage } from "../../src/utopia/package";
import { columns, keepRaw } from "../../src/utopia/csv";
import { parseCsvRows } from "./csv";
import { parseNotion } from "./notion";
import { parseTodoist } from "./todoist";
import { parseKeep } from "./keep";
import { parseAppleNotes } from "./apple";

/** One item from an export, keyed by a normalised field name (below). Values are strings unless a parser knows a number/bool/array. */
export type ImportRow = Record<string, unknown>;

/** A target field name (lower-cased) accepts a row key when it is that key or one of its aliases. */
const ALIASES: Record<string, string[]> = {
  title: ["title", "name", "task", "action", "activity", "item", "subject", "headline", "todo", "content", "text", "label", "gift", "book"],
  text: ["text", "body", "story", "detail", "details", "content", "description", "desc", "note", "notes", "comment"],
  notes: ["notes", "note", "description", "desc", "detail", "details", "comment", "body"],
  done: ["done", "complete", "completed", "checked", "finished", "closed"],
  due: ["due", "duedate", "deadline", "date", "when", "day"],
  created: ["created", "createdat", "added", "date", "at"],
  priority: ["priority", "pri", "importance", "level"],
  url: ["url", "link", "href", "source"],
  labels: ["labels", "label", "tags", "tag"],
};

/** What an import leaves behind: the file's columns with no matching field, plus what this source's file cannot carry (`Source.lost`). */
export type Import = { mapped: string[]; unknown: string[]; lost: string[]; items: Record<string, unknown>[] };

/** The stable key a source gives a row (`ImportRow.externalId`) becomes the item's id, so importing the same file again updates items in place. */
export const itemId = (source: string | undefined, ext: unknown) => (source && ext != null && ext !== "" ? `${source}-${String(ext).replace(/[^\w.-]+/g, "_")}` : newId());

/** A match for a target field: its exact name (any case) first, else the first row key whose normalised group lists that field. Each row key maps to at most one field. */
export function toImport(pkg: UtopiaPackage, data: JsonObject | undefined, list: string, rows: ImportRow[], source?: Source): Import {
  const fields = Object.keys(columns(pkg, data, list));
  const srcKeys = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => k !== "externalId" && k !== "$raw");
  const used = new Set<string>(), pick: Record<string, string> = {};
  for (const f of fields) {
    const lf = f.toLowerCase();
    let sk = srcKeys.find((k) => !used.has(k) && k.toLowerCase() === lf);
    if (!sk) sk = srcKeys.find((k) => !used.has(k) && (ALIASES[k.toLowerCase()] ?? [k.toLowerCase()]).includes(lf));
    if (sk) { pick[f] = sk; used.add(sk); }
  }
  const mapped = Object.keys(pick), shape = columns(pkg, data, list);
  if (!mapped.length) throw new Error(`No field matches ${list}: expected ${fields.join(", ") || "(none)"}`);
  const unknown = srcKeys.filter((k) => !used.has(k));
  const items = rows.map((r) => {
    const original: Record<string, unknown> = {}, item: Record<string, unknown> = { id: itemId(source?.id, r.externalId) };
    for (const f of mapped) {
      let v = r[pick[f]];
      if (v === undefined || v === null || v === "") continue;
      const was = v;
      if (Array.isArray(v) && shape[f] !== "choice") v = v.join(", ");
      item[f] = coerce(v, shape[f]);
      if (JSON.stringify(item[f]) !== JSON.stringify(was)) original[f] = was; // what the file said, when it was turned into something else
    }
    return keepRaw(item, r, unknown, original);
  });  return { mapped, unknown, lost: [...(source?.lost ?? []), ...unknown.map((k) => `column ${k} (kept with each item in $raw)`)], items };
}

/** A source of data to import: id, label, a hint, the file types its picker offers, and its pure parser. */
export type Source = { id: string; label: string; hint: string; types: string[]; parse: (text: string) => ImportRow[]; lost: string[] };

export const SOURCES: Source[] = [
  { id: "notion", label: "Notion", hint: "A database exported as CSV, or a single page exported as Markdown.", types: ["text/csv", "text/markdown", "text/plain"], parse: parseNotion, lost: ["page images and files", "relations and rollups", "formatting beyond plain text"] },
  { id: "todoist", label: "Todoist", hint: "A backup or template as CSV, or a Sync-API export as JSON.", types: ["text/csv", "application/json", "text/plain"], parse: parseTodoist, lost: ["projects and sections", "sub-task nesting", "recurring due rules", "comments and attachments"] },
  { id: "keep", label: "Google Keep", hint: "A note (or array of notes) from Google Takeout JSON.", types: ["application/json", "text/plain"], parse: parseKeep, lost: ["images, drawings and audio", "note colour and pinning", "reminders"] },
  { id: "apple", label: "Apple Notes", hint: "A note exported as plain text or HTML.", types: ["text/plain", "text/html"], parse: parseAppleNotes, lost: ["attachments and images", "formatting beyond plain text", "folders"] },
  { id: "csv", label: "Plain CSV", hint: "Any CSV whose first row is the column names.", types: ["text/csv", "text/plain"], parse: parseCsvRows, lost: [] },
];
