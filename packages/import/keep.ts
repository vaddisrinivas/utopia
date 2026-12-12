// Google Keep (Takeout) → note rows. One JSON note object, or an array of them. Pure.
import type { ImportRow } from ".";

const str = (v: unknown) => (v == null ? "" : String(v));
/** Takeout stores edit/create times as microseconds since the epoch. */
const isoFromUsec = (v: unknown) => (typeof v === "number" && v > 0 ? new Date(v / 1000).toISOString() : "");

function fromNote(n: Record<string, unknown>): ImportRow {
  const row: ImportRow = { title: str(n.title), $raw: n };
  if (n.createdTimestampUsec) row.externalId = str(n.createdTimestampUsec); // Takeout has no id; the creation time is unique per note
  const list = Array.isArray(n.listContent) ? n.listContent : [];
  const text = str(n.textContent) || list.map((it) => `${(it as { isChecked?: boolean })?.isChecked ? "[x]" : "[ ]"} ${str((it as { text?: unknown })?.text)}`).join("\n");
  if (text) row.text = text;
  const created = isoFromUsec(n.createdTimestampUsec) || isoFromUsec(n.userEditedTimestampUsec);
  if (created) row.created = created;
  const labels = Array.isArray(n.labels) ? n.labels.map((l) => str((l as { name?: unknown })?.name)).filter(Boolean) : [];
  if (labels.length) row.labels = labels;
  // A checklist with items is "done" only when every item is checked.
  if (list.length) row.done = list.every((it) => (it as { isChecked?: boolean })?.isChecked === true);
  return row;
}

/** A single note object or an array; trashed notes are skipped. */
export function parseKeep(text: string): ImportRow[] {
  const root: unknown = JSON.parse(text);
  const notes = Array.isArray(root) ? root : [root];
  return notes.filter((n): n is Record<string, unknown> => !!n && typeof n === "object" && !n.isTrashed).map(fromNote);
}
