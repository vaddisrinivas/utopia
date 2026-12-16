// A grid of cells (ADR 0079, GridLayout): 4, 8 or 12 columns by window width; cells span whole phone-scale cells (`cols` x `rows`) and scale with the grid; a `full` cell is its own full-width row.
// The model, with no screen in it: the renderer's GridLayout packs what it is given and Home (a JSON app) stores the page.
/** Grid columns by window width (the renderer's breakpoints: 600 medium, 1024 expanded): 4, 8 or 12. `unit` is how many columns a phone cell becomes. */
export const colsFor = (width: number, medium = 600, expanded = 1024) => (width < medium ? 4 : width < expanded ? 8 : 12);
export const unitOf = (cols: number) => (cols >= 12 ? 2 : cols / 4); // a desktop keeps tiles a sensible size: 6 small ones across, not 4 huge

export type Cell = { id: string; cols?: number; rows?: number; full?: boolean };
export type Placed = { id: string; x: number; y: number; w: number; h: number };
export type Packed = { kind: "grid"; items: Placed[]; rows: number } | { kind: "full"; id: string };
/** The cells as runs: consecutive grid cells pack densely (first free place, in order, holes filled by later small ones); a full cell is a run of its own. */
export function pack(cells: Cell[], cols: number): Packed[] {
  const unit = unitOf(cols), runs: Packed[] = [];
  let grid: boolean[][] = [], items: Placed[] = [];
  const flush = () => { if (items.length) runs.push({ kind: "grid", items, rows: grid.length }); grid = []; items = []; };
  const free = (x: number, y: number, w: number, h: number) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (grid[j]?.[i]) return false; return true; };
  for (const c of cells) {
    if (c.full) { flush(); runs.push({ kind: "full", id: c.id }); continue; }
    const w = Math.min(cols, (c.cols ?? 1) * unit), h = (c.rows ?? 1) * unit;
    let y = 0, x = 0;
    search: for (y = 0; ; y++) for (x = 0; x + w <= cols; x++) if (free(x, y, w, h)) break search;
    for (let j = y; j < y + h; j++) { grid[j] ??= Array(cols).fill(false); for (let i = x; i < x + w; i++) grid[j][i] = true; }
    items.push({ id: c.id, x, y, w, h });
  }
  flush();
  return runs;
}
/** The index a drop at (x, y) lands on: before the cell whose centre is nearest after it in reading order. */
export function slotAt(centres: { x: number; y: number }[], x: number, y: number): number {
  let best = centres.length, d = Infinity;
  centres.forEach((c, i) => { const dd = (c.x - x) ** 2 + (c.y - y) ** 2; if (dd < d) { d = dd; best = c.y > y || (Math.abs(c.y - y) < 1 && c.x >= x) ? i : i + 1; } });
  return best;
}
