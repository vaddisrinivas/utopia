// One collection (ADR 0040): a List with `item` shows a set of things you own or act on the same way everywhere. Wide: a table (sortable meta columns,
// a checkbox column, the primary action and a "⋯" menu at the row's end, right-click for the menu). Phone: rows (tap = the primary action, long press =
// the menu, swipe left / right = the first / second action); "Select" in the menu shows checkboxes, and a bar at the bottom holds the bulk actions.
// The whole row is the tap target (a chevron says so; Android shows a ripple): no per-row "Edit" or "Open" button. The rest of the actions are the menu (swipe, long-press, right-click, the ⋯ on a pointer screen).
// Nothing scrolls sideways. Apps declare fields and actions; this decides the layout.
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { isTV } from "@utopia/util/tv";
import type { NodeApi } from "@utopia/core/Surface";
import { Btn, Icon, Menu, held, type MenuItem } from "@utopia/core/ui";
import { glyph, useLoadable } from "@utopia/core/kit";
import { Image as Picture } from "expo-image";
import { GridAdd, gridcell, GridCell, GridRemove, GridTotals, useGridKeys, type Edit } from "./gridEdit";
import { toast } from "@utopia/util/toast";
import { theme } from "@utopia/theme/theme";
import { useWindowClass } from "@utopia/core/layout"; import { Ink, useAppName } from "@utopia/core/look";
import { w } from "@utopia/core/host";
import { readCar } from "@utopia/native/car";

const { color: c, size: t, space: s, fontFamily: f, round: r } = theme;
type Act = { label?: unknown; icon?: string; danger?: boolean; action?: unknown; visible?: unknown; a11y?: unknown }; // `visible`: who sees it, read in the item's scope; `a11y`: the button's screen reader name, when the label alone isn't enough ("Edit campaign")
type Meta = string | Edit; // an `editable` column is a cell you edit in place, `total` a figure under it (gridEdit.tsx)
type Item = { edit?: boolean; title?: string; sub?: string; icon?: string; color?: string; meta?: Meta[]; view?: string; image?: string; avatar?: string }; // `view`: a component shown as the item (its own texts and controls), instead of fields
export type CollectionDef = { children?: unknown; item: Item; primary?: Act; actions?: Act[]; select?: unknown; bulk?: Act[]; sort?: string[]; tap?: boolean; grid?: { add?: { label?: unknown; action?: unknown }; remove?: { label?: unknown; action?: unknown }; list?: string } }; // grid: the editable table's add-row button and remove-row button // tap: false when the item holds its own controls

/** desktop: a table; tablet: rows with buttons at the end; phone: rows you tap, hold or swipe; tv: rows you reach with the arrows; watch: one line each, tap or hold. */
type Mode = "desktop" | "tablet" | "phone" | "tv" | "watch" | "car"; // a car reads like a watch: one glance-sized line, no sub text
function useMode(): Mode {
  const cls = useWindowClass(), width = useWindowDimensions().width;
  return readCar().car ? "car" : isTV() ? "tv" : width <= 320 ? "watch" : cls === "compact" ? "phone" : cls === "medium" ? "tablet" : "desktop";
}
const field = (m: Meta) => (typeof m === "string" ? m : m.field);
const text = (v: unknown) => (v === undefined || v === null ? "" : Array.isArray(v) ? v.join(", ") : String(v)), named = (row: Record<string, unknown>, k?: string) => text(row[k ?? "name"]) || text(Object.entries(row).find(([f, v]) => f !== "id" && typeof v === "string" && v.trim())?.[1]); // what a screen reader calls the item: its title, else its first text

/** Web: a click anywhere on a row that holds its own controls runs `go`, unless it landed on one of them. Elsewhere nothing: a native row is a Pressable, and nested ones are fine. */
const clickRow = (go?: () => void) => (go && Platform.OS === "web" ? ({ onClick: (e: { target: EventTarget | null }) => { if (!(e.target as HTMLElement).closest?.('[role="button"],[role="checkbox"],[role="radio"],[role="switch"],input,textarea,select,a')) go(); }, style: { cursor: "pointer" } } as object) : {});

type Row = Record<string, unknown>;
type By = { k: string; up: boolean } | null;
const sorts = new Map<string, By>(); // how each view of a list was last sorted, until Utopia closes: leaving its screen does not lose it
/** That order, taken up again only in an app and beside headings (`wide`): rows without them could not undo it. */
function useSort(node: NodeApi, path: string, wide: boolean) {
  const app = useAppName(), at = [app, node.surfaceId, node.componentId, path].join("/"), [by, set] = useState<By>((app && wide && sorts.get(at)) || null);
  return [by, (v: By) => (sorts.set(at, v), set(v))] as const;
}
const clipboard = () => import("@utopia/native/copyText"); // not at start: fetched as a row's menu opens, so the tap on Copy need not wait (a browser copies only right after a tap)
/** A lone action is the main one (tap on a phone, the button on a desktop); a destructive one is never the row's tap: it waits in the menu, which asks first. */
function tapFirst(given: CollectionDef): CollectionDef {
  const main = given.primary ?? (given.actions?.length === 1 ? given.actions[0] : undefined), others = (given.actions ?? []).filter((a) => a !== main);
  return { ...given, primary: main?.danger ? undefined : main, actions: main?.danger ? [main, ...others] : others };
}
const rowId = (row: Row, i: number) => String(row.id ?? i);
const rowKey = (row: Row, i: number) => String(row.occ ? row.key : rowId(row, i)); // showings of one event share its id; each has its own `key`
/** A column nobody fills isn't shown (an editable one is: you fill it). An item drawn by a view has none. */
const columnsShown = (it: Item, rows: Row[]): Meta[] => (it.view ? [] : (it.meta ?? []).filter((m) => (typeof m === "object" && !!m.editable) || rows.some((row) => text(row[field(m)]))));
const asNumber = (v: string) => (/^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(v) ? +v : NaN); // 10.25 before 10.5: values that are whole numbers compare as numbers
/** The rows as shown, each with its place in the data. */
function ordered(rows: Row[], by: By) {
  const order = rows.map((row, i) => ({ row, i }));
  if (by) order.sort((a, b) => { const x = text(a.row[by.k]), y = text(b.row[by.k]); return (asNumber(x) - asNumber(y) || x.localeCompare(y, undefined, { numeric: true })) * (by.up ? 1 : -1); });
  return order;
}
/** Where a row's cells are saved: its place in the list shown, or in the stored list that one is a view of. */
function savedAt(path: string, list: string | undefined, stored: Row[] | undefined, row: Row, i: number): string | null {
  if (!stored) return `${path}/${i}`;
  const at = stored.findIndex((x) => x.id === row.id);
  return at >= 0 && row.id !== undefined ? `${list}/${at}` : null;
}
/** The ⋯ column is as wide in every row (and under a spacer in the header), so the headings line up. */
const endWidth = (primary: boolean, menus: boolean, remove: boolean) => theme.minTarget * ((primary && menus ? 2 : primary || menus ? 1 : 0) + (remove ? 1 : 0));
/** The same button on every row says which row. */
const sayingRow = (says: string, name: string, own: boolean) => (!name || says.includes(name) ? says : own ? `${says}: ${name}` : `${says} ${name}`);
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const tickGlyph = (on: unknown) => (on ? "check-box" : "check-box-outline-blank");

/** A wide screen draws an editable list, without a view of its own, as a grid. */
const isGrid = (wide: boolean, it: CollectionDef["item"], cols: { editable?: unknown }[]) => wide && !it.view && (!!it.edit || cols.some((m) => m.editable));

/** What the list is, on this screen, right now: its rows, what each may do, and what is picked, sorted or open. */
function useCollection(given: CollectionDef, node: NodeApi) {
  const def = tapFirst(given), it = def.item, path = (def.children as { path?: string } | undefined)?.path ?? "";
  const mode = useMode(), wide = mode === "desktop", page = useContext(Ink)?.bg ?? c.bg, loads = useLoadable(); // a row's picture: on this device, or from a host the app names
  const [picking, setPicking] = useState(false), [menu, setMenu] = useState<number | null>(null), [by, setBy] = useSort(node, path, wide);
  useEffect(() => { if (menu !== null) clipboard().catch(() => undefined); }, [menu]);
  const rows = asArray(node.resolve({ "@path": path })) as Row[], picked = asArray(node.resolve(def.select)).map(String), canPick = def.select !== undefined;
  const ref = (i?: number) => (i === undefined ? undefined : { path: { "@path": path }, index: i }), label = (a?: Act, i?: number) => node.string(a?.label, ref(i)); // labels and conditions are read in the item's scope (Pin / Unpin)
  const shown = (a?: Act, i?: number): a is Act => !!a && (a.visible === undefined || node.bool(a.visible, ref(i))), prim = (i: number) => (shown(def.primary, i) ? def.primary : undefined), acts = (i: number) => (def.actions ?? []).filter((a) => shown(a, i));
  const nm = (a: Act, i: number, dflt: string) => (a.a11y === undefined ? dflt : node.string(a.a11y, ref(i)) || dflt); // the name a screen reader gets
  const meta = columnsShown(it, rows), cols = meta.map((m) => (typeof m === "string" ? { field: m } : m)), grid = isGrid(wide, it, cols), gridKeys = useGridKeys(grid, rows.length, cols.length + 1);
  const stored = def.grid?.list ? (node.resolve({ "@path": def.grid.list }) as Row[] | undefined) : undefined, views = it.view ? node.children({ componentId: it.view, path }) : [];
  const run = (a: Act | undefined, i?: number) => a?.action && node.dispatch(a.action, ref(i)), pick = (k: string) => node.write(def.select, picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
  const own = (i: number): MenuItem[] => [
    ...acts(i).map((a) => ({ label: label(a, i), a11y: nm(a, i, label(a, i)), icon: a.icon, danger: a.danger, onPress: () => run(a, i), ask: a.danger ? { title: w("{action}?", { action: label(a, i) }), yes: label(a, i) } : undefined }) as MenuItem),
    ...(canPick ? [{ label: w("Select"), icon: "checkbox-marked-outline", onPress: () => (setPicking(true), pick(rowId(rows[i], i))) }] : []),
  ];
  const words = (row: Row) => [text(row[it.title ?? "name"]), it.sub ? text(row[it.sub]) : "", metaLine(meta, row, node, it.sub)].filter(Boolean).join("\n"); // what the row shows, to paste elsewhere
  const copy = (i: number): MenuItem => ({ label: w("Copy"), icon: "content-copy", onPress: () => void clipboard().then((m) => m.copyText(words(rows[i]), w("Copied"))).catch(() => toast(w("Couldn't copy that"))) });
  const items = (i: number) => { const all = own(i); return all.length && rows[i] && !it.view && rows[i].locked !== true ? [...all, copy(i)] : all; }; // beside actions only: a list without any stays plain rows; a sync may take the row away under its open menu
  const showPick = canPick && (wide || picking || picked.length > 0), rm = grid && !!def.grid?.remove?.action;
  const end = endWidth(!!def.primary, rows.some((_, i) => items(i).length > 0), rm);
  const nmRow = (i: number, name: string) => sayingRow(nm(def.primary!, i, label(def.primary, i)), name, def.primary!.a11y !== undefined);
  return { def, it, node, path, page, mode, wide, loads, rows, picked, meta, cols, grid, gridKeys, stored, views, menu, by, setMenu, setBy, setPicking, ref, label, shown, prim, acts, nm, nmRow, run, pick, items, showPick, rm, end };
}
type CollectionState = ReturnType<typeof useCollection>;

export function Collection({ def, node }: { def: CollectionDef; node: NodeApi }) {
  const list = useCollection(def, node), { it, rows, menu, grid, picked } = list;
  return (
    <View style={[{ gap: s(2) }, node.style]} role={node.a11y["aria-label"] ? "group" : undefined} {...node.a11y}>
      {picked.length > 0 && (list.def.bulk?.length ?? 0) > 0 && <BulkBar list={list} />}
      {list.wide && (rows.length || grid) ? <Table list={list} /> : <Lines list={list} />}{/* an empty list draws no bare table head; an editable grid keeps its Add row */}
      {grid ? <GridAdd node={node} add={list.def.grid?.add} /> : null}
      <Menu open={menu !== null} onClose={() => list.setMenu(null)} title={menu === null ? undefined : text(rows[menu]?.[it.title ?? "name"])} items={menu === null ? [] : list.items(menu)} />
    </View>
  );
}

function BulkBar({ list: { def, node, picked, shown, label, run, setPicking } }: { list: CollectionState }) {
  return (
    <View role="toolbar" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: s(2), padding: s(2), borderRadius: r.md, backgroundColor: c.raised }}>
      <Text style={{ color: c.text, fontFamily: f, fontSize: t.sm, flex: 1 }}>{w("{n} picked", { n: picked.length })}</Text>
      {def.bulk!.filter((a) => shown(a)).map((a, k) => <Btn key={k} small label={label(a)} kind={a.danger ? "danger" : "default"} onPress={() => run(a)} />)}
      <Btn small kind="ghost" label={w("Cancel")} onPress={() => (node.write(def.select, []), setPicking(false))} />
    </View>
  );
}

const Round = ({ label, onPress, icon, size }: { label: string; onPress: () => void; icon: string; size: number }) => <Pressable role="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={{ minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center" }}>{glyph(icon, size, c.muted)}</Pressable>;
/** The row's ⋯ button, when it has a menu. */
const More = ({ list, i, name }: { list: CollectionState; i: number; name: string }) => (list.items(i).length ? <Round label={w("More for {name}", { name })} onPress={() => list.setMenu(i)} icon="dots-horizontal" size={22} /> : null);
const Tick = ({ list: { picked, pick }, k, name }: { list: CollectionState; k: string; name: string }) => (
  <Pressable role="checkbox" aria-checked={picked.includes(k)} accessibilityLabel={w("Select {name}", { name })} onPress={() => pick(k)} hitSlop={8} style={{ padding: s(1) }}>
    {glyph(tickGlyph(picked.includes(k)), 22, picked.includes(k) ? c.accent : c.muted)}
  </Pressable>
);

/** An item's picture, initial and icon, whichever its fields give. */
function Pictures({ list: { it, loads }, row }: { list: CollectionState; row: Row }) {
  return (
    <>
      {it.image && text(row[it.image]) && loads(text(row[it.image])) ? <Picture source={{ uri: text(row[it.image]) }} contentFit="cover" accessibilityLabel={text(row[it.title ?? "name"])} style={{ width: 40, height: 40, borderRadius: r.sm }} /> : null}
      {it.avatar && text(row[it.avatar]) ? <Icon icon={Array.from(text(row[it.avatar]).trim())[0]?.toUpperCase()} size={36} /> : null}
      {it.icon ? <Icon icon={text(row[it.icon])} color={it.color ? text(row[it.color]) : undefined} size={40} /> : null}
    </>
  );
}
/** The other fields on one line under the title; a checkbox column says its label when ticked. */
const metaLine = (meta: Meta[], row: Row, node: NodeApi, sub?: string) => meta.filter((m) => field(m) !== sub).map((m) => (typeof m === "object" && m.editable === "check" ? (row[m.field] === true ? node.string(m.label ?? m.field) : "") : text(row[field(m)]))).filter(Boolean).join(" · ");
/** An item: its own view, else pictures, title, sub line and (narrow) the other fields. A watch and a car have room for the title only. */
function Face({ list, row, i }: { list: CollectionState; row: Row; i: number }) {
  const { it, views, mode, wide, meta, node } = list;
  if (it.view) return <View style={{ flex: 1, minWidth: 0 }}>{views[i]}</View>;
  const glance = mode === "watch" || mode === "car";
  return (
    <>
      <Pictures list={list} row={row} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: c.text, fontFamily: f, fontSize: t.md, fontWeight: "600" }}>{text(row[it.title ?? "name"])}</Text>
        {!glance && it.sub && text(row[it.sub]) ? <Text numberOfLines={wide ? 1 : 2} style={{ color: c.muted, fontFamily: f, fontSize: t.sm }}>{text(row[it.sub])}</Text> : null}
        {!wide && !glance && meta.length ? <Text numberOfLines={1} style={{ color: c.muted, fontFamily: f, fontSize: t.xs }}>{metaLine(meta, row, node, it.sub)}</Text> : null}
      </View>
    </>
  );
}

/** A heading you press to sort by its field: up, down, then the list's own order again; a field's own name is no heading, so an unlabelled column has none. */
function Heading({ list: { node, by, setBy }, k, m, first }: { list: CollectionState; k: string; m?: Meta; first: boolean }) {
  const name = first ? w("Name") : typeof m === "object" && m.label !== undefined ? node.string(m.label) : "";
  if (!name) return <View aria-hidden style={{ flex: 1, minWidth: 80 }} />;
  return (
    <Pressable role="columnheader" aria-sort={by?.k === k ? (by.up ? "ascending" : "descending") : "none"} onPress={() => setBy(by?.k !== k ? { k, up: true } : by.up ? { k, up: false } : null)} style={first ? { flex: 2, minWidth: 0 } : { flex: 1, minWidth: 80 }}>
      <Text style={{ color: c.muted, fontFamily: f, fontSize: t.xs, fontWeight: "600" }}>{name}{by?.k === k ? (by.up ? " ↑" : " ↓") : ""}</Text>
    </Pressable>
  );
}
function Head({ list }: { list: CollectionState }) {
  const { def, it, node, rows, picked, meta, showPick, end } = list, all = picked.length === rows.length;
  return (
    <View role="row" style={{ flexDirection: "row", alignItems: "center", gap: s(3), paddingHorizontal: s(3), paddingVertical: s(2), backgroundColor: c.surface }}>
      {showPick ? <View role="columnheader"><Pressable role="checkbox" aria-checked={picked.length > 0 && all} accessibilityLabel={w("Select all")} onPress={() => node.write(def.select, all ? [] : rows.map(rowId))} style={{ padding: s(1) }}>{glyph(tickGlyph(picked.length && all), 22, c.muted)}</Pressable></View> : null}
      {[it.title ?? "name", ...meta.map(field)].map((k, n) => <Heading key={k} list={list} k={k} m={n ? meta[n - 1] : undefined} first={n === 0} />)}
      {end ? <View aria-hidden style={{ width: end }} /> : null}
    </View>
  );
}
/** A table row's look: a card of its own for an item view, else a line under the one above. */
const rowLook = (cards: boolean, full: boolean) => (cards ? { flexBasis: full ? "100%" : "30%", flexGrow: 1, minWidth: 260, borderWidth: 1, borderColor: c.border, borderRadius: r.md } : { borderTopWidth: 1, borderTopColor: c.border });
/** The fields of a table row: cells you edit in a grid, else words. */
function Cells({ list: { it, node, path, def, stored, meta, cols, grid }, list, row, i, at, name }: { list: CollectionState; row: Row; i: number; at: number; name: string }) {
  const base = () => savedAt(path, def.grid?.list, stored, row, i);
  return (
    <>
      {grid && it.edit ? <GridCell m={{ field: it.title ?? "name", editable: true, label: w("Name") }} row={row} base={base()} node={node} name={name} at={[at, 0]} grow={{ flex: 2, minWidth: 0 }} />
        : <View {...(grid ? gridcell : { role: "cell" })} style={{ flex: 2, flexDirection: "row", alignItems: "center", gap: s(3), minWidth: 0 }}><Face list={list} row={row} i={i} /></View>}
      {grid ? cols.map((m, n) => <GridCell key={m.field} m={m} row={row} base={base()} node={node} name={name} at={[at, n + 1]} grow={{ flex: 1, minWidth: 80 }} />)
        : meta.map((m) => <Text key={field(m)} role="cell" numberOfLines={2} style={{ flex: 1, minWidth: 80, color: c.muted, fontFamily: f, fontSize: t.sm }}>{text(row[field(m)])}</Text>)}
    </>
  );
}
function TableRow({ list, row, i, at }: { list: CollectionState; row: Row; i: number; at: number }) {
  const { def, it, node, picked, grid, showPick, rm, end, prim, items, nmRow, run, setMenu, ref } = list, k = rowId(row, i), name = named(row, it.title);
  return (
    <View role="row" {...held(items(i).length ? () => setMenu(i) : undefined)} {...clickRow(prim(i) ? () => run(def.primary, i) : undefined)} style={{ flexDirection: "row", alignItems: "center", gap: s(3), paddingHorizontal: s(3), paddingVertical: s(2), ...rowLook(!!it.view, (def as { cards?: boolean }).cards === false), backgroundColor: picked.includes(k) ? c.raised : "transparent" }}>
      {showPick ? <View role="cell"><Tick list={list} k={k} name={name} /></View> : null}
      <Cells list={list} row={row} i={i} at={at} name={name} />
      {end ? <View {...(grid ? gridcell : { role: "cell" })} style={{ width: end, flexDirection: "row", justifyContent: "flex-end", alignItems: "center" }}>{prim(i) ? <Round label={nmRow(i, name)} onPress={() => run(def.primary, i)} icon="chevron-right" size={22} /> : null}<More list={list} i={i} name={name} />{rm ? <GridRemove node={node} remove={def.grid?.remove} row={ref(i)!} name={name} /> : null}</View> : null}
    </View>
  ); // the chevron is the row's main action for a keyboard or screen reader; a pointer clicks the row itself
}
/** Wide: a table, or cards for an item view. */
function Table({ list }: { list: CollectionState }) {
  const { it, rows, cols, grid, gridKeys, by, showPick, end } = list, cards = !!it.view;
  return (
    <View ref={gridKeys} role={grid ? "grid" : "table"} style={cards ? { flexDirection: "row", flexWrap: "wrap", gap: s(3) } : { borderWidth: 1, borderColor: c.border, borderRadius: r.md, overflow: "hidden" }}>
      {cards ? null : <Head list={list} />}
      {ordered(rows, by).map(({ row, i }, at) => <TableRow key={rowKey(row, i)} list={list} row={row} i={i} at={at} />)}
      {grid ? <GridTotals meta={cols} rows={rows} lead={showPick ? 22 + s(2) : 0} tail={end} /> : null}
    </View>
  );
}

const lineStyle = (page: string, picked: boolean) => ({ flexDirection: "row" as const, alignItems: "center" as const, gap: s(3), minHeight: theme.minTarget, paddingVertical: s(2), borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: picked ? c.raised : page });
/** A row that is the main action; its other actions are the menu (long press, right-click, swipe), and a screen reader lists them as the row's own actions. */
function TapLine({ list, row, i }: { list: CollectionState; row: Row; i: number }) {
  const { def, it, mode, picked, showPick, prim, acts, items, label, nm, run, pick, setMenu } = list, on = picked.includes(rowId(row, i));
  const android = Platform.OS === "android", open = items(i).length ? () => setMenu(i) : undefined;
  return (
    <View style={[lineStyle(list.page, on), { paddingVertical: 0 }]}><Pressable
      role="button"
      accessibilityLabel={it.view ? undefined : text(row[it.title ?? "name"])}
      accessibilityActions={acts(i).map((a) => ({ name: label(a, i), label: nm(a, i, label(a, i)) }))}
      onAccessibilityAction={(e: { nativeEvent: { actionName: string } }) => run(acts(i).find((a) => label(a, i) === e.nativeEvent.actionName), i)}
      onPress={() => (showPick ? pick(rowId(row, i)) : prim(i) ? run(def.primary, i) : open?.())}
      {...held(open)}
      {...(android ? { android_ripple: { color: c.border } } : {})}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [lineStyle(list.page, on), { flex: 1, borderBottomWidth: 0, backgroundColor: pressed || hovered ? c.surface : "transparent" }]}
    >
      {showPick ? glyph(tickGlyph(on), 22, on ? c.accent : c.muted) : null}
      <Face list={list} row={row} i={i} />
      {!showPick && !android && (prim(i) || open) ? glyph("chevron-right", 20, c.muted) : null}
    </Pressable>{showPick || mode !== "tablet" ? null : <More list={list} i={i} name={named(row, it.title)} />}</View>
  ); // "⋯" shows only where a pointer is (tablet, desktop): phones and TVs open the menu by long-press and the Menu key
}
/** A row whose item holds its own controls (a check, a field): not a button, but a tap anywhere else on it (web) or its chevron runs the main action. */
function ControlsLine({ list, row, i }: { list: CollectionState; row: Row; i: number }) {
  const { def, it, mode, picked, showPick, prim, items, nmRow, run, setMenu } = list, k = rowId(row, i), name = named(row, it.title), main = !showPick && prim(i) ? () => run(def.primary, i) : undefined;
  return (
    <View {...held(items(i).length ? () => setMenu(i) : undefined)} {...clickRow(main)} style={lineStyle(list.page, picked.includes(k))}>
      {showPick ? <Tick list={list} k={k} name={name} /> : null}
      <Face list={list} row={row} i={i} />
      {main ? <Round label={nmRow(i, name)} onPress={main} icon="chevron-right" size={20} /> : null}
      {mode === "tablet" ? <More list={list} i={i} name={name} /> : null}
    </View>
  );
}
/** Narrower than a desktop: rows. Phone and tablet swipe; a watch's swipe is "back" and a TV has none. */
function Lines({ list }: { list: CollectionState }) {
  const { def, mode, rows, by, acts, label, run, setMenu } = list, swipes = mode === "phone" || mode === "tablet", Line = def.tap !== false ? TapLine : ControlsLine;
  return (
    <View style={{ gap: 0 }}>
      {ordered(rows, by).map(({ row, i }) => <Swipe key={rowKey(row, i)} left={swipes ? acts(i)[0] : undefined} right={swipes ? acts(i)[1] : undefined} label={(a) => label(a, i)} onSwipe={(a) => (a.danger ? setMenu(i) : run(a, i))}>
        <Line list={list} row={row} i={i} />
      </Swipe>)}
    </View>
  );
}

/** Swipe a row left for its first action, right for its second (a destructive one opens the menu to confirm). Past 80 points it acts; short of it, springs back. */
function Swipe({ left, right, label, onSwipe, children }: { left?: Act; right?: Act; label: (a?: Act) => string; onSwipe: (a: Act) => void; children: ReactNode }) {
  const [dx, setDx] = useState(0), start = useRef({ x: 0, y: 0 }), last = useRef(0);
  type E = { nativeEvent: { pageX: number; pageY: number } };
  const move = (e: E) => ({ x: e.nativeEvent.pageX - start.current.x, y: e.nativeEvent.pageY - start.current.y });
  const end = () => { const d = last.current; last.current = 0; setDx(0); if (d < -80 && left) onSwipe(left); else if (d > 80 && right) onSwipe(right); };
  const pan = {
    onTouchStart: (e: E) => void (start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }),
    onMoveShouldSetResponder: (e: E) => { const m = move(e); return Math.abs(m.x) > 12 && Math.abs(m.x) > Math.abs(m.y) * 2; },
    onResponderMove: (e: E) => setDx((last.current = move(e).x)),
    onResponderRelease: end,
    onResponderTerminate: () => ((last.current = 0), setDx(0)),
  };
  if (!left && !right) return <>{children}</>;
  const shown = dx < 0 ? left : dx > 0 ? right : undefined;
  return (
    <View style={{ overflow: "hidden" }}>
      {shown ? <View style={{ position: "absolute", inset: 0, flexDirection: "row", alignItems: "center", justifyContent: dx < 0 ? "flex-end" : "flex-start", paddingHorizontal: s(4), backgroundColor: shown.danger ? c.danger : c.accent }}><Text style={{ color: c.accentText, fontFamily: f, fontWeight: "700" }}>{label(shown)}</Text></View> : null}
      <View {...pan} style={{ transform: [{ translateX: dx }] }}>{children}</View>
    </View>
  );
}
