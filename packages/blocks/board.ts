// A Board's data (the Board component, renderer/board.tsx): cards are one list in the app's data, their column a field of each card
// and their order the list's order. Columns are a list too ({name, wip?, board?}); several boards share one card list by a `board`
// field. Pure, so the renderer, tests and headless runs agree. Rules are workflow rules (flows.ts) run on the moved card: rules.ts.
import { changed, setOf } from "@utopia/util/rules";

export type Card = Record<string, unknown> & { id?: unknown };
export type Column = { id?: string; name: string; wip?: number | ""; board?: string };
/** A Board rule: workflow-shaped. When `field` changed (to `is`, if given), `set` these fields ({field}, {date}, {time} filled in). */
export type BoardRule = { when?: "changed"; field?: string; is?: string; set?: Record<string, string> };
/**
 * Where the board looks: the field holding a card's column, and, with several boards, the field naming its board, the one shown and
 * `home`, the board a card naming none is on (cards from before there were boards). No board shown and no home: every card.
 */
export type Scope = { field: string; boardField?: string; board?: string; home?: string };

const str = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? "") : v === undefined || v === null ? "" : String(v));
const onBoard = (s: Scope) => (x: Record<string, unknown>) => { const b = s.board || s.home; return !b || (str(x[s.boardField ?? "board"]) || s.home) === b; };

/** Columns as given: names, or {name, wip, board} rows. */
/** A column row also reads as a picker option ({label, value}), so a card form can offer the columns as they are. */
const named = (c: Column, name: string): Column => ({ ...c, name, label: name, value: name } as Column);
export const columnsOf = (raw: unknown): Column[] =>
  (Array.isArray(raw) ? raw : []).flatMap((c): Column[] => (typeof c === "string" ? [{ name: c }] : c && typeof c === "object" && typeof (c as Column).name === "string" ? [c as Column] : []));
/** One board's columns: its own, else the shared ones (those naming no board). */
export function columnsFor(cols: Column[], board?: string): Column[] {
  const own = board ? cols.filter((c) => c.board === board) : [];
  return own.length ? own : cols.filter((c) => !c.board);
}
/** The cards on this board, in each column, in list order. A card whose column isn't there goes in the first column. */
export function lay(cards: Card[], cols: Column[], s: Scope): Map<string, Card[]> {
  const out = new Map(cols.map((c) => [c.name, [] as Card[]]));
  for (const k of cards.filter(onBoard(s))) (out.get(str(k[s.field])) ?? out.get(cols[0]?.name ?? ""))?.push(k);
  return out;
}

/**
 * The list after moving card `id` to column `to`, just before card `before` (else last in that column). The card keeps every other
 * field; `rules` then run on it (a rule that fires sets fields, e.g. "moved to Done: done = today"). Unknown id: the list as it was.
 */
export function moveCard(cards: Card[], id: unknown, to: string, s: Scope, before?: unknown, rules: BoardRule[] = [], now = Date.now()): Card[] {
  const i = cards.findIndex((k) => k.id === id);
  if (i < 0 || before === id) return cards;
  const was = cards[i], moved = applyRules(rules, was, { ...was, [s.field]: Array.isArray(was[s.field]) ? [to] : to }, now);
  const rest = cards.filter((_, j) => j !== i), on = onBoard(s);
  let at = before === undefined || before === null ? -1 : rest.findIndex((k) => k.id === before);
  if (at < 0) { // last in the column: after its last card on this board, else where it was
    const last = rest.map((k, j) => [k, j] as const).filter(([k]) => on(k) && str(k[s.field]) === to).pop();
    at = last ? last[1] + 1 : Math.min(i, rest.length);
  }
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}
/** One place up (`by` -1) or down (+1) inside its column. */
export function nudge(cards: Card[], id: unknown, by: number, cols: Column[], s: Scope): Card[] {
  const card = cards.find((k) => k.id === id);
  if (!card) return cards;
  const col = lay(cards, cols, s), name = [...col].find(([, ks]) => ks.includes(card))?.[0] ?? "", list = col.get(name) ?? [], j = list.indexOf(card);
  if (by < 0) return j > 0 ? moveCard(cards, id, name, s, list[j - 1].id) : cards;
  return j >= 0 && j < list.length - 1 ? moveCard(cards, id, name, s, list[j + 2]?.id) : cards;
}

/** The rules that fire on this change, applied in order; a rule sees what the one before it set. */
export function applyRules(rules: BoardRule[], before: Card, after: Card, now = Date.now()): Card {
  let out = after;
  for (const r of rules) if (r && (r.when ?? "changed") === "changed" && r.set && changed(r, before, out)) out = { ...out, ...setOf(r.set, out, now) };
  return out;
}

// ── Columns: add, rename, reorder, WIP limit, remove. Editing a board that uses the shared columns gives it its own copy first. ──
const mine = (cols: Column[], board?: string) => (board && !cols.some((c) => c.board === board) ? [...cols, ...cols.filter((c) => !c.board).map((c) => ({ ...c, board }))] : cols);
const isMine = (board?: string) => (c: Column) => (board ? c.board === board : !c.board);

export function addColumn(cols: Column[], name: string, board?: string): Column[] {
  const n = name.trim(), all = mine(cols, board);
  return !n || columnsFor(all, board).some((c) => c.name === n) ? cols : [...all, named(board ? { name: n, board } : { name: n }, n)];
}
/** Renames a column and moves its cards with it. */
export function renameColumn(cols: Column[], cards: Card[], from: string, to: string, s: Scope): { columns: Column[]; cards: Card[] } {
  const n = to.trim(), all = mine(cols, s.board);
  if (!n || n === from || columnsFor(all, s.board).some((c) => c.name === n)) return { columns: cols, cards };
  const on = onBoard(s);
  return {
    columns: all.map((c) => (isMine(s.board)(c) && c.name === from ? named(c, n) : c)),
    cards: cards.map((k) => (on(k) && str(k[s.field]) === from ? { ...k, [s.field]: Array.isArray(k[s.field]) ? [n] : n } : k)),
  };
}
/** Moves a column left (-1) or right (+1) among this board's columns. */
export function shiftColumn(cols: Column[], name: string, by: number, board?: string): Column[] {
  const all = mine(cols, board), idx = all.map((c, i) => [c, i] as const).filter(([c]) => isMine(board)(c)).map(([, i]) => i);
  const k = idx.findIndex((i) => all[i].name === name), j = k + by;
  if (k < 0 || j < 0 || j >= idx.length) return cols;
  const out = [...all];
  [out[idx[k]], out[idx[j]]] = [out[idx[j]], out[idx[k]]];
  return out;
}
export const setWip = (cols: Column[], name: string, wip: number | "", board?: string): Column[] =>
  mine(cols, board).map((c) => (isMine(board)(c) && c.name === name ? { ...c, wip: wip === "" || !(wip > 0) ? "" : Math.floor(wip) } : c));
/** Removes an empty column (a column with cards stays: move them first). */
export function removeColumn(cols: Column[], cards: Card[], name: string, s: Scope): Column[] {
  const shown = columnsFor(cols, s.board);
  if (shown.length <= 1 || lay(cards, shown, s).get(name)?.length) return cols;
  return mine(cols, s.board).filter((c) => !(isMine(s.board)(c) && c.name === name));
}
/** Over its work-in-progress limit. */
export const over = (c: Column, count: number) => typeof c.wip === "number" && c.wip > 0 && count > c.wip;
