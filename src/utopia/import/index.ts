// Importers (N3): pure parsers turn an exported file into normalised rows, then those rows map onto a target list's fields by name.
// The file picker and the Import screen live in shell/settings/import.tsx; nothing here touches storage.
// TODO(N1): when shared types land, map the normalised keys below (title/text/done/due/created/priority/url/labels) to the shared type for each app instead of the app's own list fields.
import type { JsonObject } from "../../a2ui";
import { newId } from "../id";
import { coerce, type UtopiaPackage } from "../package";
import { columns } from "../csv";
import { parseCsvRows } from "./csv";
import { parseNotion } from "./notion";
import { parseTodoist } from "./todoist";
import { parseKeep } from "./keep";
import { parseAppleNotes } from "./apple";

/** One item from an export, keyed by a normalised field name (below). Values are strings unless a parser knows a number/bool/array. */
export type ImportRow = Record<string, unknown>;

/** The normalised keys parsers emit. Mapping below matches a target field to one of these (or its aliases). */
export const NORMALISED = ["title", "text", "notes", "done", "due", "created", "priority", "url", "labels"] as const;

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

export type Import = { mapped: string[]; unknown: string[]; items: Record<string, unknown>[] };

/** A match for a target field: its exact name (any case) first, else the first row key whose normalised group lists that field. Each row key maps to at most one field. */
export function toImport(pkg: UtopiaPackage, data: JsonObject | undefined, list: string, rows: ImportRow[]): Import {
  const fields = Object.keys(columns(pkg, data, list));
  const srcKeys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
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
  const items = rows.map((r) => ({
    id: newId(),
    ...Object.fromEntries(mapped.flatMap((f) => {
      let v = r[pick[f]];
      if (v === undefined || v === null || v === "") return [];
      if (Array.isArray(v) && shape[f] !== "choice") v = v.join(", ");
      return [[f, coerce(v, shape[f])]];
    })),
  }));
  return { mapped, unknown, items };
}

/** A source of data to import: id, label, a hint, the file types its picker offers, and its pure parser. */
export type Source = { id: string; label: string; hint: string; types: string[]; parse: (text: string) => ImportRow[] };

export const SOURCES: Source[] = [
  { id: "notion", label: "Notion", hint: "A database exported as CSV, or a single page exported as Markdown.", types: ["text/csv", "text/markdown", "text/plain"], parse: parseNotion },
  { id: "todoist", label: "Todoist", hint: "A backup or template as CSV, or a Sync-API export as JSON.", types: ["text/csv", "application/json", "text/plain"], parse: parseTodoist },
  { id: "keep", label: "Google Keep", hint: "A note (or array of notes) from Google Takeout JSON.", types: ["application/json", "text/plain"], parse: parseKeep },
  { id: "apple", label: "Apple Notes", hint: "A note exported as plain text or HTML.", types: ["text/plain", "text/html"], parse: parseAppleNotes },
  { id: "csv", label: "Plain CSV", hint: "Any CSV whose first row is the column names.", types: ["text/csv", "text/plain"], parse: parseCsvRows },
];
