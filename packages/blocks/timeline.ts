// timeline-edit: the pure part of the bars-across-days view. Dates are whole days written YYYY-MM-DD (a time after them is ignored); a bar runs from its start day to its end day, both included.
const MS = 86_400_000;
const utc = (d: string) => { const [y, m, day] = d.slice(0, 10).split("-").map(Number); return Date.UTC(y, (m || 1) - 1, day || 1); };
const pad = (n: number) => String(n).padStart(2, "0");

/** A day written as YYYY-MM-DD, `by` days on (negative: back). No clock, so no daylight-saving drift. */
export const addDays = (d: string, by: number): string => { const t = new Date(utc(d) + by * MS); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
/** Whole days from `a` to `b` (negative when b is before a). */
export const between = (a: string, b: string): number => Math.round((utc(b) - utc(a)) / MS);
/** True for a day written as YYYY-MM-DD that exists (not 2026-02-30). */
export const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) && addDays(d, 0) === d.slice(0, 10);

/** A bar's first and last day number counted from `first` (the left edge): [3, 5] is the 4th to 6th day. An end before the start or no end is a one-day bar. */
export const span = (first: string, start: string, end?: string): [number, number] => { const s = between(first, start), e = end && isDay(end) ? between(first, end) : s; return [s, Math.max(s, e)]; };

/** Lane (row) of each bar, packed so bars that share a day sit in different lanes: the first lane with room, in start order. */
export function packLanes(spans: readonly [number, number][]): number[] {
  const ends: number[] = [], out = new Array<number>(spans.length);
  [...spans.keys()].sort((a, b) => spans[a][0] - spans[b][0] || spans[a][1] - spans[b][1]).forEach((i) => {
    let lane = ends.findIndex((e) => e < spans[i][0]);
    if (lane < 0) lane = ends.length;
    ends[lane] = spans[i][1];
    out[i] = lane;
  });
  return out;
}

/** A bar moved (`move`: both ends), or one end dragged (`start`, `end`), by `days`. A bar is never shorter than a day: dragging an end past the other stops there. */
export function drag(start: string, end: string, how: "move" | "start" | "end", days: number): { start: string; end: string } {
  if (how === "move") return { start: addDays(start, days), end: addDays(end, days) };
  const s = how === "start" ? Math.min(days, between(start, end)) : 0, e = how === "end" ? Math.max(days, -between(start, end)) : 0;
  return { start: addDays(start, s), end: addDays(end, e) };
}
