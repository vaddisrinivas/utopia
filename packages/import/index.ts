// Importers (N3): pure parsers turn an exported file into normalised rows, then those rows map onto a target list's fields by name.
// The file picker and the Import screen live in shell/settings/import.tsx; nothing here touches storage.
// TODO(N1): when shared types land, map the normalised keys below (title/text/done/due/created/priority/url/labels) to the shared type for each app instead of the app's own list fields.
import type { JsonObject } from "@utopia/a2ui";
import { decimalMark } from "@utopia/util/decimal";
import { coerce, type UtopiaPackage } from "@utopia/runtime/package";
import { columns, keepRaw, keyed, unread, type Unread } from "./csvApp";
export { itemId } from "./csvApp";
import { parseCsvRows } from "@utopia/runtime/formats/csv";
import { parseNotion, parseNotionBytes } from "./notion";
import { parseYnab } from "./ynab";
import { parseTodoist } from "./todoist";
import { parseKeep } from "./keep";
import { parseAppleNotes } from "./apple";
import { FORMATS } from "@utopia/runtime/formats/formats";

/** One item from an export, keyed by a normalised field name (below). Values are strings unless a parser knows a number/bool/array. */
import type { ImportRow } from "@utopia/runtime/formats/formats";
export type { ImportRow };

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
  minutes: ["minutes", "mins", "duration"],
  question: ["question", "front"],
  answer: ["answer", "back"],
  labels: ["labels", "label", "tags", "tag"],
};

/** What an import leaves behind: the file's columns with no matching field, plus what this source's file cannot carry (`Source.lost`). */
export type Import = { mapped: string[]; unknown: string[]; lost: string[]; items: Record<string, unknown>[]; unread: Unread[] };

/** A match for a target field: its exact name (any case) first, else the first row key whose normalised group lists that field. Each row key maps to at most one field. */
export function toImport(pkg: UtopiaPackage, data: JsonObject | undefined, list: string, rows: ImportRow[], source?: Source, locale?: string): Import {
  const fields = Object.keys(columns(pkg, data, list));
  const srcKeys = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => k !== "externalId" && !k.startsWith("$"));
  const used = new Set<string>(), pick: Record<string, string> = {};
  for (const f of fields) {
    const lf = f.toLowerCase();
    let sk = srcKeys.find((k) => !used.has(k) && k.toLowerCase() === lf);
    if (!sk) sk = srcKeys.find((k) => !used.has(k) && (Object.hasOwn(ALIASES, k.toLowerCase()) ? ALIASES[k.toLowerCase()]! : [k.toLowerCase()]).includes(lf));
    if (sk) { pick[f] = sk; used.add(sk); }
  }
  const mapped = Object.keys(pick), shape = columns(pkg, data, list);
  if (!mapped.length) throw new Error(`No field matches ${list}: expected ${fields.join(", ") || "(none)"}`);
  const unknown = srcKeys.filter((k) => !used.has(k));
  const id = keyed(source?.id), marks = Object.fromEntries(mapped.map((f) => [f, decimalMark(rows.map((r) => r[pick[f]]), false)])); // one column is read one way
  const items = rows.map((r) => {
    const original: Record<string, unknown> = {}, item: Record<string, unknown> = id(r.externalId);
    for (const f of mapped) {
      let v = r[pick[f]];
      if (v === undefined || v === null || v === "") continue;
      const was = v;
      if (Array.isArray(v) && shape[f] !== "choice") v = v.join(", ");
      item[f] = (r.$unread as string[] | undefined)?.includes(pick[f]) ? v : coerce(v, shape[f], { decimal: marks[f], locale });
      if (JSON.stringify(item[f]) !== JSON.stringify(was)) original[f] = was; // what the file said, when it was turned into something else
    }
    return keepRaw(item, r, unknown, original);
  });  return { mapped, unknown, unread: unread(items, shape), lost: [...(source?.lost ?? []), ...unknown.map((k) => `column ${k} (kept with each item in $raw)`)], items };
}

/** A source of data to import: id, label, a hint, the file types its picker offers, and its pure parser (`bytes` instead of `parse` for a binary file: the picker then reads bytes, not text). */
export type Source = { id: string; label: string; hint: string; types: string[]; parse: (text: string, locale?: string) => ImportRow[]; bytes?: (data: Uint8Array) => ImportRow[]; lost: string[] };

const HINTS: Record<string, string> = {
  vcard: "Contacts exported as a .vcf file.", ical: "A calendar exported as a .ics file.", gpx: "A route or waypoints as a .gpx file.", markdown: "Notes with front matter (Obsidian, Bear).",
  fit: "A workout recorded as a .fit file (Garmin, Wahoo, Strava).",
  apkg: "A deck exported from Anki as an .apkg file, with how well you know each card.",
  enex: "Notes exported from Evernote as an .enex file.",
  tcx: "A workout exported as a .tcx file (Garmin, Strava).",
  things: "Things 3 to-dos, projects and areas as JSON.",
  ticktick: "Tasks from a TickTick backup, as CSV.",
  trello: "A board exported as JSON.", linear: "Issues exported as JSON.", anki: "A deck exported as plain text.", goodreads: "Your library exported as CSV.", letterboxd: "Your diary exported as CSV.", recipe: "A recipe as schema.org JSON-LD or a web page.",
};

export const SOURCES: Source[] = [
  { id: "notion", label: "Notion", hint: "An export zip, a database exported as CSV, or a page exported as Markdown.", types: ["application/zip", "text/csv", "text/markdown", "text/plain"], parse: parseNotion, bytes: parseNotionBytes, lost: ["page images and files", "relations and rollups", "formatting beyond plain text"] },
  { id: "todoist", label: "Todoist", hint: "A backup or template as CSV, or a Sync-API export as JSON.", types: ["text/csv", "application/json", "text/plain"], parse: parseTodoist, lost: ["projects and sections", "sub-task nesting", "recurring due rules", "comments and attachments"] },
  { id: "ynab", label: "YNAB", hint: "A register exported as CSV.", types: ["text/csv", "text/plain"], parse: parseYnab, lost: ["budget categories and targets", "split transactions", "cleared state"] },
  { id: "keep", label: "Google Keep", hint: "A note (or array of notes) from Google Takeout JSON.", types: ["application/json", "text/plain"], parse: parseKeep, lost: ["images, drawings and audio", "note colour and pinning", "reminders"] },
  { id: "apple", label: "Apple Notes", hint: "A note exported as plain text or HTML.", types: ["text/plain", "text/html"], parse: parseAppleNotes, lost: ["attachments and images", "formatting beyond plain text", "folders"] },
  ...Object.values(FORMATS).map((f): Source => ({ id: f.id, label: f.label, hint: HINTS[f.id], types: [f.mime, "text/plain"], parse: (t) => f.read(t), ...(f.binary ? { bytes: (b: Uint8Array) => f.read(b) } : {}), lost: [] })), // formats.ts: one entry per readable format
  { id: "csv", label: "Plain CSV", hint: "Any CSV whose first row is the column names.", types: ["text/csv", "text/plain"], parse: parseCsvRows, lost: [] },
];
