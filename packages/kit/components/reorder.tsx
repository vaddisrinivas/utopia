// drag-reorder: a vertical List with `drag` (true, or {group: "field", list: "/path"}) lets a row be dragged to a new place, or into another group of a grouped list (the row takes that group's value).
// A handle at the row's start drags at once; a long press anywhere on the row does too (touch). The keyboard and screen readers have Alt+Arrow (or the arrows on the handle) and
// "Move up" / "Move down" actions. The new order is written back to the list the rows come from (or, when they are a filtered or sorted view, to `list`, the stored list, found by `id`), and "Undo" puts the old one back.
import { useContext, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { moveRow, slotAt, unmove } from "@utopia/blocks/reorder";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { dragProps } from "@utopia/core/dnd";
import { glyph } from "@utopia/ui/glyph";
import { WidgetHost } from "@utopia/core/embed";
import { theme } from "@utopia/theme/theme";
import { w as tw } from "@utopia/core/host";

const c = theme.color;
type Rect = { y: number; h: number };
type Measurable = { measureInWindow(cb: (x: number, y: number, w: number, h: number) => void): void; focus?: () => void };
type Touch = { nativeEvent: { pageY: number } };
type Key = { nativeEvent: { key: string; altKey?: boolean }; preventDefault?: () => void };
const nameOf = (row: unknown) => { const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>; return String(r.title ?? r.name ?? Object.entries(r).find(([k, v]) => !/(^id|Id)$/.test(k) && typeof v === "string" && v.trim())?.[1] ?? ""); }; // error-ok: picks a row's name; no error is caught or folded

const NONE: unknown[] = [];
const WEB = typeof document !== "undefined";
export const Reorder: ComponentRenderer = ({ def, node }) => {
  const path = (def.children as { path?: string } | undefined)?.path ?? "", raw = path ? node.resolve({ "@path": path }) : [], shown = Array.isArray(raw) ? raw : NONE;
  const opt = (k: string) => (def.drag && typeof def.drag === "object" && typeof (def.drag as Record<string, unknown>)[k] === "string" ? (def.drag as Record<string, string>)[k] : undefined), group = opt("group"), home = opt("list");
  const host = useContext(WidgetHost), collection = opt("collection"), remove = opt("remove"); // `collection`: rows can also be dragged to another app (dnd.tsx); `remove`: this app's action that deletes a row once another app took it
  const bind = { "@path": home ?? path }, held = home ? node.resolve(bind) : shown, list = Array.isArray(held) ? held : NONE; // `list`: the stored list, when the rows shown are a view of it
  const at = (i: number) => (home ? list.findIndex((x) => (x as { id?: unknown })?.id === (shown[i] as { id?: unknown })?.id) : i); // a shown row's place in the stored list
  const kids = node.children(def.children), [drag, setDrag] = useState<{ i: number; y0: number; y: number } | null>(null), [undo, setUndo] = useState<{ prev: unknown[]; from: number; name: string } | null>(null);
  const live = useRef<{ i: number; moved: boolean } | null>(null), refs = useRef(new Map<number | string, Measurable | null>()), pending = useRef<number | null>(null), [geo, setGeo] = useState<{ root: number; rows: Rect[] }>({ root: 0, rows: [] }); // geo: where the rows are on screen, measured when one is lifted
  /** Row `i` shown to `slot` (a place among the shown rows), taking the group of shown row `over`. */
  const go = (i: number, slot: number, over: number, focus: number) => {
    const from = at(i), to = slot < shown.length ? at(slot) : at(shown.length - 1) + 1, next = from < 0 || to < 0 ? null : moveRow(list, from, to, group, at(over));
    if (!next) return;
    setUndo({ prev: list, from, name: nameOf(shown[i]) }); pending.current = focus; node.write(bind, next);
  };
  useEffect(() => { if (pending.current === null) return; refs.current.get(`h${pending.current}`)?.focus?.(); pending.current = null; }, [shown]); // the handle stays with its row
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);

  const measure = () => { // the platform answers a moment later, one call per view
    const rows: Rect[] = [];
    let root = 0, left = shown.length + 1;
    const done = () => { if (--left === 0) setGeo({ root, rows }); };
    refs.current.get("root")?.measureInWindow((_x, y) => { root = y; done(); });
    shown.forEach((_, i) => refs.current.get(i)?.measureInWindow((_x, y, _w, h) => { rows[i] = { y, h }; done(); }));
  };
  const rows = geo.rows, mids = rows.map((r) => r.y + r.h / 2);
  const target = (y: number) => { // the slot under the pointer, and the row it is over
    const slot = slotAt(mids, y), over = Math.max(0, Math.min(shown.length - 1, rows.findIndex((r) => y >= r.y && y < r.y + r.h) < 0 ? slot - (slot > 0 && slot >= shown.length ? 1 : 0) : rows.findIndex((r) => y >= r.y && y < r.y + r.h)));
    return { slot, over };
  };
  const lift = (i: number, y: number) => (measure(), (live.current = { i, moved: false }), setDrag({ i, y0: y, y }));
  const letGo = () => setTimeout(() => { if (live.current && !live.current.moved) { live.current = null; setDrag(null); } }, 60); // pressed, never dragged: a tap
  const drop = (y: number) => {
    const d = live.current;
    live.current = null;
    setDrag(null);
    if (!d || !rows.length) return;
    const t = target(y);
    go(d.i, t.slot, t.over, t.slot > d.i ? t.slot - 1 : t.slot);
  };
  const pan = { // the list takes the touch from a held row, follows it and drops where it lets go
    onMoveShouldSetResponderCapture: () => !!live.current,
    onResponderGrant: () => void (live.current && (live.current.moved = true)),
    onResponderTerminationRequest: () => false,
    onResponderMove: (e: Touch) => setDrag((d) => (d ? { ...d, y: e.nativeEvent.pageY } : d)),
    onResponderRelease: (e: Touch) => drop(e.nativeEvent.pageY),
    onResponderTerminate: () => ((live.current = null), setDrag(null)),
  };
  const by = (i: number, d: -1 | 1) => i + d >= 0 && i + d < shown.length && go(i, d > 0 ? i + 2 : i - 1, i + d, i + d);
  const keyed = (i: number, alt: boolean) => (e: Key) => { const k = e.nativeEvent.key; if ((alt ? !e.nativeEvent.altKey : false) || (k !== "ArrowUp" && k !== "ArrowDown")) return; e.preventDefault?.(); by(i, k === "ArrowUp" ? -1 : 1); };
  const over = drag ? target(drag.y) : null, slot = over ? over.slot : -1, grp = (i: number) => (group ? (shown[i] as Record<string, unknown> | undefined)?.[group] : 0);
  const shows = !!drag && !!over && (slot !== drag.i && slot !== drag.i + 1 || grp(over.over) !== grp(drag.i));
  const line = shows && rows.length ? (slot < rows.length ? rows[slot].y : rows[rows.length - 1].y + rows[rows.length - 1].h) - geo.root : null;

  return (
    <View ref={(r) => void refs.current.set("root", r as unknown as Measurable)} {...pan} style={[{ position: "relative", gap: theme.space(2) }, node.style]} {...node.a11y}>
      <View role="list" style={{ gap: theme.space(3) }}>
        {kids.map((k, i) => {
          if (path && (k as { key?: unknown } | null)?.key === "more") return k; // "500 / 1,234" under a long list (core/Surface.tsx): no row, so nothing to move
          const name = nameOf(shown[i]), mine = drag?.i === i;
          return (
            <View key={i} ref={(r) => void refs.current.set(i, r as unknown as Measurable)} role="listitem" {...(WEB && collection && host && shown[i] && typeof shown[i] === "object" ? dragProps({ app: host, collection, row: shown[i] as Record<string, unknown>, remove }) : {})} onKeyDown={keyed(i, true)} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), opacity: mine ? 0.6 : 1, zIndex: mine ? 2 : 0, transform: mine ? [{ translateY: drag.y - drag.y0 }] : undefined }}>
              <View ref={(r) => void refs.current.set(`h${i}`, r as unknown as Measurable)} role="button" accessible tabIndex={0} aria-label={tw("Reorder {name}", { name })} accessibilityHint={tw("Hold and drag, or use the arrow keys")}
                onStartShouldSetResponder={() => true} onResponderGrant={(e: Touch) => (lift(i, e.nativeEvent.pageY), void (live.current && (live.current.moved = true)))} onResponderTerminationRequest={() => false} // a handle drags at once, and keeps the touch
                onResponderMove={pan.onResponderMove} onResponderRelease={pan.onResponderRelease} onResponderTerminate={pan.onResponderTerminate} onKeyDown={keyed(i, false)}
                accessibilityActions={[{ name: "up", label: tw("Move up") }, { name: "down", label: tw("Move down") }]} onAccessibilityAction={(e) => by(i, e.nativeEvent.actionName === "up" ? -1 : 1)}
                style={{ minWidth: theme.minTarget, marginRight: -theme.space(2), minHeight: theme.minTarget, alignItems: "center", justifyContent: "center", cursor: "grab" } as object}>
                {glyph("drag-vertical", theme.icon.lg, c.muted)}
              </View>
              <Pressable onLongPress={(e: Touch) => lift(i, e.nativeEvent.pageY)} onPressOut={letGo} delayLongPress={250} accessible={false} style={{ flex: 1, minWidth: 0 }}>{k}</Pressable>
            </View>
          );
        })}
      </View>
      {line !== null ? <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: line - 1, height: 3, borderRadius: 2, backgroundColor: c.accent }} /> : null}
      {undo ? (
        <View role="status" style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2) }}>
          <Text style={{ color: c.muted, fontSize: theme.size.sm, flex: 1 }}>{tw("Moved {name}", { name: undo.name })}</Text>
          <Pressable role="button" onPress={() => { const back = unmove(list, undo.prev, undo.from, group); if (back) node.write(bind, back); setUndo(null); }} style={{ minHeight: theme.minTarget, justifyContent: "center", paddingHorizontal: theme.space(3) }}><Text style={{ color: c.accent, fontWeight: "700" }}>{tw("Undo")}</Text></Pressable>
        </View>
      ) : null}
    </View>
  );
};
