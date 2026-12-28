// TimeGrid: a day, a few days or a week as hours down and days across, any dated list as blocks (calendars, day plans,
// focus sessions, a gym's classes). Tap a block (`action`, in that item's scope), tap an empty hour (`onSlot` after writing
// {date, time} to `slot`), drag a block to move it or its bottom edge to change its length (`onMove` after writing
// {id, key, occ, date, time, mins} to `moved`). Long-press first on a touch screen; a mouse drags at once. Screen readers
// get "15 minutes earlier/later" and "next/previous day" actions on each block instead of a drag.
import { useRef, useState } from "react";
import { pad2, ymd, hhmm } from "@utopia/util/date";
import { Platform, Pressable, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";
import { instant, layoutDay, wall } from "@utopia/blocks/calendar";
import { Timeline } from "./Timeline";
import type { ComponentRenderer, NodeApi } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";

import { w as tw, locale } from "@utopia/core/host";
const c = theme.color, web = Platform.OS === "web";
type Row = Record<string, unknown>;
const addDays = (s: string, k: number) => { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y, m - 1, d + k)); };
const hue = (v: unknown) => { let h = 0; for (const ch of String(v ?? "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return c.series[h % c.series.length]; };
const label = (d: string, wide: boolean) => new Date(`${d}T12:00`).toLocaleDateString(locale(), wide ? { weekday: "short", day: "numeric" } : { weekday: "narrow", day: "numeric" });

type Drag = { key: string; mode: "move" | "size"; dx: number; dy: number };
type Ctx = { which: (title: string, date: string) => string; node: NodeApi; def: Row; H: number; snap: number; colW: number; drop: (r: Row, i: number, date: string, start: number, mins: number) => void };

/** One block: tap, long-press-then-drag to move, drag its foot to resize. */
function Block({ ctx, r, index, date, start, from, end, mins, col, cols, top, room, color, drag, setDrag }: { ctx: Ctx; r: Row; index: number; date: string; start: number; from: number; end: number; mins: number; col: number; cols: number; top: number; room: [number, number]; color: string; drag: Drag | null; setDrag: (d: Drag | null) => void }) {
  const { node, def, H, snap, colW } = ctx, key = String(r.key ?? r.id ?? index), armed = useRef(web), at = useRef({ x: 0, y: 0 }); // armed: by a long press on a phone
  const step = (px: number, per: number) => Math.round(px / per);
  const finish = (mode: Drag["mode"], dx: number, dy: number) => {
    const dm = step(dy, (H * snap) / 60) * snap, dd = mode === "move" ? step(dx, colW) : 0;
    setDrag(null);
    armed.current = web;
    if (!dm && !dd) return;
    if (mode === "move") ctx.drop(r, index, addDays(date, dd), Math.max(0, Math.min(24 * 60 - snap, start + dm)), mins);
    else ctx.drop(r, index, date, start, Math.max(snap, mins + dm));
  };
  // distances from where the finger (or mouse) first went down, not from when the drag was claimed, the same on every platform
  const off = (e: GestureResponderEvent) => ({ dx: e.nativeEvent.pageX - at.current.x, dy: e.nativeEvent.pageY - at.current.y });
  /* eslint-disable react-hooks/refs -- responder callbacks, run when touches arrive, not during render (spread props hide that from the compiler) */
  const pan = (mode: Drag["mode"]) => ({
    onStartShouldSetResponderCapture: (e: GestureResponderEvent) => ((at.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }), false),
    onStartShouldSetResponder: () => mode === "size",
    onMoveShouldSetResponderCapture: (e: GestureResponderEvent) => { const o = off(e); return (mode === "size" || armed.current) && Math.abs(o.dx) + Math.abs(o.dy) > 3; },
    onResponderTerminationRequest: () => false,
    onResponderMove: (e: GestureResponderEvent) => { const o = off(e); setDrag({ key, mode, dx: mode === "move" ? o.dx : 0, dy: o.dy }); },
    onResponderRelease: (e: GestureResponderEvent) => { const o = off(e); finish(mode, o.dx, o.dy); },
    onResponderTerminate: () => (setDrag(null), (armed.current = web)),
  });
  /* eslint-enable react-hooks/refs */
  const mine = drag?.key === key ? drag : null, h = Math.max(18, ((end - from) / 60) * H);
  const more = Math.max(0, theme.minTarget - h), after = Math.min(more, room[1]), before = Math.min(more - after, room[0]); // a short block takes a finger in the free time around it
  const title = node.string(r[String(def.titleKey ?? "title")]), day = ctx.which(title, date), time = `${hhmm(start)}–${hhmm(end)}`;
  const nudge = (dm: number, dd: number) => ctx.drop(r, index, addDays(date, dd), Math.max(0, Math.min(24 * 60 - snap, start + dm)), mins); // a move keeps the whole length, also the part the grid cuts off
  return (
    <View {...pan("move")} style={{ position: "absolute", top: top - before + (mine?.mode === "move" ? mine.dy : 0), left: `${(col / cols) * 100}%`, width: `${100 / cols}%`, height: h + before + after + (mine?.mode === "size" ? mine.dy : 0), zIndex: mine ? 5 : 1, transform: mine?.mode === "move" ? [{ translateX: mine.dx }] : undefined }}>
      <Pressable
        onPress={() => def.action && node.dispatch(def.action, { path: def.data, index })}
        onLongPress={() => { armed.current = true; }}
        delayLongPress={250}
        role="button"
        onKeyDown={(e: { nativeEvent: { key: string; altKey: boolean }; preventDefault(): void }) => { const k = e.nativeEvent.key, m = e.nativeEvent.altKey && ({ ArrowUp: [-snap, 0], ArrowDown: [snap, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, number[]>)[k]; if (m) { e.preventDefault(); nudge(m[0], m[1]); } }} // Alt+arrows: the keyboard's way to drag
        aria-label={`${title}${day}, ${time}`}
        accessibilityActions={[{ name: "earlier", label: tw("{snap} minutes earlier", { snap }) }, { name: "later", label: tw("{snap} minutes later", { snap }) }, { name: "prev", label: tw("Previous day") }, { name: "next", label: tw("Next day") }]}
        onAccessibilityAction={(e) => ({ earlier: () => nudge(-snap, 0), later: () => nudge(snap, 0), prev: () => nudge(0, -1), next: () => nudge(0, 1) })[e.nativeEvent.actionName as "earlier"]?.()}
        style={{ flex: 1, paddingHorizontal: 1, paddingTop: before + 1, paddingBottom: after + 1, opacity: mine ? 0.85 : 1 }}>
        <View style={{ flex: 1, borderRadius: 6, backgroundColor: `${color}33`, borderLeftWidth: 3, borderLeftColor: color, paddingHorizontal: 4, paddingVertical: h < 24 ? 0 : 2, overflow: "hidden", ...(h < 24 && { justifyContent: "center" as const }) }}>
        <Text numberOfLines={h > 34 ? 2 : 1} style={{ color: c.text, fontSize: h < 24 ? theme.size.xs : theme.size.sm, ...(h < 24 && { lineHeight: 14 }), fontWeight: "600" }}>{title}</Text>
        {h > 34 ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: theme.size.xs }}>{time}</Text> : null}
        </View>
      </Pressable>
      <View {...pan("size")} aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: after, height: 10, cursor: "ns-resize" } as object} />
    </View>
  );
}

/** Props: data (list), date (first day shown), value + onDay (tapping a day's name writes it there), days (1–7), zone2 (a second time zone's hours), startHour, endHour, hourHeight, snap (minutes), workStart/workEnd (hours; others shaded), dateKey, timeKey, minsKey, titleKey, colorKey, action, onSlot + slot, onMove + moved. */
const Hours: ComponentRenderer = ({ def, node }) => {
  const [w, setW] = useState(320), [drag, setDrag] = useState<Drag | null>(null);
  const n = Math.max(1, Math.min(7, Math.round(node.number(def.days) ?? 7))), H = node.number(def.hourHeight) ?? 44, snap = Math.max(5, node.number(def.snap) ?? 15);
  const h0 = Math.max(0, Math.min(23, node.number(def.startHour) ?? 6)), h1 = Math.max(h0 + 1, Math.min(24, node.number(def.endHour) ?? 24));
  const ws = node.number(def.workStart), we = node.number(def.workEnd);
  const first = (node.string(def.date) || ymd(new Date())).slice(0, 10), days = Array.from({ length: n }, (_, i) => addDays(first, i)), today = ymd(new Date());
  const k = (name: string, d: string) => String(def[name] ?? d), dk = k("dateKey", "date"), tk = k("timeKey", "time"), mk = k("minsKey", "mins"), ck = k("colorKey", "kind");
  const rows = (() => { const v = node.resolve(def.data); return Array.isArray(v) ? (v as Row[]) : []; })();
  const zone2 = node.string(def.zone2).trim(), gutter = zone2 ? 76 : 40, colW = (w - gutter) / n; // zone2: a second time zone's hours beside yours
  const there = (hr: number) => { try { return wall(instant(first, `${pad2(hr)}:00`), zone2).time; } catch { return ""; } };
  const titles = rows.filter((r) => days.includes(String(r[dk]).slice(0, 10))).map((r) => node.string(r[k("titleKey", "title")]));
  const which = (title: string, d: string) => (n > 1 && titles.filter((x) => x === title).length > 1 ? `, ${new Date(`${d}T12:00`).toLocaleDateString(locale(), { weekday: "long" })}` : ""); // the same event on several days: which one
  const ctx: Ctx = {
    which, node, def, H, snap, colW,
    drop: (r, _i, date, start, mins) => {
      node.write(def.moved, { id: r.id ?? "", key: r.key ?? r.id ?? "", occ: r.occ ?? r[dk] ?? "", date, time: hhmm(start), mins });
      if (def.onMove) node.dispatch(def.onMove);
    },
  };
  const slot = (date: string, e: GestureResponderEvent) => {
    if (!def.onSlot) return;
    // measured from the day's column: on the web from its box (a click's locationY isn't the column's), on a phone the touch's locationY (hour lines don't take touches)
    const box = web ? (e.currentTarget as unknown as { getBoundingClientRect?: () => { top: number } }).getBoundingClientRect?.() : undefined;
    const ne = e.nativeEvent as { locationY?: number; clientY?: number };
    const y = Math.max(0, Number(box && ne.clientY != null ? ne.clientY - box.top : ne.locationY) || 0), m = h0 * 60 + Math.floor(((y / H) * 60) / snap) * snap;
    node.write(def.slot, { date, time: hhmm(Math.max(0, Math.min(h1 * 60 - snap, m))) });
    node.dispatch(def.onSlot);
  };
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const indexed = rows.map((r, i) => ({ r, i }));
  return (
    <View onLayout={(e: LayoutChangeEvent) => e.nativeEvent.layout.width > 0 && setW(e.nativeEvent.layout.width)} style={[{ gap: 4 }, node.style]} {...node.a11y}>
      <View style={{ flexDirection: "row", paddingLeft: zone2 ? 0 : gutter }}>
        {zone2 ? <Text numberOfLines={1} style={{ width: gutter, color: c.muted, fontSize: theme.size.xs, alignSelf: "flex-end", paddingBottom: 4 }}>{zone2.split("/").pop()?.replace(/_/g, " ")} · {tw("here")}</Text> : null}
        {days.map((d) => (
          <Pressable key={d} style={{ width: colW, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center", paddingVertical: 4 }} role="button" aria-label={new Date(`${d}T12:00`).toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" })}
            onPress={() => (node.write(def.value, d), def.onDay && node.dispatch(def.onDay))}>
            <Text style={{ color: d === today ? c.accent : c.muted, fontSize: theme.size.sm, fontWeight: d === today ? "700" : "500" }}>{label(d, colW >= 60)}</Text>
          </Pressable>
        ))}
      </View>
      {indexed.some(({ r }) => days.includes(String(r[dk]).slice(0, 10)) && !String(r[tk] ?? "")) && (
        <View style={{ flexDirection: "row", paddingLeft: gutter }}>
          {days.map((d) => (
            <View key={d} style={{ width: colW }}>
              {indexed.filter(({ r }) => String(r[dk]).slice(0, 10) === d && !String(r[tk] ?? "")).map(({ r, i }) => (
                <Pressable key={String(r.key ?? r.id ?? i)} onPress={() => def.action && node.dispatch(def.action, { path: def.data, index: i })} role="button" aria-label={tw("{title}, all day", { title: node.string(r[k("titleKey", "title")]) + which(node.string(r[k("titleKey", "title")]), d) })}
                  style={{ minHeight: theme.minTarget, justifyContent: "center", paddingHorizontal: 1 }}>
                  <View style={{ backgroundColor: hue(r[ck]), borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 }}><Text numberOfLines={1} style={{ color: c.white, fontSize: theme.size.xs, fontWeight: "600" }}>{node.string(r[k("titleKey", "title")])}</Text></View>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: "row", height: (h1 - h0) * H }}>
        <View style={{ width: gutter }}>
          {Array.from({ length: h1 - h0 }, (_, i) => <Text key={i} style={{ position: "absolute", top: i * H - 6, right: 6, color: c.muted, fontSize: theme.size.xs }}>{i ? (zone2 ? `${there(h0 + i)}  ${pad2(h0 + i)}:00` : `${pad2(h0 + i)}:00`) : ""}</Text>)}
        </View>
        {days.map((d) => (
          <View key={d} style={{ width: colW }}>
            <Pressable onPress={(e) => slot(d, e)} aria-label={tw("Add on {d}", { d })}>
              {Array.from({ length: h1 - h0 }, (_, i) => {
                const hr = h0 + i, off = ws != null && we != null && (hr < ws || hr >= we);
                return <View key={i} pointerEvents="none" style={{ height: H, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: off ? c.raised : "transparent" }} />;
              })}
            </Pressable>
            <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: 1, backgroundColor: c.border }} />
            {layoutDay(indexed.filter(({ r }) => String(r[dk]).slice(0, 10) === d).map(({ r, i }) => ({ ...r, __i: i })), tk, mk).map((b, _, all) => {
              const px = (x: typeof b): [number, number] => { const y = ((Math.max(x.start, h0 * 60) - h0 * 60) / 60) * H; return [y, y + Math.max(18, ((x.end - Math.max(x.start, h0 * 60)) / 60) * H)]; };
              const [top, foot] = px(b), near = all.filter((x) => x !== b).map(px), over = Math.max(0, ...near.map((x) => x[1]).filter((y) => y <= top)), under = Math.min((h1 - h0) * H, ...near.map((x) => x[0]).filter((y) => y >= foot));
              const room: [number, number] = [Math.max(0, top - over) * (over ? 0.5 : 1), Math.max(0, under - foot) * (under < (h1 - h0) * H ? 0.5 : 1)];
              if (b.end <= h0 * 60 || b.start >= h1 * 60) return null;
              const r = b.item, i = Number(r.__i);
              return <Block key={String(r.key ?? r.id ?? i)} ctx={ctx} r={rows[i]} index={i} date={d} start={b.start} from={Math.max(b.start, h0 * 60)} end={Math.min(b.end, h1 * 60)} mins={Math.max(15, Number(r[mk]) || 60)} col={b.col} cols={b.cols} top={top} room={room} color={hue(r[ck])} drag={drag} setDrag={setDrag} />;
            })}
            {d === today && nowMin >= h0 * 60 && nowMin < h1 * 60 ? <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: ((nowMin - h0 * 60) / 60) * H, height: 2, backgroundColor: c.danger }} /> : null}
          </View>
        ))}
      </View>
    </View>
  );
};

/** Hours down and days across; with `layout: "timeline"`, days across and a bar per dated item (Timeline.tsx). */
export const TimeGrid: ComponentRenderer = (p) => (p.def.layout === "timeline" ? <Timeline {...p} /> : <Hours {...p} />);
