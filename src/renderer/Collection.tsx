// One collection (ADR 0040): a List with `item` shows a set of things you own or act on the same way everywhere. Wide: a table (sortable meta columns,
// a checkbox column, the primary action and a "⋯" menu at the row's end, right-click for the menu). Phone: rows (tap = the primary action, long press =
// the menu, swipe left / right = the first / second action); "Select" in the menu shows checkboxes, and a bar at the bottom holds the bulk actions.
// Nothing scrolls sideways. Apps declare fields and actions; this decides the layout.
import { useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { isTV } from "../utopia/tv";
import type { NodeApi } from "./Surface";
import { Btn, Icon, Menu, held, type MenuItem } from "./ui";
import { glyph } from "./kit";
import { theme } from "./theme";
import { useWindowClass } from "./layout";
import { w } from "../shell/strings/localize";

const { color: c, size: t, space: s, fontFamily: f, round: r } = theme;
type Act = { label?: unknown; icon?: string; danger?: boolean; action?: unknown; visible?: unknown; a11y?: unknown }; // `visible`: who sees it, read in the item's scope; `a11y`: the button's screen reader name, when the label alone isn't enough ("Edit campaign")
type Meta = string | { field: string; label?: unknown };
type Item = { title?: string; sub?: string; icon?: string; color?: string; meta?: Meta[]; view?: string }; // `view`: a component shown as the item (its own texts and controls), instead of fields
export type CollectionDef = { children?: unknown; item: Item; primary?: Act; actions?: Act[]; select?: unknown; bulk?: Act[]; sort?: string[]; tap?: boolean }; // tap: false when the item holds its own controls

/** desktop: a table; tablet: rows with buttons at the end; phone: rows you tap, hold or swipe; tv: rows you reach with the arrows; watch: one line each, tap or hold. */
export type Mode = "desktop" | "tablet" | "phone" | "tv" | "watch";
export function useMode(): Mode {
  const cls = useWindowClass(), width = useWindowDimensions().width;
  return isTV() ? "tv" : width <= 320 ? "watch" : cls === "compact" ? "phone" : cls === "medium" ? "tablet" : "desktop";
}
const field = (m: Meta) => (typeof m === "string" ? m : m.field);
const text = (v: unknown) => (v === undefined || v === null ? "" : Array.isArray(v) ? v.join(", ") : String(v)), named = (row: Record<string, unknown>, k?: string) => text(row[k ?? "name"]) || text(Object.entries(row).find(([f, v]) => f !== "id" && typeof v === "string" && v.trim())?.[1]); // what a screen reader calls the item: its title, else its first text

export function Collection({ def: given, node }: { def: CollectionDef; node: NodeApi }) {
  const main = given.primary ?? (given.actions?.length === 1 ? given.actions[0] : undefined), others = (given.actions ?? []).filter((a) => a !== main); // a lone action is the main one: tap on a phone, the button on a desktop
  const def = { ...given, primary: main?.danger ? undefined : main, actions: main?.danger ? [main, ...others] : others }; // a destructive one is never the row's tap: it waits in the menu, which asks first
  const mode = useMode(), wide = mode === "desktop", path = (def.children as { path?: string } | undefined)?.path ?? "";
  const raw = node.resolve({ "@path": path }), rows = (Array.isArray(raw) ? raw : []) as Record<string, unknown>[], picked = (() => { const v = node.resolve(def.select); return Array.isArray(v) ? v.map(String) : []; })(), canPick = def.select !== undefined;
  const [picking, setPicking] = useState(false), [menu, setMenu] = useState<number | null>(null), [by, setBy] = useState<{ k: string; up: boolean } | null>(null);
  const it = def.item, ref = (i?: number) => (i === undefined ? undefined : { path: { "@path": path }, index: i }), label = (a?: Act, i?: number) => node.string(a?.label, ref(i)); // labels and conditions are read in the item's scope (Pin / Unpin)
  const shown = (a?: Act, i?: number): a is Act => !!a && (a.visible === undefined || node.bool(a.visible, ref(i))), prim = (i: number) => (shown(def.primary, i) ? def.primary : undefined), acts = (i: number) => (def.actions ?? []).filter((a) => shown(a, i)), nm = (a: Act, i: number, dflt: string) => (a.a11y === undefined ? dflt : node.string(a.a11y, ref(i)) || dflt); // the name a screen reader gets
  // phone and tablet swipe; a watch's swipe is "back" and a TV has none. Tablet and TV show the primary action and "⋯" as buttons (pointer, focus); phone and watch use the row
  const swipes = mode === "phone" || mode === "tablet", buttons = mode === "tablet" || mode === "tv", meta = it.view ? [] : (it.meta ?? []).filter((m) => rows.some((row) => text(row[field(m)]))); // a column nobody fills isn't shown
  const views = it.view ? node.children({ componentId: it.view, path }) : [], tap = def.tap !== false, id = (row: Record<string, unknown>, i: number) => String(row.id ?? i), order = rows.map((row, i) => ({ row, i }));
  const run = (a: Act | undefined, i?: number) => a?.action && node.dispatch(a.action, ref(i)), pick = (k: string) => node.write(def.select, picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
  const num = (v: string) => (/^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(v) ? +v : NaN); // 10.25 before 10.5: values that are whole numbers compare as numbers
  if (by) order.sort((a, b) => { const x = text(a.row[by.k]), y = text(b.row[by.k]); return (num(x) - num(y) || x.localeCompare(y, undefined, { numeric: true })) * (by.up ? 1 : -1); });
  const items = (i: number): MenuItem[] => [
    ...acts(i).map((a) => ({ label: label(a, i), a11y: nm(a, i, label(a, i)), icon: a.icon, danger: a.danger, onPress: () => run(a, i), ask: a.danger ? { title: w("{action}?", { action: label(a, i) }), yes: label(a, i) } : undefined }) as MenuItem),
    ...(canPick ? [{ label: w("Select"), icon: "check-box", onPress: () => (setPicking(true), pick(id(rows[i], i))) }] : []),
  ];
  const showPick = canPick && (wide || picking || picked.length > 0);
  const box = (k: string, name: string) => (
    <Pressable role="checkbox" aria-checked={picked.includes(k)} accessibilityLabel={w("Select {name}", { name })} onPress={() => pick(k)} hitSlop={8} style={{ padding: s(1) }}>
      {glyph(picked.includes(k) ? "check-box" : "check-box-outline-blank", 22, picked.includes(k) ? c.accent : c.muted)}
    </Pressable>
  );
  const head = (row: Record<string, unknown>, i: number) => it.view ? <View style={{ flex: 1, minWidth: 0 }}>{views[i]}</View> : (
    <>
      {it.icon ? <Icon icon={text(row[it.icon])} color={it.color ? text(row[it.color]) : undefined} size={40} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: c.text, fontFamily: f, fontSize: t.md, fontWeight: "600" }}>{text(row[it.title ?? "name"])}</Text>
        {mode !== "watch" && it.sub && text(row[it.sub]) ? <Text numberOfLines={wide ? 1 : 2} style={{ color: c.muted, fontFamily: f, fontSize: t.sm }}>{text(row[it.sub])}</Text> : null}
        {!wide && mode !== "watch" && meta.length ? <Text numberOfLines={1} style={{ color: c.muted, fontFamily: f, fontSize: t.xs }}>{meta.map((m) => text(row[field(m)])).filter(Boolean).join(" · ")}</Text> : null}
      </View>
    </>
  );
  const line = (k: string) => ({ flexDirection: "row" as const, alignItems: "center" as const, gap: s(3), paddingVertical: s(2), borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: picked.includes(k) ? c.raised : c.bg });
  const menus = rows.some((_, i) => items(i).length > 0), MORE = 22 + s(1) * 2; // the ⋯ column is as wide in every row (and under a spacer in the header), so the headings line up
  const more = (i: number, name: string) => (items(i).length ? <Pressable role="button" accessibilityLabel={w("More for {name}", { name })} onPress={() => setMenu(i)} hitSlop={8} style={{ padding: s(1) }}>{glyph("more-horiz", 22, c.muted)}</Pressable> : null);

  const bar = picked.length > 0 && (def.bulk?.length ?? 0) > 0 && (
    <View role="toolbar" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: s(2), padding: s(2), borderRadius: r.md, backgroundColor: c.raised }}>
      <Text style={{ color: c.text, fontFamily: f, fontSize: t.sm, flex: 1 }}>{w("{n} picked", { n: picked.length })}</Text>
      {def.bulk!.filter((a) => shown(a)).map((a, k) => <Btn key={k} small label={label(a)} kind={a.danger ? "danger" : "default"} onPress={() => run(a)} />)}
      <Btn small kind="ghost" label={w("Cancel")} onPress={() => (node.write(def.select, []), setPicking(false))} />
    </View>
  );

  const body = wide ? (
    <View role="table" style={{ borderWidth: 1, borderColor: c.border, borderRadius: r.md, overflow: "hidden" }}>
      <View role="row" style={{ flexDirection: "row", alignItems: "center", gap: s(3), paddingHorizontal: s(3), paddingVertical: s(2), backgroundColor: c.surface }}>
        {showPick ? <View role="columnheader"><Pressable role="checkbox" aria-checked={picked.length > 0 && picked.length === rows.length} accessibilityLabel={w("Select all")} onPress={() => node.write(def.select, picked.length === rows.length ? [] : rows.map(id))} style={{ padding: s(1) }}>{glyph(picked.length && picked.length === rows.length ? "check-box" : "check-box-outline-blank", 22, c.muted)}</Pressable></View> : null}
        {[it.title ?? "name", ...meta.map(field)].map((k, n) => {
          const m = n ? meta[n - 1] : undefined, name = n === 0 ? w("Name") : typeof m === "object" && m.label !== undefined ? node.string(m.label) : ""; // a field's own name is no heading: an unlabelled column has none
          if (!name) return <View key={k} aria-hidden style={{ flex: 1, minWidth: 80 }} />;
          return (
            <Pressable key={k} role="columnheader" aria-sort={by?.k === k ? (by.up ? "ascending" : "descending") : "none"} onPress={() => setBy(by?.k === k ? { k, up: !by.up } : { k, up: true })} style={n === 0 ? { flex: 2, minWidth: 0 } : { flex: 1, minWidth: 80 }}>
              <Text style={{ color: c.muted, fontFamily: f, fontSize: t.xs, fontWeight: "600" }}>{name}{by?.k === k ? (by.up ? " ↑" : " ↓") : ""}</Text>
            </Pressable>
          );
        })}
        {def.primary ? <View aria-hidden style={{ width: 120 }} /> : null}
        {menus ? <View aria-hidden style={{ width: MORE }} /> : null}
      </View>
      {order.map(({ row, i }) => {
        const k = id(row, i), name = named(row, it.title);
        return (
          <View key={k} role="row" {...held(items(i).length ? () => setMenu(i) : undefined)} style={{ flexDirection: "row", alignItems: "center", gap: s(3), paddingHorizontal: s(3), paddingVertical: s(2), borderTopWidth: 1, borderTopColor: c.border, backgroundColor: picked.includes(k) ? c.raised : "transparent" }}>
            {showPick ? <View role="cell">{box(k, name)}</View> : null}
            <View role="cell" style={{ flex: 2, flexDirection: "row", alignItems: "center", gap: s(3), minWidth: 0 }}>{head(row, i)}</View>
            {meta.map((m) => <Text key={field(m)} role="cell" numberOfLines={2} style={{ flex: 1, minWidth: 80, color: c.muted, fontFamily: f, fontSize: t.sm }}>{text(row[field(m)])}</Text>)}
            {def.primary ? <View role="cell" style={{ width: 120, alignItems: "flex-end" }}>{prim(i) ? <Btn small kind="primary" label={label(def.primary, i)} a11y={nm(def.primary, i, `${label(def.primary, i)} ${name}`)} onPress={() => run(def.primary, i)} /> : null}</View> : null}
            {menus ? <View role="cell" style={{ width: MORE, alignItems: "center" }}>{more(i, name)}</View> : null}
          </View>
        );
      })}
    </View>
  ) : (
    <View style={{ gap: 0 }}>
      {order.map(({ row, i }) => <Swipe key={id(row, i)} left={swipes ? acts(i)[0] : undefined} right={swipes ? acts(i)[1] : undefined} label={(a) => label(a, i)} onSwipe={(a) => (a.danger ? setMenu(i) : run(a, i))}>
        {tap && !buttons ? ( // the row is the main action; ⋯ beside it keeps the others in reach without a long press (screen readers, keyboards)
          <View style={[line(id(row, i)), { paddingVertical: 0 }]}><Pressable
            role="button"
            accessibilityLabel={it.view ? undefined : text(row[it.title ?? "name"])}
            onPress={() => (showPick ? pick(id(row, i)) : prim(i) ? run(def.primary, i) : items(i).length ? setMenu(i) : undefined)}
            {...held(items(i).length ? () => setMenu(i) : undefined)}
            style={({ pressed }: { pressed: boolean }) => [line(id(row, i)), { flex: 1, borderBottomWidth: 0, backgroundColor: "transparent", opacity: pressed ? 0.7 : 1 }]}
          >
            {showPick ? glyph(picked.includes(id(row, i)) ? "check-box" : "check-box-outline-blank", 22, picked.includes(id(row, i)) ? c.accent : c.muted) : null}
            {head(row, i)}
            {!showPick && prim(i) ? <Text style={{ color: c.accent, fontFamily: f, fontSize: t.sm, fontWeight: "600" }}>{label(def.primary, i)}</Text> : null}
          </Pressable>{showPick ? null : more(i, named(row, it.title))}</View>
        ) : ( // the item holds its own controls: a button can't sit in a button, so the row isn't one; the primary action and the menu sit at its end
          <View {...held(items(i).length ? () => setMenu(i) : undefined)} style={line(id(row, i))}>
            {showPick ? box(id(row, i), named(row, it.title)) : null}
            {head(row, i)}
            {prim(i) ? <Btn small kind="primary" label={label(def.primary, i)} a11y={nm(def.primary!, i, label(def.primary, i))} onPress={() => run(def.primary, i)} /> : null}
            {more(i, named(row, it.title))}
          </View>
        )}
      </Swipe>)}
    </View>
  );

  return (
    <View style={[{ gap: s(2) }, node.style]} {...node.a11y}>
      {bar}
      {body}
      <Menu open={menu !== null} onClose={() => setMenu(null)} title={menu === null ? undefined : text(rows[menu]?.[it.title ?? "name"])} items={menu === null ? [] : items(menu)} />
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
