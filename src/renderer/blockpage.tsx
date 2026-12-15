// `BlockPage` (ADR 0060): Home's page of blocks. Widgets sit on a 4, 8 or 12 column grid (one layout model, sizes scale with it); Home's own blocks run full width.
// Edit mode: tap a block to select it, then move it earlier or later (or drag it), make it smaller or larger, remove it; every change has Undo. Each control is a button
// with a name and at least the minimum target, so the keyboard and a screen reader do everything a finger does.
import { useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Linking, PanResponder, Pressable, Text, TextInput, View } from "react-native";
import { colsFor, did, edit, fresh, insert, layout, move, redo, remove, resize, slotAt, SPAN, undo, type Block, type Hist, type Page, type Size } from "../../packages/blocks/page";
import { library } from "../../packages/device/device";
import { page, templates } from "../../packages/device/page";
import { offers, type WidgetDef } from "../../packages/device/widgets";
import { newId } from "../../packages/runtime/id";
import { link } from "../brand";
import { w as tw } from "../shell/strings/localize";
import type { ComponentRenderer, RendererCatalog } from "./Surface";
import { Composer } from "./widgetComposer";
import { WidgetBox, WidgetHost, WidgetView } from "./widget";
import { theme } from "./theme";

const c = theme.color, GAP = 8;
const Btn = ({ label, on, tone, off, children }: { label: string; on: () => void; tone?: "primary" | "danger"; off?: boolean; children?: ReactNode }) => (
  <Pressable role="button" aria-label={label} disabled={off} onPress={on} style={{ minHeight: theme.minTarget, minWidth: theme.minTarget, paddingHorizontal: theme.space(3), justifyContent: "center", alignItems: "center", borderRadius: theme.round.md, backgroundColor: tone === "primary" ? c.accent : c.raised, opacity: off ? 0.4 : 1 }}>
    {children ?? <Text style={{ color: tone === "primary" ? c.accentText : tone === "danger" ? c.danger : c.text, fontWeight: "600" }}>{label}</Text>}
  </Pressable>
);
const Row = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: GAP, alignItems: "center" }}>{children}</View>;

/** What a block that isn't a widget draws. */
function Own({ b, editing, put }: { b: Block; editing: boolean; put: (patch: Record<string, unknown>) => void }) {
  const text = { color: c.text, fontSize: theme.size.md };
  if (b.type === "heading") return editing ? <TextInput aria-label={tw("Heading")} value={b.text} onChangeText={(t) => put({ text: t })} style={{ ...text, fontSize: theme.font.h2, fontWeight: "700" }} /> : <Text role="heading" aria-level={2} style={{ ...text, fontSize: theme.font.h2, fontWeight: "700" }}>{b.text}</Text>;
  if (b.type === "text") return editing ? <TextInput multiline aria-label={tw("Note")} value={b.text} onChangeText={(t) => put({ text: t })} style={text} /> : <Text style={text}>{b.text}</Text>;
  if (b.type === "quote") return <View style={{ borderLeftWidth: 3, borderLeftColor: c.accent, paddingLeft: theme.space(3) }}>{editing ? <TextInput multiline aria-label={tw("Quote")} value={b.text} onChangeText={(t) => put({ text: t })} style={{ ...text, fontStyle: "italic" }} /> : <Text style={{ ...text, fontStyle: "italic" }}>{b.text}</Text>}</View>;
  if (b.type === "divider") return <View role="separator" style={{ height: 1, backgroundColor: c.border }} />;
  if (b.type === "checklist") return (
    <View style={{ gap: theme.space(1) }}>
      {b.title ? <Text style={{ ...text, fontWeight: "700" }}>{b.title}</Text> : null}
      {b.items.map((i) => (
        <Pressable key={i.id} role="checkbox" aria-checked={!!i.done} aria-label={i.text || tw("Item")} onPress={() => put({ items: b.items.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)) })} style={{ minHeight: theme.minTarget, flexDirection: "row", alignItems: "center", gap: theme.space(2) }}>
          <Text style={text}>{i.done ? "☑" : "☐"}</Text>
          {editing ? <TextInput aria-label={tw("Item")} value={i.text} onChangeText={(t) => put({ items: b.items.map((x) => (x.id === i.id ? { ...x, text: t } : x)) })} style={{ ...text, flex: 1 }} /> : <Text style={{ ...text, textDecorationLine: i.done ? "line-through" : "none", color: i.done ? c.muted : c.text }}>{i.text}</Text>}
        </Pressable>
      ))}
      {editing ? <Btn label={tw("Add item")} on={() => put({ items: [...b.items, { id: newId(), text: "" }] })} /> : null}
    </View>
  );
  if (b.type === "links") return <Row>{b.items.map((l) => <Btn key={l.id} label={l.label} on={() => void Linking.openURL(l.to.startsWith("/") ? link(l.to.slice(1)) : l.to)} />)}{editing ? <Btn label={tw("Add link")} on={() => put({ items: [...b.items, { id: newId(), label: tw("Link"), to: "/" }] })} /> : null}</Row>;
  if (b.type === "list") {
    const rows = ((library.data(b.app)?.[b.list] ?? []) as Record<string, unknown>[]).filter((r) => !b.filter || r[b.filter.field] === b.filter.equals).slice(0, b.max ?? 5);
    return <View style={{ gap: theme.space(1) }}>{rows.map((r, i) => <Pressable key={i} role="button" aria-label={String(r[b.field] ?? "")} onPress={() => void Linking.openURL(link(`app/${encodeURIComponent(b.app)}`))} style={{ minHeight: theme.minTarget, justifyContent: "center" }}><Text style={text}>{String(r[b.field] ?? "")}</Text></Pressable>)}{rows.length ? null : <Text style={{ color: c.muted }}>{tw("Nothing here yet")}</Text>}</View>;
  }
  if (b.type === "columns") return <View style={{ flexDirection: "row", gap: GAP }}>{b.columns.map((col, i) => <View key={i} style={{ flex: 1, gap: GAP }}>{col.map((x) => <Own key={x.id} b={x} editing={editing} put={(p) => put({ columns: b.columns.map((cc, j) => (j === i ? cc.map((y) => (y.id === x.id ? ({ ...y, ...p } as Block) : y)) : cc)) })} />)}</View>)}</View>;
  return null;
}

const nameOf = (b: Block) => (b.type === "widget" ? offers().find((o) => o.app === b.app && o.widget.id === b.widget)?.widget.title ?? b.widget : b.type === "heading" || b.type === "text" || b.type === "quote" ? b.text || b.type : b.type);
const fresh2 = (type: Block["type"]): Block => {
  const id = newId();
  switch (type) {
    case "checklist": return { id, type, title: tw("Checklist"), items: [{ id: newId(), text: "" }] };
    case "links": return { id, type, items: [] };
    case "divider": return { id, type };
    case "columns": return { id, type, columns: [[{ id: newId(), type: "text", text: "" }], [{ id: newId(), type: "text", text: "" }]] };
    case "list": return { id, type, app: library.all()[0]?.utopia.id ?? "", list: "", field: "title" };
    case "widget": return { id, type, app: "", widget: "", size: "m" };
    default: return { id, type, text: "" };
  }
};
const BLOCKS: Block["type"][] = ["heading", "text", "checklist", "links", "quote", "divider", "columns", "list"];

function BlockPageView({ catalogs }: { catalogs: RendererCatalog[] }) {
  const host = useContext(WidgetHost), now = useSyncExternalStore(page.on, () => JSON.stringify(page.get()), () => ""), pg = useMemo(() => JSON.parse(now || "[]") as Page, [now]);
  const [editing, setEditing] = useState(false), [hist, setHist] = useState<Hist>(fresh()), [sel, setSel] = useState<string | null>(null), [sheet, setSheet] = useState<"widget" | "block" | "template" | "new" | null>(null), [width, setWidth] = useState(0), [replace, setReplace] = useState(false);
  const cols = colsFor(width), colW = width ? (width - GAP * (cols - 1)) / cols : 0, rowH = Math.max(Math.round(colW * 0.85), cols <= 4 ? 132 : 0), // rows are shorter than columns are wide: a widget is a card, not a square of empty space
    runs = useMemo(() => layout(pg, cols), [pg, cols]);
  const change = (next: Page) => { setHist(did(hist, pg)); page.set(next); };
  const back = (r: { page: Page; hist: Hist } | null) => { if (r) { setHist(r.hist); page.set(r.page); } };
  const index = (id: string) => pg.findIndex((b) => b.id === id), selected = pg.find((b) => b.id === sel);
  const offered = (b: Block): Size[] => (b.type === "widget" ? offers().find((o) => o.app === b.app && o.widget.id === b.widget)?.widget.sizes ?? ["s", "m", "l", "xl"] : []);
  const pan = (id: string, centre: { x: number; y: number }, centres: { id: string; x: number; y: number }[]) => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => editing && Math.abs(g.dx) + Math.abs(g.dy) > 8,
    onPanResponderRelease: (_e, g) => {
      const slot = slotAt(centres, centre.x + g.dx, centre.y + g.dy), target = centres[Math.min(slot, centres.length - 1)];
      setSel(id);
      if (target && target.id !== id) change(move(pg, id, index(target.id)));
    },
  });
  const shell = (b: Block, body: ReactNode, style?: object) => (
    <Pressable key={b.id} role={editing ? "button" : undefined} aria-label={editing ? `${tw("Select")} ${nameOf(b)}` : undefined} aria-selected={editing ? sel === b.id : undefined} disabled={!editing} onPress={() => setSel(sel === b.id ? null : b.id)} style={[{ borderRadius: theme.round.lg, borderWidth: editing ? 2 : 0, borderColor: sel === b.id ? c.accent : "transparent" }, style]}>{body}</Pressable>
  );
  return (
    <View style={{ gap: GAP }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Row>
        <Btn label={editing ? tw("Done") : tw("Edit Home")} tone={editing ? "primary" : undefined} on={() => { setEditing(!editing); setSel(null); setSheet(null); setHist(fresh()); }} />
        {editing ? <>
          <Btn label={tw("Undo")} off={!hist.past.length} on={() => back(undo(hist, pg))} />
          <Btn label={tw("Redo")} off={!hist.future.length} on={() => back(redo(hist, pg))} />
          <Btn label={tw("Add widget")} on={() => setSheet(sheet === "widget" ? null : "widget")} />
          <Btn label={tw("Add block")} on={() => setSheet(sheet === "block" ? null : "block")} />
          <Btn label={tw("Templates")} on={() => setSheet(sheet === "template" ? null : "template")} />
        </> : null}
      </Row>
      {editing && sheet === "widget" ? (
        <View style={{ gap: theme.space(3), padding: theme.space(3), backgroundColor: c.raised, borderRadius: theme.round.lg }}>
          <Btn label={tw("New widget")} tone="primary" on={() => setSheet("new")} />
          {[...new Set(offers().map((o) => o.app))].map((app) => (
            <View key={app} style={{ gap: theme.space(1) }}>
              <Text role="heading" aria-level={3} style={{ color: c.muted, fontWeight: "700" }}>{offers().find((o) => o.app === app)?.name}</Text>
              {offers().filter((o) => o.app === app).map((o) => (
                <View key={o.widget.id} style={{ gap: theme.space(1) }}>
                  <Text style={{ color: c.text }}>{o.widget.title}</Text>
                  <Row>{o.widget.sizes.map((s) => (
                    <Pressable key={s} role="button" aria-label={`${tw("Add")} ${o.widget.title} ${s.toUpperCase()}`} onPress={() => change(insert(pg, { id: newId(), type: "widget", app: o.app, widget: o.widget.id, size: s }))} style={{ minHeight: theme.minTarget, minWidth: theme.minTarget, alignItems: "center", justifyContent: "center", gap: 2 }}>
                      <View style={{ width: SPAN[s].cols * 14, height: SPAN[s].rows * 14, borderRadius: 3, backgroundColor: c.accent, opacity: 0.8 }} />
                      <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{s.toUpperCase()}</Text>
                    </Pressable>))}</Row>
                </View>))}
            </View>))}
        </View>
      ) : null}
      {editing && sheet === "new" ? <Composer catalogs={catalogs} host={host} onAdd={(d: WidgetDef) => { change(insert(pg, { id: newId(), type: "widget", app: "yours", widget: d.id, size: d.sizes[0] })); setSheet(null); }} onClose={() => setSheet("widget")} /> : null}
      {editing && sheet === "block" ? <Row>{BLOCKS.map((t) => <Btn key={t} label={tw(t[0].toUpperCase() + t.slice(1))} on={() => { const b = fresh2(t); change(insert(pg, b)); setSel(b.id); setSheet(null); }} />)}</Row> : null}
      {editing && sheet === "template" ? (
        <View style={{ gap: theme.space(2) }}>
          <Row>{templates.map((t) => <Btn key={t.id} label={t.name} on={() => { change(page.get()); page.template(t.id, replace); setSheet(null); }} />)}</Row>
          <Pressable role="switch" aria-checked={replace} aria-label={tw("Replace my page")} onPress={() => setReplace(!replace)} style={{ minHeight: theme.minTarget, justifyContent: "center" }}><Text style={{ color: c.text }}>{replace ? "☑" : "☐"} {tw("Replace my page")} {replace ? tw("(your page is kept in history)") : tw("(otherwise your blocks stay)")}</Text></Pressable>
        </View>
      ) : null}
      {selected && editing ? (
        <Row>
          <Text style={{ color: c.muted }}>{nameOf(selected)}</Text>
          <Btn label={tw("Move earlier")} off={index(selected.id) === 0} on={() => change(move(pg, selected.id, index(selected.id) - 1))} />
          <Btn label={tw("Move later")} off={index(selected.id) === pg.length - 1} on={() => change(move(pg, selected.id, index(selected.id) + 1))} />
          {selected.type === "widget" ? <><Btn label={tw("Smaller")} on={() => change(resize(pg, selected.id, -1, offered(selected)))} /><Btn label={tw("Larger")} on={() => change(resize(pg, selected.id, 1, offered(selected)))} /></> : null}
          <Btn label={tw("Remove")} tone="danger" on={() => { change(remove(pg, selected.id)); setSel(null); }} />
        </Row>
      ) : null}
      {width === 0 ? null : runs.map((r, i) => {
        if (r.kind === "block") return shell(r.block, <View style={{ padding: editing ? theme.space(2) : 0 }}><Own b={r.block} editing={editing} put={(p) => page.set(edit(pg, r.block.id, p))} /></View>);
        const centres = r.items.map((it) => ({ id: it.id, x: it.x * (colW + GAP) + (it.w * (colW + GAP)) / 2, y: it.y * (rowH + GAP) + (it.h * (rowH + GAP)) / 2 }));
        return (
          <View key={i} style={{ height: r.rows * rowH + (r.rows - 1) * GAP }}>
            {r.items.map((it, k) => {
              const b = pg.find((x) => x.id === it.id) as Extract<Block, { type: "widget" }>, box = { w: it.w * colW + (it.w - 1) * GAP, h: it.h * rowH + (it.h - 1) * GAP };
              const handlers = editing ? pan(it.id, centres[k], centres).panHandlers : {};
              return (
                <View key={it.id} {...handlers} style={{ position: "absolute", left: it.x * (colW + GAP), top: it.y * (rowH + GAP), width: box.w, height: box.h }}>
                  {shell(b, <WidgetBox.Provider value={box}><WidgetView app={b.app} widget={b.widget} size={b.size} host={host} catalogs={catalogs} /></WidgetBox.Provider>, { width: box.w, height: box.h })}
                </View>
              );
            })}
          </View>
        );
      })}
      {width && !pg.length ? <Text style={{ color: c.muted }}>{tw("Your page is empty. Choose Edit Home, then Add widget or Templates.")}</Text> : null}
    </View>
  );
}

export const blockPageRenderer = (catalogs: () => RendererCatalog[]): ComponentRenderer => ({ node }) => <View style={node.style} {...node.a11y}><BlockPageView catalogs={catalogs()} /></View>;
