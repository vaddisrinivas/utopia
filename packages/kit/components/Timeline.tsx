// timeline-edit: TimeGrid with `layout: "timeline"`: days across, each dated item a bar from its start day to its end day, stacked in lanes where they share days (a roadmap, a Gantt chart, trip legs).
// Drag a bar to move it, drag its left or right edge to change its first or last day (a mouse at once; long-press first on a touch screen), snapped to whole days. Alt+arrows move a focused bar a day,
// Alt+Shift+arrows move its end; screen readers get "a day earlier / later / shorter / longer" actions. `onMove` runs after {id, key, date, end, days} is written to `moved`.
// Props: data, date (first day shown), days (default 14, up to 90), dateKey, endKey (default end), titleKey, colorKey, action (a tap, in the item's scope), onMove + moved.
import { useRef, useState } from "react";
import { localDay } from "@utopia/util/date";
import { Platform, Pressable, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";
import { addDays, between, drag as dragged, isDay, packLanes, span } from "@utopia/blocks/timeline";
import type { ComponentRenderer, NodeApi } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { locale, w as tw } from "@utopia/core/host";

const c = theme.color, web = Platform.OS === "web", BAR = 28, EDGE = 10, LANE = Math.max(BAR + 4, theme.minTarget);
type Row = Record<string, unknown>;
type How = "move" | "start" | "end";
type Drag = { key: string; how: How; dx: number };
const hue = (v: unknown) => { let h = 0; for (const ch of String(v ?? "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return c.series[h % c.series.length]; };
const short = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(locale(), { month: "short", day: "numeric" });

/** `room`: px free left and right of the bar in its lane, for the part that takes the finger. */
type Bar = { r: Row; index: number; start: string; end: string; at: [number, number] };
type Ctx = { node: NodeApi; def: Row; first: string; n: number; colW: number; tk: string; ck: string; write: (b: Bar, how: How, by: number) => void; drag: Drag | null; setDrag: (d: Drag | null) => void };

/** One bar: tap, drag to move (long-press first on a phone), drag an edge to resize, Alt+arrows. */
function BarView({ ctx, b, lane, room }: { ctx: Ctx; b: Bar; lane: number; room: [number, number] }) {
  const { node, def, first, n, colW, drag, setDrag, write } = ctx, armed = useRef(web), at = useRef({ x: 0, y: 0 }); // armed: by a long press on a phone
  const key = String(b.r.key ?? b.r.id ?? b.index), mine = drag?.key === key ? drag : null, to = mine ? dragged(b.start, b.end, mine.how, Math.round(mine.dx / colW)) : null;
  const [s, e] = to ? span(first, to.start, to.end) : b.at, left = Math.max(0, s) * colW, right = Math.min(n, e + 1) * colW, title = node.string(b.r[ctx.tk]), color = hue(b.r[ctx.ck]);
  const name = `${title}, ${tw("{from} to {to}", { from: short(b.start), to: short(b.end) })}`;
  const wide = Math.max(colW * 0.6, right - left), more = Math.max(0, theme.minTarget - wide), after = Math.min(more, room[1]), before = Math.min(more - after, room[0]), inset = (LANE - BAR) / 2;
  const off = (ev: GestureResponderEvent) => ({ dx: ev.nativeEvent.pageX - at.current.x });
  /* eslint-disable react-hooks/refs -- responder callbacks, run when touches arrive, not during render (spread props hide that from the compiler) */
  const pan = (how: How) => ({
    onStartShouldSetResponderCapture: (ev: GestureResponderEvent) => ((at.current = { x: ev.nativeEvent.pageX, y: ev.nativeEvent.pageY }), false),
    onStartShouldSetResponder: () => how !== "move",
    onMoveShouldSetResponderCapture: (ev: GestureResponderEvent) => (how !== "move" || armed.current) && Math.abs(off(ev).dx) > 3,
    onResponderTerminationRequest: () => false,
    onResponderMove: (ev: GestureResponderEvent) => setDrag({ key, how, dx: off(ev).dx }),
    onResponderRelease: (ev: GestureResponderEvent) => { setDrag(null); armed.current = web; write(b, how, Math.round(off(ev).dx / colW)); },
    onResponderTerminate: () => { setDrag(null); armed.current = web; },
  });
  /* eslint-enable react-hooks/refs */
  return (
    <View {...pan("move")} style={{ position: "absolute", top: lane * LANE, left: left - before, width: wide + before + after, height: LANE, zIndex: mine ? 5 : 1, opacity: mine ? 0.85 : 1 }}>
      <Pressable role="button" aria-label={name} onPress={() => def.action && node.dispatch(def.action, { path: def.data, index: b.index })} onLongPress={() => { armed.current = true; }} delayLongPress={250}
        onKeyDown={(ev: { nativeEvent: { key: string; altKey: boolean; shiftKey: boolean }; preventDefault(): void }) => { const { key: kk, altKey, shiftKey } = ev.nativeEvent, by = kk === "ArrowLeft" ? -1 : kk === "ArrowRight" ? 1 : 0; if (altKey && by) { ev.preventDefault(); write(b, shiftKey ? "end" : "move", by); } }} // Alt+arrows: the keyboard's way to drag
        accessibilityActions={[{ name: "earlier", label: tw("A day earlier") }, { name: "later", label: tw("A day later") }, { name: "shorter", label: tw("A day shorter") }, { name: "longer", label: tw("A day longer") }]}
        onAccessibilityAction={(ev) => ({ earlier: () => write(b, "move", -1), later: () => write(b, "move", 1), shorter: () => write(b, "end", -1), longer: () => write(b, "end", 1) })[ev.nativeEvent.actionName as "earlier"]?.()}
        style={{ flex: 1, paddingLeft: before, paddingRight: after, paddingVertical: inset }}>
        <View style={{ flex: 1, borderRadius: theme.round.sm, backgroundColor: `${color}33`, borderLeftWidth: 3, borderLeftColor: color, paddingHorizontal: theme.space(1.5), justifyContent: "center", overflow: "hidden" }}>
          <Text numberOfLines={1} style={{ color: c.text, fontSize: theme.size.sm, fontWeight: "600" }}>{title}</Text>
        </View>
      </Pressable>
      <View {...pan("start")} aria-hidden style={{ position: "absolute", left: before, top: inset, bottom: inset, width: EDGE, cursor: "ew-resize" } as object} />
      <View {...pan("end")} aria-hidden style={{ position: "absolute", right: after, top: inset, bottom: inset, width: EDGE, cursor: "ew-resize" } as object} />
    </View>
  );
}

export const Timeline: ComponentRenderer = ({ def, node }) => {
  const [width, setWidth] = useState(320), [drag, setDrag] = useState<Drag | null>(null);
  const n = Math.max(2, Math.min(90, Math.round(node.number(def.days) ?? 14))), colW = width / n, k = (name: string, d: string) => String(def[name] ?? d), dk = k("dateKey", "date"), ek = k("endKey", "end");
  const first = isDay(node.string(def.date)) ? node.string(def.date).slice(0, 10) : localDay(), days = Array.from({ length: n }, (_, i) => addDays(first, i)), today = localDay();
  const data = node.resolve(def.data), rows = (Array.isArray(data) ? data : []) as Row[];
  const bars: Bar[] = rows.flatMap((r, index) => (isDay(r[dk]) ? [{ r, index, start: String(r[dk]).slice(0, 10), end: isDay(r[ek]) && String(r[ek]).slice(0, 10) > String(r[dk]).slice(0, 10) ? String(r[ek]).slice(0, 10) : String(r[dk]).slice(0, 10) }] : []))
    .map((b) => ({ ...b, at: span(first, b.start, b.end) })).filter((b) => b.at[1] >= 0 && b.at[0] < n);
  const lane = packLanes(bars.map((b) => b.at)), lanes = Math.max(1, ...lane.map((l) => l + 1));
  const room = (i: number): [number, number] => { // half the way to the next bar in the lane, or all of it to the edge
    const [s, e] = bars[i].at, near = bars.filter((_, j) => j !== i && lane[j] === lane[i]).map((b) => b.at), left = Math.max(-1, ...near.filter((a) => a[1] < s).map((a) => a[1])), right = Math.min(n, ...near.filter((a) => a[0] > e).map((a) => a[0]));
    return [Math.max(0, s - left - 1) * colW * (left < 0 ? 1 : 0.5), Math.max(0, right - e - 1) * colW * (right >= n ? 1 : 0.5)];
  };
  const write = (b: Bar, how: How, by: number) => {
    if (!by) return;
    const to = dragged(b.start, b.end, how, by);
    if (to.start === b.start && to.end === b.end) return;
    node.write(def.moved, { id: b.r.id ?? "", key: b.r.key ?? b.r.id ?? "", date: to.start, end: to.end, days: between(to.start, to.end) + 1 });
    if (def.onMove) node.dispatch(def.onMove);
  };
  const ctx: Ctx = { node, def, first, n, colW, tk: k("titleKey", "title"), ck: k("colorKey", "kind"), write, drag, setDrag };

  return (
    <View onLayout={(e: LayoutChangeEvent) => e.nativeEvent.layout.width > 0 && setWidth(e.nativeEvent.layout.width)} style={[{ gap: theme.space(1) }, node.style]} role="group" {...node.a11y}>
      <View style={{ flexDirection: "row" }}>
        {days.map((d, i) => {
          const dt = new Date(`${d}T12:00`), month = d.endsWith("-01") || (i === 0 && !days.slice(1, Math.ceil(36 / colW)).some((x) => x.endsWith("-01"))), wide = colW >= 28;
          return (
            <View key={d} style={{ width: colW, alignItems: "center", borderLeftWidth: 1, borderLeftColor: c.border, paddingVertical: theme.space(1) }} aria-label={dt.toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" })}>
              {month ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: theme.size.xs, fontWeight: "700", ...(!wide && { width: 34, maxWidth: 34, textAlign: i ? "center" as const : "left" as const, ...(i === 0 && { alignSelf: "flex-start" as const }) }) }}>{dt.toLocaleDateString(locale(), { month: "short" })}</Text> : <Text style={{ fontSize: theme.size.xs }}> </Text>}
              <Text style={{ color: d === today ? c.accent : c.muted, fontSize: theme.size.sm, fontWeight: d === today ? "700" : "500" }}>{wide ? dt.toLocaleDateString(locale(), { weekday: "narrow" }) + dt.getDate() : i % Math.ceil(18 / colW) ? " " : dt.getDate()}</Text>
            </View>
          );
        })}
      </View>
      <View style={{ height: lanes * LANE }}>
        {days.map((d, i) => <View key={d} pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: i * colW, width: colW, borderLeftWidth: 1, borderLeftColor: c.border, backgroundColor: d === today ? c.raised : "transparent" }} />)}
        {bars.map((b, i) => <BarView key={String(b.r.key ?? b.r.id ?? b.index)} ctx={ctx} b={b} lane={lane[i]} room={room(i)} />)}
      </View>
      {!bars.length && <Text style={{ color: c.muted, fontSize: theme.size.md }}>{tw("Nothing scheduled in these days")}</Text>}
    </View>
  );
};
