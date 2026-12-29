// The Notion catalog's components (ADR 0073, ADR 0070 R3): Notion blocks (RichText, Toggle, Callout, Quote, Code, Equation, NotionBlock) and the seven database views.
// The data model holds Notion objects verbatim; a view binds to `database.path` ({schema, rows}) and reuses the renderer's own Board, Calendar, TimeGrid, Plot and
// BigList, fed flat rows through a node whose reads of one private path return them. Writes (a card dragged to another column) go back into the Notion page.
import { FlashList } from "@shopify/flash-list";
import { useMemo, useState, type ReactNode } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { aggregate, optionsOf, plain, propText, rowsOf, type Db, type Flat } from "@utopia/blocks/notionView";
import * as D from "@utopia/blocks/notionEdit";
import type { PropertySchema, RichText as Rt } from "@utopia/blocks/notion";
import { addDays } from "@utopia/blocks/timeline";
import { localDay } from "@utopia/util/date";
import { arraySource } from "@utopia/capabilities/compute/rows";
import { mark } from "@utopia/blocks/editor";
import { Board } from "../board";
import { Tex } from "./math";
import { Cell, Display, pageTitles } from "./cells";
import { hue, mono, Runs } from "./runs";
import { DatabasePage } from "./frame";
import { DocPage } from "./docPage";
import { BlockEditor, RichEditor } from "./lazyEditor";
import { Tree } from "./tree";
import { BigList } from "@utopia/core/bigList";
import { useLoadable } from "@utopia/core/kit";
import { KIT } from "../standard";
import { RichText as Editor } from "../richtext";
import type { ComponentRenderer, NodeApi } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { w as tw } from "@utopia/core/host";

const c = theme.paper;

const kids = (node: NodeApi, def: Record<string, unknown>): ReactNode => (def.children ? <View style={{ paddingLeft: theme.space(4), gap: theme.space(1) }}>{node.children(def.children)}</View> : null);
const rt = (node: NodeApi, v: unknown) => node.resolve(v) as Rt | undefined;

const SIZES = (v: string) => ({ heading_1: theme.font.h1, heading_2: theme.font.h2, heading_3: theme.font.h3 } as Record<string, number>)[v];
/** `RichText`: with `richText` it is a Notion block (paragraph, heading, list item); without, the Markdown editor the catalog always had. */
const RichText: ComponentRenderer = (p) => {
  const { def, node } = p;
  if (def.richText === undefined) return <Editor {...p} />;
  const v = String(def.variant ?? "paragraph"), size = SIZES(v);
  return (
    <View style={[{ gap: theme.space(1) }, node.style]} {...node.a11y}>
      <View style={{ flexDirection: "row", gap: theme.space(2) }}>
        {v === "bulleted_list_item" || v === "numbered_list_item" ? <Text style={{ color: c.muted }} aria-hidden>{v === "bulleted_list_item" ? "•" : mark(Number(node.resolve(def.listNumber)) || 1, Number(node.resolve(def.listDepth)) || 0)}</Text> : null}
        <View style={{ flex: 1 }}><Runs rt={rt(node, def.richText)} base={size ? { fontSize: size, fontWeight: "700" } : undefined} /></View>
      </View>
      {kids(node, def)}
    </View>
  );
};
const Toggle: ComponentRenderer = ({ def, node }) => {
  const [open, setOpen] = useState(def.open !== undefined && node.bool(def.open));
  return (
    <View style={node.style} {...node.a11y}>
      <Pressable role="button" aria-expanded={open} onPress={() => { setOpen(!open); if (def.open !== undefined) node.write(def.open, !open); }} style={{ flexDirection: "row", gap: theme.space(2), minHeight: theme.minTarget, alignItems: "center" }}>
        <Text style={{ color: c.muted }} aria-hidden>{open ? "▾" : "▸"}</Text><Runs rt={rt(node, def.richText)} />
      </Pressable>
      {open ? kids(node, def) : null}
    </View>
  );
};
const Callout: ComponentRenderer = ({ def, node }) => {
  const icon = node.resolve(def.icon) as { type?: string; emoji?: string } | null, h = hue(node.string(def.color));
  return (
    <View role="note" style={[{ flexDirection: "row", gap: theme.space(3), padding: theme.space(3), borderRadius: theme.round.sm, backgroundColor: h.bg ?? c.raised }, node.style]} {...node.a11y}>
      {icon?.type === "emoji" ? <Text aria-hidden style={{ fontSize: theme.size.lg }}>{icon.emoji}</Text> : null}
      <View style={{ flex: 1, gap: theme.space(1) }}><Runs rt={rt(node, def.richText)} />{kids(node, def)}</View>
    </View>
  );
};
const Quote: ComponentRenderer = ({ def, node }) => (
  <View style={[{ borderLeftWidth: 3, borderLeftColor: c.text, paddingLeft: theme.space(3), gap: theme.space(1) }, node.style]} {...node.a11y}><Runs rt={rt(node, def.richText)} />{kids(node, def)}</View>
);
const Code: ComponentRenderer = ({ def, node }) => (
  <View style={[{ backgroundColor: c.raised, borderRadius: theme.round.sm, padding: theme.space(3), gap: theme.space(1) }, node.style]} {...node.a11y}>
    <Text style={{ color: c.muted, fontSize: theme.size.xs }}>{node.string(def.language) || "plain text"}</Text>
    <Runs rt={rt(node, def.richText)} base={{ fontFamily: mono }} />
    {def.caption ? <Runs rt={rt(node, def.caption)} base={{ color: c.muted, fontSize: theme.size.sm }} /> : null}
  </View>
);
/** KaTeX draws it on the web (math.tsx loads it on first use); elsewhere, and while it loads, the expression is shown as written. */
const Equation: ComponentRenderer = ({ def, node }) => <View style={[{ alignItems: "center", padding: theme.space(2) }, node.style]} {...node.a11y}><Tex expression={node.string(def.expression)} display /></View>;
const NotionBlock: ComponentRenderer = ({ def, node }) => (
  <View style={[{ borderWidth: 1, borderColor: c.border, borderStyle: "dashed", borderRadius: theme.round.sm, padding: theme.space(2), gap: theme.space(1) }, node.style]} {...node.a11y}>
    <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{tw("{type} block", { type: node.string(def.blockType) })}</Text>{kids(node, def)}
  </View>
);

// ---- views ----
const SENT = { "@path": "/__rows/view" };
/** The same node, but the one private path reads `rows` and (optionally) sends writes to `onWrite`. */
const feed = (node: NodeApi, rows: unknown, onWrite?: (v: unknown) => void): NodeApi => ({ ...node, resolve: (v, row) => (v === SENT ? rows : node.resolve(v, row)), write: (b, v) => (b === SENT ? onWrite?.(v) : node.write(b, v)) });
const path = (def: Record<string, unknown>) => String((def.database as { path?: string } | undefined)?.path ?? "");
function useView(node: NodeApi, def: Record<string, unknown>) {
  const p = path(def), db = node.resolve({ "@path": p }) as Db | undefined, filter = node.resolve(def.filter) as Record<string, unknown> | undefined, sorts = node.resolve(def.sorts) as never;
  const rows = useMemo(() => (db?.rows ? rowsOf(db, filter, sorts) : []), [db, filter, sorts]);
  const props = node.resolve(def.properties), names = (Array.isArray(props) ? (props as string[]) : Object.keys(db?.schema.properties ?? {})).filter((n) => db?.schema.properties[n]?.type !== "title");
  return { p, db: db ?? { schema: { properties: {} }, rows: [] }, rows, names };
}
const open = (node: NodeApi, def: Record<string, unknown>, p: string, r: Flat) => { if (def.onOpenRow) node.dispatch(def.onOpenRow, { path: { "@path": `${p}/rows` }, index: r._i }); };
const Empty = () => <Text style={{ color: c.muted, padding: theme.space(3) }}>{tw("Nothing here yet")}</Text>;

const COLW = 170, STICKY = { position: "sticky", left: 0, zIndex: 1, backgroundColor: c.bg } as object; // Notion keeps each column's width, scrolls sideways, and keeps the first column in view
function Rows({ node, def, line }: { node: NodeApi; def: Record<string, unknown>; line: "table" | "list" }) {
  const { p, db, rows, names } = useView(node, def), shown = line === "list" ? names.slice(0, 2) : names, titles = useMemo(() => pageTitles(node, p), [node, p, db]);
  const source = useMemo(() => arraySource(rows), [rows]);
  if (!rows.length) return <Empty />;
  const cols = ["Name", ...shown], width = Math.max(cols.length * COLW, 0);
  const head = line === "table" ? (
    <View role="row" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.bg }}>
      {cols.map((n, i) => <Text key={n} role="columnheader" numberOfLines={1} style={[{ width: COLW, padding: theme.space(2), color: c.muted, fontSize: theme.size.xs, fontWeight: "600" }, i === 0 ? STICKY : null]}>{n === "Name" ? tw("Name") : n}</Text>)}
    </View>) : undefined;
  const list = (
    <BigList source={source} header={head} label={line === "table" ? tw("Table") : tw("List")} rowHeight={40}
      render={(r) => {
        const page = db.rows[(r as Flat)._i];
        return (
          <Pressable role={line === "table" ? "row" : "button"} aria-label={String(r.title)} onPress={() => open(node, def, p, r as Flat)} style={{ flexDirection: "row", alignItems: "center", ...(line === "table" ? { width } : {}) }}>
            <Text numberOfLines={1} style={[{ width: line === "table" ? COLW : undefined, flex: line === "list" ? 2 : undefined, padding: theme.space(2), color: c.text, fontSize: theme.size.md, fontWeight: "600" }, line === "table" ? STICKY : null]}>{String(r.title) || tw("Untitled")}</Text>
            {shown.map((n) => <View key={n} style={{ width: line === "table" ? COLW : undefined, flex: line === "list" ? 1 : undefined, padding: theme.space(2) }}>{page && db.schema.properties[n] ? <Display schema={db.schema.properties[n]} page={page} titles={titles} /> : null}</View>)}
          </Pressable>);
      }} />
  );
  return line === "table" ? <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ width }}>{list}</ScrollView> : list;
}
/** The editable table (`editable`): inline cells by property type, a header that sorts (`onSort`, with the column name), `onPick` for a select cell, `scroll` (a bound number) is where the rows were scrolled to, and a list that starts there again whenever `scrollKey` changes (a view switch). */
function EditGrid({ node, def }: { node: NodeApi; def: Record<string, unknown> }) {
  const { p, db, rows, names } = useView(node, def), titles = useMemo(() => pageTitles(node, p), [node, p, db]), props = db.schema.properties, title = D.titleOf({ properties: props });
  const height = Math.max(240, useWindowDimensions().height - 220), cols = [title, ...names], sorts = (node.resolve(def.sorts) ?? []) as D.Sort[], at = Number(node.resolve(def.scroll) ?? 0) || 0, first = Math.min(rows.length - 1, Math.floor(at / 40));
  const edit = (i: number, schema: PropertySchema, raw: unknown) => node.write({ "@path": `${p}/rows/${i}` }, D.setCell(db.rows[i], schema, raw));
  const row = (i: number) => ({ path: { "@path": `${p}/rows` }, index: i });
  return (
    <ScrollView horizontal style={{ height }} contentContainerStyle={{ minWidth: cols.length * COLW, height }}>
      <View style={{ flex: 1, minWidth: cols.length * COLW }}>
        <View role="row" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.bg, zIndex: 2 }}>
          {cols.map((n, i) => { const s = sorts.find((x) => x.property === n); return (
            <Pressable key={n} role="columnheader" aria-label={`${n}${s ? ` (${s.direction})` : ""}`} onPress={() => def.onSort && node.dispatch(def.onSort, undefined, { value: n })} style={[{ width: COLW, minHeight: 32, justifyContent: "center", paddingHorizontal: theme.space(2) }, i === 0 ? STICKY : null]}>
              <Text numberOfLines={1} style={{ color: c.muted, fontSize: theme.size.xs, fontWeight: "600" }}>{n}{s ? (s.direction === "ascending" ? " ↑" : " ↓") : ""}</Text>
            </Pressable>); })}
        </View>
        <View role="table" aria-rowcount={rows.length} style={{ flex: 1 }}>
          <FlashList data={rows} key={String(node.resolve(def.scrollKey))} initialScrollIndex={first > 0 ? first : undefined} keyExtractor={(r) => r.id} scrollEventThrottle={16}
            onScroll={(e) => def.scroll && node.write(def.scroll, Math.round(e.nativeEvent.contentOffset.y / 40) * 40)}
            renderItem={({ item }) => (
              <View role="listitem" aria-label={item.title} style={{ flexDirection: "row", minHeight: 40, alignItems: "center", borderBottomWidth: 1, borderBottomColor: c.border }}>
                {cols.map((n, i) => <View key={n} style={[{ width: COLW, paddingHorizontal: theme.space(2) }, i === 0 ? STICKY : null]}><Cell titles={titles} schema={props[n]} page={db.rows[item._i]} title={i === 0} open={() => open(node, def, p, item)} set={(raw) => edit(item._i, props[n], raw)} pick={() => def.onPick && node.dispatch(def.onPick, row(item._i), { value: n })} /></View>)}
              </View>)} />
        </View>
      </View>
    </ScrollView>
  );
}
const TableView: ComponentRenderer = ({ def, node }) => <View style={[{ flex: 1 }, node.style]} {...node.a11y}>{def.editable ? <EditGrid node={node} def={def} /> : <Rows node={node} def={def} line="table" />}</View>;
/** One row as a page (`rowId` bound to a row id): an editable title, its properties (`onPick` for a select), then its content blocks (`pages` for mentions). */
const RecordView: ComponentRenderer = ({ def, node }) => {
  const p = path(def), db = node.resolve({ "@path": p }) as Db | undefined, id = node.string(def.rowId), i = db?.rows.findIndex((r) => r.id === id) ?? -1, props = db?.schema.properties ?? {}, page = db?.rows[i];
  if (!db || !page) return <View />;
  const title = D.titleOf({ properties: props }), edit = (s: PropertySchema, raw: unknown) => node.write({ "@path": `${p}/rows/${i}` }, D.setCell(page, s, raw));
  return (
    <View style={[{ flex: 1 }, node.style]} {...node.a11y}>
      <TextInput aria-label={tw("Title")} value={D.rowTitle({ properties: props }, page)} placeholder={tw("Untitled")} onChangeText={(t) => edit(props[title], t)} style={{ color: c.text, fontSize: theme.font.h2, fontWeight: "700", paddingVertical: theme.space(2), outlineStyle: "none" } as object} />
      {Object.keys(props).filter((n) => props[n].type !== "title").map((n) => (
        <View key={n} style={{ flexDirection: "row", alignItems: "center", minHeight: 32 }}>
          <Text style={{ width: 120, color: c.muted, fontSize: theme.size.sm }} numberOfLines={1}>{n}</Text>
          <Cell schema={props[n]} page={page} set={(raw) => edit(props[n], raw)} pick={() => def.onPick && node.dispatch(def.onPick, { path: { "@path": `${p}/rows` }, index: i }, { value: n })} />
        </View>))}
      <View style={{ height: 1, backgroundColor: c.border, marginVertical: theme.space(2) }} />
      <BlockEditor key={page.id} doc={page.id} value={page.children ?? []} onChange={(b) => node.write({ "@path": `${p}/rows/${i}/children` }, b)} pages={((node.resolve(def.pages) as { id: string; title?: string }[] | undefined) ?? []).map((x) => ({ id: x.id, title: x.title ?? "" }))} readOnly={false} label={tw("Page content")} />
    </View>
  );
};
const ListView: ComponentRenderer = ({ def, node }) => <View style={[{ flex: 1 }, node.style]} {...node.a11y}><Rows node={node} def={def} line="list" /></View>;

const BIND = ["groupBy", "dateProperty", "coverProperty", "cardSize", "valueProperty", "aggregate", "chartType", "editable"];
/** A view whose props may be bindings (the database page feeds them from its model): resolved before it draws. */
const bind = (R: ComponentRenderer): ComponentRenderer => ({ def, node }) => R({ def: { ...def, ...Object.fromEntries(BIND.filter((k) => k in def).map((k) => [k, node.resolve(def[k])])) }, node });
const BoardView: ComponentRenderer = ({ def, node }) => {
  const { p, db, rows } = useView(node, def), by = String(def.groupBy), type = db.schema.properties[by]?.type ?? "select";
  const cols = optionsOf(db, by).map((name) => ({ name }));
  const put = (list: unknown) => { // a card moved: its select or status changes in the Notion page
    for (const card of list as Flat[]) {
      const was = rows.find((r) => r.id === card.id);
      if (was && was[by] !== card[by]) node.write({ "@path": `${p}/rows/${was._i}/properties/${by.replace(/~/g, "~0").replace(/\//g, "~1")}` }, { type, [type]: card[by] ? { name: card[by] } : null });
    }
  };
  const inner = { ...def, data: SENT, columns: cols, field: by, titleKey: "title", editColumns: false };
  return <Board def={inner} node={feed(node, rows, put)} />;
};
const CalendarView: ComponentRenderer = ({ def, node }) => {
  const { p, rows } = useView(node, def), key = String(def.dateProperty), [picked, setPicked] = useState(""), dated = rows.filter((r) => r[key]);
  const that = dated.filter((r) => String(r[key]).slice(0, 10) === picked);
  const inner = { ...def, data: SENT, dateKey: key, value: { "@path": "/__rows/picked" } };
  return (
    <View style={[{ gap: theme.space(2) }, node.style]} {...node.a11y}>
      <KIT.Calendar def={inner} node={{ ...feed(node, dated), write: (b, v) => (typeof v === "string" ? setPicked(v) : node.write(b, v)), resolve: (v, row) => (v === SENT ? dated : v === inner.value ? picked : node.resolve(v, row)), string: (v) => (v === inner.value ? picked : node.string(v)) }} />
      {that.map((r) => <Pressable key={r.id} role="button" onPress={() => open(node, def, p, r)} style={{ minHeight: theme.minTarget, justifyContent: "center", paddingHorizontal: theme.space(2) }}><Text style={{ color: c.text }}>{r.title || tw("Untitled")}</Text></Pressable>)}
    </View>
  );
};
const TimelineView: ComponentRenderer = ({ def, node }) => {
  const { p, rows } = useView(node, def), key = String(def.dateProperty), [turn, setTurn] = useState(0);
  const bars = rows.filter((r) => r[key]).map((r) => ({ ...r, date: String(r[key]).slice(0, 10), end: String(r[`${key}.end`] || r[key]).slice(0, 10) }));
  const first = bars.map((b) => b.date).sort()[0], last = bars.map((b) => b.end).sort().at(-1);
  if (!first || !last) return <Empty />;
  const span = Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1, days = Math.min(90, Math.max(7, span)), long = span > days; // more than the grid holds: today first, and a month at a time from there
  const end = addDays(last, 1 - days), today = localDay(), from = long ? addDays(today < first ? first : today > end ? end : today, turn * 30) : first;
  const go = (label: string, by: number, sign: string) => <Pressable role="button" aria-label={label} onPress={() => setTurn(turn + by)} style={{ minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center" }}><Text aria-hidden style={{ color: c.text, fontSize: theme.size.lg }}>{sign}</Text></Pressable>;
  const inner = { id: "tl", component: "TimeGrid", layout: "timeline", data: SENT, date: from, days, dateKey: "date", endKey: "end", titleKey: "title", action: def.onOpenRow ? { event: { name: "open" } } : undefined };
  const n = feed(node, bars);
  return <>{long ? <View style={{ flexDirection: "row", justifyContent: "space-between" }}>{go(tw("Previous month"), -1, "‹")}{go(tw("Next month"), 1, "›")}</View> : null}<KIT.TimeGrid def={inner} node={{ ...n, dispatch: (_a, row) => row && open(node, def, p, bars[row.index]) }} /></>;
};
const GalleryView: ComponentRenderer = ({ def, node }) => {
  const { p, db, rows, names } = useView(node, def), ok = useLoadable(), w = { small: 120, medium: 180, large: 260 }[String(def.cardSize ?? "medium") as "medium"] ?? 180;
  const cover = (r: Flat) => { const pg = db.rows[r._i], f = def.coverProperty ? pg.properties[String(def.coverProperty)] : undefined, file = (f?.type === "files" ? f.files[0] : pg.cover) as { external?: { url: string }; file?: { url: string } } | null | undefined; return file?.external?.url ?? file?.file?.url; };
  if (!rows.length) return <Empty />;
  return (
    <View style={[{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(3) }, node.style]} {...node.a11y}>
      {rows.map((r) => { const img = cover(r); return (
        <Pressable key={r.id} role="button" aria-label={r.title} onPress={() => open(node, def, p, r)} style={{ width: w, borderRadius: theme.round.md, backgroundColor: c.raised, overflow: "hidden" }}>
          {img && ok(img) ? <Image source={{ uri: img }} accessibilityLabel="" style={{ width: w, height: w * 0.6 }} /> : <View style={{ width: w, height: w * 0.6, backgroundColor: c.border }} />}
          <View style={{ padding: theme.space(2), gap: 2 }}><Text numberOfLines={2} style={{ color: c.text, fontWeight: "600" }}>{r.title || tw("Untitled")}</Text>
            {names.slice(0, 2).map((n) => <Text key={n} numberOfLines={1} style={{ color: c.muted, fontSize: theme.size.xs }}>{propText(db.rows[r._i].properties[n])}</Text>)}</View>
        </Pressable>); })}
    </View>
  );
};
const ChartView: ComponentRenderer = ({ def, node }) => {
  const { rows } = useView(node, def), data = aggregate(rows, String(def.groupBy), (def.aggregate ?? "count") as "count", def.valueProperty as string | undefined);
  if (!data.length) return <Empty />;
  return <KIT.Plot def={{ ...def, data: SENT, labelKey: "label", valueKey: "value", variant: def.chartType }} node={feed(node, data)} />;
};

export const DOC_RENDERERS = { RichEditor, DocPage, Tree, DatabasePage, RecordView, RichText, Toggle, Callout, Quote, Code, Equation, NotionBlock, TableView: bind(TableView), BoardView: bind(BoardView), CalendarView: bind(CalendarView), GalleryView: bind(GalleryView), ListView: bind(ListView), TimelineView: bind(TimelineView), ChartView: bind(ChartView) } as const;
