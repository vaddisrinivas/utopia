// Home as a page of blocks (ADR 0060): the model, with no screen in it. Widget blocks sit on a grid (4 columns on a phone, 8 on a tablet, 12 on a desktop; sizes
// scale with it), Home's own blocks run the page's full width. Every change is a function from a page to a page, so Undo is the page before.
export type Size = "s" | "m" | "l" | "xl";
export const SIZES: Size[] = ["s", "m", "l", "xl"];
/** Cells a size spans at phone scale (columns, rows): s 1x1, m 2x1, l 2x2, xl 4x2. */
export const SPAN: Record<Size, { cols: number; rows: number }> = { s: { cols: 1, rows: 1 }, m: { cols: 2, rows: 1 }, l: { cols: 2, rows: 2 }, xl: { cols: 4, rows: 2 } };
export type Item = { id: string; text: string; done?: boolean };
export type Block =
  | { id: string; type: "widget"; app: string; widget: string; size: Size }
  | { id: string; type: "heading" | "text" | "quote"; text: string }
  | { id: string; type: "checklist"; title?: string; items: Item[] }
  | { id: string; type: "links"; items: { id: string; label: string; to: string }[] }
  | { id: string; type: "divider" }
  | { id: string; type: "columns"; columns: Block[][] }
  | { id: string; type: "list"; app: string; list: string; field: string; filter?: { field: string; equals: string | number | boolean }; max?: number };
export type Page = Block[];
export type BlockType = Block["type"];
export const OWN: BlockType[] = ["heading", "text", "checklist", "links", "quote", "divider", "columns", "list"];

/** Grid columns by window width (the renderer's breakpoints: 600 medium, 1024 expanded): 4, 8 or 12. One layout model; `unit` is how many columns a phone cell becomes. */
export const colsFor = (width: number, medium = 600, expanded = 1024) => (width < medium ? 4 : width < expanded ? 8 : 12);
export const unitOf = (cols: number) => (cols >= 12 ? 2 : cols / 4); // a desktop keeps tiles a sensible size: 6 small ones across, not 4 huge

export type Placed = { id: string; x: number; y: number; w: number; h: number };
export type Run = { kind: "grid"; items: Placed[]; rows: number } | { kind: "block"; block: Block };
/** The page as runs: consecutive widget blocks pack densely (first free place, in order, no holes a later one fits in); any other block is a full-width run. */
export function layout(page: Page, cols: number): Run[] {
  const unit = unitOf(cols), runs: Run[] = [];
  let grid: boolean[][] = [], items: Placed[] = [];
  const flush = () => { if (items.length) runs.push({ kind: "grid", items, rows: grid.length }); grid = []; items = []; };
  const free = (x: number, y: number, w: number, h: number) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (grid[j]?.[i]) return false; return true; };
  for (const b of page) {
    if (b.type !== "widget") { flush(); runs.push({ kind: "block", block: b }); continue; }
    const w = Math.min(cols, SPAN[b.size].cols * unit), h = SPAN[b.size].rows * unit;
    let y = 0, x = 0;
    search: for (y = 0; ; y++) for (x = 0; x + w <= cols; x++) if (free(x, y, w, h)) break search;
    for (let j = y; j < y + h; j++) { grid[j] ??= Array(cols).fill(false); for (let i = x; i < x + w; i++) grid[j][i] = true; }
    items.push({ id: b.id, x, y, w, h });
  }
  flush();
  return runs;
}

const at = (page: Page, id: string) => page.findIndex((b) => b.id === id);
/** A block moved to index `to` (clamped). */
export function move(page: Page, id: string, to: number): Page {
  const from = at(page, id);
  if (from < 0) return page;
  const next = page.slice(), [b] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, b);
  return next;
}
/** The index a drop at (x, y) of the page's own runs lands on: before the block whose centre is nearest after it in reading order. */
export function slotAt(centres: { x: number; y: number }[], x: number, y: number): number {
  let best = centres.length, d = Infinity;
  centres.forEach((c, i) => { const dd = (c.x - x) ** 2 + (c.y - y) ** 2; if (dd < d) { d = dd; best = c.y > y || (Math.abs(c.y - y) < 1 && c.x >= x) ? i : i + 1; } });
  return best;
}
/** A widget block set to a size, or stepped (+1, -1) among the sizes the widget offers. */
export function resize(page: Page, id: string, to: Size | 1 | -1, offered: Size[] = SIZES): Page {
  return page.map((b) => {
    if (b.id !== id || b.type !== "widget") return b;
    const ok = SIZES.filter((s) => offered.includes(s));
    const next = typeof to === "number" ? ok[Math.max(0, Math.min(ok.length - 1, ok.indexOf(b.size) + to))] ?? b.size : ok.includes(to) ? to : b.size;
    return { ...b, size: next };
  });
}
export const remove = (page: Page, id: string): Page => page.filter((b) => b.id !== id);
export const insert = (page: Page, block: Block, index = page.length): Page => (at(page, block.id) >= 0 ? page : [...page.slice(0, index), block, ...page.slice(index)]);
/** A block with changed fields (its text, its checklist). */
export const edit = (page: Page, id: string, patch: Record<string, unknown>): Page => page.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b));

/** Undo and redo for one editing session: each change keeps the page before it. */
export type Hist = { past: Page[]; future: Page[] };
export const fresh = (): Hist => ({ past: [], future: [] });
export const did = (h: Hist, before: Page): Hist => ({ past: [...h.past, before].slice(-100), future: [] });
export const undo = (h: Hist, now: Page): { page: Page; hist: Hist } | null => (h.past.length ? { page: h.past[h.past.length - 1], hist: { past: h.past.slice(0, -1), future: [now, ...h.future] } } : null);
export const redo = (h: Hist, now: Page): { page: Page; hist: Hist } | null => (h.future.length ? { page: h.future[0], hist: { past: [...h.past, now], future: h.future.slice(1) } } : null);

export type Template = { id: string; name: string; about?: string; blocks: (Omit<Block, "id"> & { id?: string })[]; fill?: number };
/**
 * A template applied. Default: the template's blocks are added after the person's own (their blocks, and every widget they placed, stay where they are; a widget already on the page is not added twice).
 * `replace`: the page becomes the template's, and the page it replaced is returned too, to keep as history. Widgets of apps that are not installed are skipped.
 */
export function apply(page: Page, t: Template, o: { replace?: boolean; installed: (app: string) => boolean; newId: () => string; fill?: { app: string; widget: string }[] }): { page: Page; replaced?: Page } {
  const have = new Set(page.filter((b) => b.type === "widget").map((b) => `${(b as { app: string }).app}/${(b as { widget: string }).widget}`));
  const made: Page = (t.blocks as Block[]).flatMap((b) => (b.type === "widget" && !o.installed(b.app) ? [] : [{ ...b, id: o.newId() } as Block]));
  for (const f of (o.fill ?? []).slice(0, t.fill ?? 0)) made.push({ id: o.newId(), type: "widget", app: f.app, widget: f.widget, size: "s" });
  if (o.replace) return { page: made, replaced: page };
  const add = made.filter((b) => b.type !== "widget" || !have.has(`${b.app}/${b.widget}`));
  return { page: [...page, ...add] };
}
/** A page read from storage or another device: only well-formed blocks, each id once. */
export function clean(x: unknown): Page {
  const seen = new Set<string>();
  return (Array.isArray(x) ? x : []).flatMap((b): Block[] => {
    if (!b || typeof b !== "object" || typeof b.id !== "string" || !b.id || seen.has(b.id) || typeof b.type !== "string") return [];
    if (b.type === "widget" ? typeof b.app !== "string" || typeof b.widget !== "string" || !SIZES.includes(b.size) : !OWN.includes(b.type)) return [];
    seen.add(b.id);
    return [b as Block];
  });
}
/**
 * Two copies of a page (this device's and another's) merged without losing a block: this one's order, then the other's blocks it lacks; a block both have keeps this one's fields.
 * Blocks removed on purpose are the caller's to subtract (a removed id list).
 */
export function merge(mine: Page, theirs: Page, removed: string[] = []): Page {
  const gone = new Set(removed), have = new Set(mine.map((b) => b.id));
  return [...mine.filter((b) => !gone.has(b.id)), ...theirs.filter((b) => !have.has(b.id) && !gone.has(b.id))];
}
