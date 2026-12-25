// grid-edit: the pure part of the editable table. What a cell's text becomes in the data, a column's total, and where an arrow key goes (the WAI-ARIA grid keys).
import { parseNumber, type Mark } from "@utopia/util/decimal";
export type CellKind = "text" | "number" | "check";
export type Total = "sum" | "avg" | "count";

/** What typed text is saved as: a number column keeps a number once the text is one ("12.5", "1,250"), the text as typed while it is not ("12.", "-"), and nothing as "". `decimal` is what the person's locale writes. */
export const coerce = (kind: CellKind, text: string, decimal: Mark = "."): string | number => (kind === "number" && !/[.,]\s*$/.test(text) ? parseNumber(text, { decimal }) ?? text : text);

/** A column's total over the rows: numbers (or numeric text) only; `count` counts the filled cells. Undefined for an average of nothing. */
export function total(values: readonly unknown[], how: Total): number | undefined {
  const filled = values.filter((v) => v !== "" && v !== null && v !== undefined), nums = filled.map((v) => parseNumber(v, { decimal: "." })).filter((n) => n !== null);
  if (how === "count") return filled.length;
  const sum = nums.reduce((a, b) => a + b, 0);
  return how === "sum" ? Math.round(sum * 1e9) / 1e9 : nums.length ? Math.round((sum / nums.length) * 1e9) / 1e9 : undefined;
}

/** The cell an arrow key (or Enter, Shift+Enter) goes to from (`row`, `col`) in a grid of `rows` by `cols`, or null at an edge. Left and right inside a text cell are for the caret, which the caller checks first. */
export function neighbour(row: number, col: number, key: string, shift: boolean, rows: number, cols: number): [number, number] | null {
  const [dr, dc] = key === "ArrowDown" || (key === "Enter" && !shift) ? [1, 0] : key === "ArrowUp" || (key === "Enter" && shift) ? [-1, 0] : key === "ArrowRight" ? [0, 1] : key === "ArrowLeft" ? [0, -1] : [0, 0];
  const r = row + dr, c = col + dc;
  return (dr || dc) && r >= 0 && r < rows && c >= 0 && c < cols ? [r, c] : null;
}
