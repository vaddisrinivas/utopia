// Board: columns of cards from one list. Hold a card and drag it to another column or place; ‹ › and the screen reader's actions move it
// too. Columns can be added, renamed, reordered, limited (WIP) and removed when `columns` is bound to data. Data rules live in utopia/board.ts.
import { useRef, useState } from "react";
import { ymd } from "@utopia/util/date";
import { holdsText } from "@utopia/util/text";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { addColumn, columnsFor, columnsOf, lay, moveCard, nudge, over, removeColumn, renameColumn, setWip, shiftColumn, type BoardRule, type Card, type Column, type Scope } from "@utopia/blocks/board";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { glyph } from "@utopia/core/kit";
import { theme } from "@utopia/theme/theme";

import { w as tw, locale } from "@utopia/core/host";
const c = theme.color, W = 268;
type Rect = { x: number; y: number; w: number; h: number };
type Measurable = { measureInWindow(cb: (x: number, y: number, w: number, h: number) => void): void };
const word = (v: unknown, d: string) => (typeof v === "string" && v ? v : d);
const first = (v: unknown) => String((Array.isArray(v) ? v[0] : v) ?? "");
const bound = (v: unknown) => !!v && typeof v === "object" && typeof (v as Record<string, unknown>)["@path"] === "string";
const today = () => ymd(new Date());
const shortDate = (s: string) => { const d = new Date(`${s}T00:00`); return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString(locale(), { month: "short", day: "numeric" }); };

function Pill({ text, color = c.accent }: { text: string; color?: string }) {
  return <View style={{ backgroundColor: color + "22", borderRadius: theme.round.pill, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color, fontSize: theme.size.xs, fontWeight: "600" }}>{text}</Text></View>;
}
function Tiny({ label, icon, onPress }: { label: string; icon: string; onPress: () => void }) {
  return <Pressable role="button" aria-label={label} onPress={onPress} style={{ minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center" }}>{glyph(icon, 18, c.muted)}</Pressable>;
}
const input = { color: c.text, borderColor: c.border, borderWidth: 1, borderRadius: theme.round.sm, paddingHorizontal: 8, paddingVertical: 4, get fontSize() { return theme.size.md; } } as const;

/**
 * `data` (bound card list), `columns` (bound list or names), `field` (the card's column, default stage), `board`/`boardField`/`defaultBoard`
 * (several boards in one list; a card naming none is on the default one), `where` ({field: value} shown only; "" is any), `search`, `titleKey`, `labels` (fields shown as pills), `assignee`, `due`, `checks`+`checkKey` (a checklist list:
 * done/total on each card), `rules` (workflow rules on a move), `open` (tap a card), `add`+`addTo` (a column's + writes its name, then runs).
 */
export const Board: ComponentRenderer = ({ def, node }) => {
  const s: Scope = { field: word(def.field, "stage"), boardField: word(def.boardField, "board"), board: first(node.resolve(def.board)) || undefined, home: first(node.resolve(def.defaultBoard)) || undefined };
  const where = Object.entries((node.resolve(def.where) ?? {}) as Record<string, unknown>).map(([f, v]) => [f, first(v)] as const).filter(([, v]) => v !== "");
  const all = (node.resolve(def.data) ?? []) as Card[], cards = Array.isArray(all) ? all : [];
  const allCols = columnsOf(node.resolve(def.columns)), cols = columnsFor(allCols, s.board), editable = bound(def.columns) && def.editColumns !== false;
  const q = node.string(def.search).trim(), titleKey = word(def.titleKey, "title"), who = word(def.assignee, "owner"), dueKey = word(def.due, "due");
  const labels = (Array.isArray(def.labels) ? def.labels : []).map(String), rules = (Array.isArray(def.rules) ? def.rules : []) as BoardRule[];
  const checks = def.checks ? ((node.resolve(def.checks) ?? []) as Record<string, unknown>[]) : [], checkKey = word(def.checkKey, "card");
  const laid = lay(cards, cols, s), last = cols[cols.length - 1]?.name, now = today();

  const [drag, setDrag] = useState<{ id: unknown; x: number; y: number } | null>(null), [origin, setOrigin] = useState({ x: 0, y: 0 }); // the board's place on screen, for the dragged card
  const [editing, setEditing] = useState(""), [adding, setAdding] = useState(""), typed = useRef<{ name?: string; wip?: string }>({}); // in the column being edited, not saved yet
  const live = useRef<{ id: unknown; moved: boolean } | null>(null);
  const refs = useRef(new Map<string, Measurable | null>()), rects = useRef(new Map<string, Rect>());
  const put = (list: Card[]) => node.write(def.data, list), putCols = (list: Column[]) => node.write(def.columns, list);
  const measure = () => refs.current.forEach((r, k) => r?.measureInWindow((x, y, w, h) => (k === "root" ? setOrigin({ x, y }) : rects.current.set(k, { x, y, w, h }))));

  const drop = (x: number, y: number) => {
    const d = live.current;
    live.current = null;
    setDrag(null);
    if (!d) return;
    const colR = cols.map((col) => [col.name, rects.current.get(`col:${col.name}`)] as const).filter(([, r]) => r);
    const hit = colR.find(([, r]) => x >= r!.x && x <= r!.x + r!.w) ?? colR.sort(([, a], [, b]) => Math.abs(a!.x + a!.w / 2 - x) - Math.abs(b!.x + b!.w / 2 - x))[0];
    if (!hit) return;
    const before = (laid.get(hit[0]) ?? []).filter((k) => k.id !== d.id).find((k) => { const r = rects.current.get(`card:${String(k.id)}`); return r && y < r.y + r.h / 2; });
    put(moveCard(cards, d.id, hit[0], s, before?.id, rules));
  };
  type Touch = { nativeEvent: { pageX: number; pageY: number } };
  const pan = { // a held card: the board takes the touch from it, follows it, and drops where it lets go
    onMoveShouldSetResponderCapture: () => !!live.current,
    onResponderGrant: () => void (live.current && (live.current.moved = true)),
    onResponderTerminationRequest: () => false,
    onResponderMove: (e: Touch) => setDrag((d) => (d ? { ...d, x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } : d)),
    onResponderRelease: (e: Touch) => drop(e.nativeEvent.pageX, e.nativeEvent.pageY),
    onResponderTerminate: () => ((live.current = null), setDrag(null)),
  };
  const lift = (id: unknown, x: number, y: number) => (measure(), (live.current = { id, moved: false }), setDrag({ id, x, y }));
  const letGo = () => setTimeout(() => { if (live.current && !live.current.moved) { live.current = null; setDrag(null); } }, 60);

  const step = (k: Card, by: number) => { // ‹ › to the next column
    const i = cols.findIndex((col) => laid.get(col.name)?.includes(k)), to = cols[i + by];
    if (to) put(moveCard(cards, k.id, to.name, s, undefined, rules));
  };
  const inScope = (k: Card) => where.every(([f, v]) => first(k[f]) === v), found = (k: Card) => !q || holdsText(Object.values(k), q);

  const cardView = (k: Card, col: Column) => {
    const id = String(k.id), mine = checks.filter((x) => String(x[checkKey]) === id), done = mine.filter((x) => x.done === true).length;
    const due = String(k[dueKey] ?? ""), late = !!due && due < now && col.name !== last, person = first(k[who]);
    const pills = labels.flatMap((f) => (Array.isArray(k[f]) ? (k[f] as unknown[]) : [k[f]])).map((v) => String(v ?? "")).filter(Boolean);
    const hold = { onLongPress: (e: { nativeEvent: { pageX: number; pageY: number } }) => lift(k.id, e.nativeEvent.pageX, e.nativeEvent.pageY), onPressOut: letGo, delayLongPress: 250 }; // the title holds too
    const i = cols.indexOf(col), open = () => def.open && node.dispatch(def.open, { path: def.data, index: cards.indexOf(k) }); // a card is a group: its title opens it, its arrows move it
    return (
      <Pressable key={id} ref={(r) => void refs.current.set(`card:${id}`, r as unknown as Measurable)} role="group"
        aria-label={`${String(k[titleKey] ?? "")}, in ${col.name}`} accessibilityHint="Hold and drag to move"
        accessibilityActions={[{ name: "left", label: tw("Move to the previous column") }, { name: "right", label: tw("Move to the next column") }, { name: "up", label: tw("Move up") }, { name: "down", label: tw("Move down") }]}
        onAccessibilityAction={(e) => { const a = e.nativeEvent.actionName; if (a === "left" || a === "right") step(k, a === "left" ? -1 : 1); else put(nudge(cards, k.id, a === "up" ? -1 : 1, cols, s)); }}
        onPress={open}
        {...hold}
        style={{ backgroundColor: c.surface, borderRadius: theme.round.md, padding: 10, gap: 6, borderWidth: 1, borderColor: c.border, opacity: drag?.id === k.id ? 0.35 : 1 }}>
        <Pressable role="button" aria-label={`Open ${String(k[titleKey] ?? "")}`} onPress={open} {...hold} style={{ minHeight: theme.minTarget, justifyContent: "center" }}><Text style={{ color: c.text, fontWeight: "600", fontSize: theme.size.md }}>{String(k[titleKey] ?? "")}</Text></Pressable>
        {pills.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>{pills.map((p, j) => <Pill key={j} text={p} />)}</View> : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {person ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>{glyph("account-outline", 14, c.muted)}<Text style={{ color: c.muted, fontSize: theme.size.sm }}>{person}</Text></View> : null}
          {due ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>{glyph("calendar-outline", 14, late ? c.danger : c.muted)}<Text style={{ color: late ? c.danger : c.muted, fontSize: theme.size.sm }}>{shortDate(due)}</Text></View> : null}
          {mine.length ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>{glyph("checkbox-marked-outline", 14, done === mine.length ? c.good : c.muted)}<Text style={{ color: done === mine.length ? c.good : c.muted, fontSize: theme.size.sm }}>{done}/{mine.length}</Text></View> : null}
          <View style={{ flex: 1 }} />
          {i > 0 ? <Tiny label={`Move ${String(k[titleKey] ?? "")} to ${cols[i - 1].name}`} icon="chevron-left" onPress={() => step(k, -1)} /> : null}
          {i < cols.length - 1 ? <Tiny label={`Move ${String(k[titleKey] ?? "")} to ${cols[i + 1].name}`} icon="chevron-right" onPress={() => step(k, 1)} /> : null}
        </View>
      </Pressable>
    );
  };

  const doneEditing = (name: string) => { // the limit first: it is found by the column's name
    const { name: to = name, wip } = typed.current, limited = wip === undefined ? allCols : setWip(allCols, name, wip ? Number(wip) : "", s.board), r = renameColumn(limited, cards, name, to, s);
    typed.current = {};
    if (r.columns !== allCols) putCols(r.columns);
    if (r.cards !== cards) put(r.cards);
    setEditing("");
  };
  const header = (col: Column, n: number) => {
    const full = over(col, n), wip = typeof col.wip === "number" && col.wip > 0 ? `/${col.wip}` : "";
    if (editing === col.name) return (
      <View style={{ gap: 6 }}>
        <TextInput defaultValue={col.name} aria-label={tw("Column name")} style={input} onChangeText={(x) => void (typed.current.name = x)} onSubmitEditing={() => doneEditing(col.name)} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{tw("WIP limit")}</Text>
          <TextInput defaultValue={col.wip ? String(col.wip) : ""} inputMode="numeric" aria-label={tw("Work-in-progress limit")} placeholder="none" style={[input, { width: 56 }]}
            onChangeText={(x) => void (typed.current.wip = x)} onSubmitEditing={() => doneEditing(col.name)} />
          <View style={{ flex: 1 }} />
          {allCols[0]?.name !== col.name ? <Tiny label={tw("Move column left")} icon="arrow-left" onPress={() => putCols(shiftColumn(allCols, col.name, -1, s.board))} /> : null}
          {allCols[allCols.length - 1]?.name !== col.name ? <Tiny label={tw("Move column right")} icon="arrow-right" onPress={() => putCols(shiftColumn(allCols, col.name, 1, s.board))} /> : null}
          {!laid.get(col.name)?.length && cols.length > 1 ? <Tiny label={tw("Remove empty column")} icon="delete-outline" onPress={() => (putCols(removeColumn(allCols, cards, col.name, s)), setEditing(""))} /> : null /* none at all, also none that `where` hides */}
          <Tiny label={tw("Done editing column")} icon="check" onPress={() => doneEditing(col.name)} />
        </View>
      </View>
    );
    return (
      <Pressable role={editable ? "button" : undefined} disabled={!editable} aria-label={editable ? tw("Edit column {name}", { name: col.name }) : undefined} onPress={() => (void (typed.current = {}), setEditing(col.name))} style={{ minHeight: editable ? theme.minTarget : undefined, flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text role="heading" style={{ color: c.text, fontWeight: "700", fontSize: theme.size.md, flex: 1 }}>{col.name}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>{full ? glyph("alert-outline", 14, c.danger) : null}<Text style={{ color: full ? c.danger : c.muted, fontWeight: full ? "700" : "400", fontSize: theme.size.sm }}>{n}{wip}</Text></View>
        {editable ? glyph("dots-horizontal", 18, c.muted) : null}
      </Pressable>
    );
  };

  const dragged = drag && cards.find((k) => k.id === drag.id);
  return (
    <View ref={(r) => void refs.current.set("root", r as unknown as Measurable)} {...pan} style={[{ position: "relative" }, node.style]} {...node.a11y}>
      <ScrollView horizontal scrollEnabled={!drag} contentContainerStyle={{ gap: 10, paddingBottom: 4, alignItems: "flex-start" }}>
        {cols.map((col) => {
          const list = (laid.get(col.name) ?? []).filter(inScope), shown = list.filter(found);
          return (
            <View key={col.name} ref={(r) => void refs.current.set(`col:${col.name}`, r as unknown as Measurable)} style={{ width: W, backgroundColor: c.raised, borderRadius: theme.radius, padding: 10, gap: 8 }}>
              {header(col, list.length)}
              {shown.map((k) => cardView(k, col))}
              {!shown.length ? <Text style={{ color: c.muted, fontSize: theme.size.sm, paddingVertical: 8, textAlign: "center" }}>{q && list.length ? tw("No match") : tw("Drop cards here")}</Text> : null}
              {def.add ? <Pressable role="button" aria-label={tw("Add a card to {name}", { name: col.name })} style={{ paddingVertical: 4 }}
                onPress={() => { if (def.addTo) node.write(def.addTo, Array.isArray(node.resolve(def.addTo)) ? [col.name] : col.name); node.dispatch(def.add); }}>
                <Text style={{ color: c.accent, fontWeight: "600" }}>{tw("+ Add a card")}</Text></Pressable> : null}
            </View>
          );
        })}
        {editable ? (
          <View style={{ width: W, backgroundColor: c.raised, borderRadius: theme.radius, padding: 10, gap: 6 }}>
            <TextInput value={adding} onChangeText={setAdding} placeholder={tw("+ Add a column")} aria-label={tw("New column name")} style={[input, { minHeight: theme.minTarget }]}
              onSubmitEditing={() => (putCols(addColumn(allCols, adding, s.board)), setAdding(""))} />
          </View>
        ) : null}
      </ScrollView>
      {dragged ? (
        <View pointerEvents="none" style={{ position: "absolute", left: drag.x - origin.x - W / 2, top: drag.y - origin.y - 20, width: W - 20, backgroundColor: c.surface, borderRadius: theme.round.md, padding: 10, borderWidth: 2, borderColor: c.accent, transform: [{ rotate: "2deg" }] }}>
          <Text style={{ color: c.text, fontWeight: "600" }}>{String(dragged[titleKey] ?? "")}</Text>
        </View>
      ) : null}
    </View>
  );
};
