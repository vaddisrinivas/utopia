// grid-edit: the editable table (ADR 0040's wide layout drawn as the WAI-ARIA grid). A column named in `item.meta` as {field, editable: true | "number" | "check", total?: "sum" | "avg" | "count"} is edited
// in place: each cell is a field that writes /<list>/<row>/<field>. Arrow keys, Enter and Shift+Enter move between cells (Left and Right at the edge of the text, as in a spreadsheet), the first
// column is editable with `item.edit: true`, and `grid: {add, remove, list}` (labelled actions run in the row's scope; `list` is the stored list when the rows shown are a filtered or sorted view of it: a cell writes there, found by `id`) add a row under the table and remove one with a button at its end.
// Collection.tsx draws the rows; this file draws a cell, the totals row, the add button and the keys.
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import { coerce, neighbour, total, type CellKind, type Total } from "@utopia/blocks/grid";
import { localeMark } from "@utopia/util/decimal";
import type { NodeApi } from "@utopia/core/Surface";
import { glyph } from "@utopia/ui/glyph";
import { theme } from "@utopia/theme/theme";
import { locale, w } from "@utopia/core/host";

const { color: c, size: t, space: s, fontFamily: f, round: r } = theme;
export type Edit = { field: string; label?: unknown; editable?: boolean | "text" | "number" | "check"; total?: Total };
const kindOf = (m: Edit): CellKind | null => (m.editable === "number" ? "number" : m.editable === "check" ? "check" : m.editable ? "text" : null);
/** Props for a cell of the grid (RN's role list has no gridcell; the web takes it). */
export const gridcell = { role: "gridcell" } as object;
const shown = (v: unknown) => (v === undefined || v === null ? "" : Array.isArray(v) ? v.join(", ") : String(v));

/** One cell of a body row: the field's text, or (an `editable` column) the field itself. `at` is [row, column] in the grid, for the arrow keys. */
export function GridCell({ m, row, base, node, name, at, grow }: { m: Edit; row: Record<string, unknown>; base: string | null; node: NodeApi; name: string; at: [number, number]; grow: object }) {
  const kind = kindOf(m), label = `${m.label !== undefined ? node.string(m.label) : m.field}, ${name}`, bind = { "@path": `${base}/${m.field}` }, value = row[m.field];
  const tag = { dataSet: { gcell: `${at[0]},${at[1]}` } } as object;
  const [draft, setDraft] = useState<string>(); // what is being typed, shown while it still says what is stored ("12.0" stores 12)
  const mark = localeMark(locale()) ?? ".";
  if (!kind || base === null) return <Text {...gridcell} numberOfLines={2} style={[{ color: c.muted, fontFamily: f, fontSize: t.sm }, grow]} {...tag}>{shown(value)}</Text>;
  if (kind === "check") {
    const on = value === true;
    return <View {...gridcell} style={grow} {...tag}><Pressable role="checkbox" aria-checked={on} aria-label={label} onPress={() => node.write(bind, !on)} hitSlop={8} style={{ padding: s(1), alignSelf: "flex-start" }}>{glyph(on ? "check-box" : "check-box-outline-blank", 22, on ? c.accent : c.muted)}</Pressable></View>;
  }
  return (
    <View {...gridcell} style={grow} {...tag}>
      <TextInput value={draft !== undefined && coerce(kind, draft, mark) === value ? draft : typeof value === "number" && mark === "," ? String(value).replace(".", ",") : shown(value)} onChangeText={(v) => { setDraft(v); node.write(bind, coerce(kind, v, mark)); }} onBlur={() => setDraft(undefined)} aria-label={label} selectTextOnFocus inputMode={kind === "number" ? "decimal" : "text"}
        style={{ color: c.text, fontFamily: f, fontSize: t.sm, backgroundColor: c.bg, borderWidth: 1, borderColor: c.border, borderRadius: r.sm, paddingHorizontal: s(2), paddingVertical: s(1.5), minHeight: theme.minTarget - 8, textAlign: kind === "number" ? "right" : "left", fontVariant: kind === "number" ? ["tabular-nums"] : undefined }} />
    </View>
  );
}

/** The totals row (columns with `total`), under the body; `lead` and `tail` are the widths of the select and action columns, so the figures sit under their columns. */
export function GridTotals({ meta, rows, lead, tail }: { meta: Edit[]; rows: Record<string, unknown>[]; lead: number; tail: number }) {
  if (!meta.some((m) => m.total)) return null;
  return (
    <View role="row" style={{ flexDirection: "row", alignItems: "center", gap: s(3), paddingHorizontal: s(3), paddingVertical: s(2), borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface }}>
      {lead ? <View aria-hidden style={{ width: lead }} /> : null}
      <Text role="rowheader" style={{ flex: 2, minWidth: 0, color: c.text, fontFamily: f, fontSize: t.sm, fontWeight: "700" }}>{w("Total")}</Text>
      {meta.map((m) => {
        const v = m.total ? total(rows.map((x) => x[m.field]), m.total) : undefined, text = v === undefined ? "" : v.toLocaleString(locale(), { maximumFractionDigits: 2 });
        return <Text key={m.field} {...gridcell} style={{ flex: 1, minWidth: 80, color: c.text, fontFamily: f, fontSize: t.sm, fontWeight: "700", textAlign: kindOf(m) === "number" || m.total ? "right" : "left", fontVariant: ["tabular-nums"] }}>{m.total && m.total !== "sum" && text ? `${w(m.total === "avg" ? "Average" : "Count")} ${text}` : text}</Text>;
      })}
      {tail ? <View aria-hidden style={{ width: tail }} /> : null}
    </View>
  );
}

/** "Add row" under the grid: the labelled action of `grid.add`. */
export function GridAdd({ node, add }: { node: NodeApi; add?: { label?: unknown; action?: unknown } }) {
  if (!add?.action) return null;
  return <Pressable role="button" onPress={() => node.dispatch(add.action)} style={{ flexDirection: "row", alignItems: "center", gap: s(2), minHeight: theme.minTarget, paddingHorizontal: s(3) }}>{glyph("plus", 20, c.accent)}<Text style={{ color: c.accent, fontFamily: f, fontSize: t.md, fontWeight: "700" }}>{add.label !== undefined ? node.string(add.label) : w("Add row")}</Text></Pressable>;
}

/** The end-of-row button of `grid.remove`. */
export function GridRemove({ node, remove, row, name }: { node: NodeApi; remove?: { label?: unknown; action?: unknown }; row: { path: unknown; index: number }; name: string }) {
  if (!remove?.action) return null;
  return <Pressable role="button" aria-label={`${remove.label !== undefined ? node.string(remove.label, row) : w("Remove")} ${name}`} onPress={() => node.dispatch(remove.action, row)} hitSlop={8} style={{ padding: s(1) }}>{glyph("delete-outline", 22, c.muted)}</Pressable>;
}

/** Web: the grid's arrow keys. A ref to the grid's view; the cells carry `data-gcell="row,column"`. */
export function useGridKeys(on: boolean, rows: number, cols: number): (v: unknown) => void {
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = box.current;
    if (Platform.OS !== "web" || !on || !el) return;
    const key = (e: KeyboardEvent) => {
      const here = (e.target as HTMLElement).closest?.("[data-gcell]");
      if (!here || e.altKey || e.ctrlKey || e.metaKey) return;
      const [r, col] = here.getAttribute("data-gcell")!.split(",").map(Number), input = e.target as HTMLInputElement;
      if (/^Arrow(Left|Right)$/.test(e.key) && input.selectionStart !== undefined && input.selectionStart !== null) { // the caret first: Left at the start and Right at the end leave the cell
        const edge = e.key === "ArrowLeft" ? input.selectionStart === 0 && input.selectionEnd === 0 : input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
        if (!edge) return;
      }
      let at: [number, number] | null = [r, col], next: HTMLElement | null = null;
      while (!next && (at = neighbour(at[0], at[1], e.key, e.shiftKey, rows, cols))) next = el.querySelector<HTMLElement>(`[data-gcell="${at[0]},${at[1]}"] input, [data-gcell="${at[0]},${at[1]}"] [role=checkbox]`); // past a cell with nothing to edit
      if (next) { e.preventDefault(); next.focus(); }
    };
    el.addEventListener("keydown", key);
    return () => el.removeEventListener("keydown", key);
  }, [on, rows, cols]);
  return (v) => void (box.current = v as HTMLElement | null);
}

