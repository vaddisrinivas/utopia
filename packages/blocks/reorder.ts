// drag-reorder: the pure part. A row goes to a new slot of its list, and, in a grouped list, takes the group of the row it lands among. The list is returned whole (the caller writes it
// back to the data, so it syncs and is undone by writing the old list), or null when nothing would change.
type Row = unknown;

/** Where a row dropped at height `y` goes: the slot before the first row whose middle is below `y` (0 to length; length is the end). `mids` are the rows' middles, top to bottom. */
export const slotAt = (mids: number[], y: number): number => { const i = mids.findIndex((m) => y < m); return i < 0 ? mids.length : i; };

/** Row `from` moved to sit in `slot` (a place between rows, counted before it is lifted out). With `group` (a field name), it takes that field's value from row `like` (the one under the pointer; by default the one after it, or before it at the end). */
export function moveRow(list: readonly Row[], from: number, slot: number, group?: string, like?: number): Row[] | null {
  if (!Number.isInteger(from) || from < 0 || from >= list.length) return null;
  const to = Math.max(0, Math.min(list.length, slot)), at = to > from ? to - 1 : to, rest = list.filter((_, i) => i !== from);
  const near = list[like ?? (to < list.length && to !== from ? to : to - 1)], row = list[from] as Record<string, unknown>;
  const adopt = !!group && !!near && typeof near === "object" && !!row && typeof row === "object" && (near as Record<string, unknown>)[group] !== row[group];
  if (at === from && !adopt) return null;
  rest.splice(at, 0, adopt ? { ...row, [group!]: (near as Record<string, unknown>)[group!] } : row);
  return rest;
}
