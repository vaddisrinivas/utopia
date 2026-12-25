// Waveform (peaks with a draggable selected range) and Pad (a dot on a square): one drag helper, no gesture library (the RN responder system runs on web and phones).
import { useState } from "react";
import { Text, useWindowDimensions, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { clamp } from "@utopia/util/math";

const c = theme.color, dot = theme.minTarget / 2;
/** Props that turn a touch or mouse drag on a View into `at(fx, fy)`: the 0..1 place inside it. */
const dragOn = (at: (fx: number, fy: number) => void) => {
  const [box, setBox] = useState({ w: 1, h: 1 });
  const hit = (e: GestureResponderEvent) => at(clamp(e.nativeEvent.locationX / box.w, 0, 1), clamp(e.nativeEvent.locationY / box.h, 0, 1));
  return { onLayout: (e: LayoutChangeEvent) => setBox({ w: Math.max(1, e.nativeEvent.layout.width), h: Math.max(1, e.nativeEvent.layout.height) }), onStartShouldSetResponder: () => true, onResponderGrant: hit, onResponderMove: hit, box };
};
/** Arrow keys move a value by a hundredth of its range, ten times that with Shift: the pads are the only sliders that are not a browser input. */
const keysOn = (move: (dx: number, dy: number, shift: boolean) => void) => ({
  tabIndex: 0 as const,
  onKeyDown: (e: { key: string; shiftKey?: boolean; preventDefault(): void }) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
    if (d) { e.preventDefault(); move(d[0], d[1], !!e.shiftKey); }
  }
});
const cap = { color: c.muted, get fontSize() { return theme.font.caption; } };
/** The caption over a control: its label and the value(s) it holds; on a screen 1024 wide or more the control stops at the input width like the fields. */
const Field = ({ label, value, children, style }: { label: string; value: string; children: React.ReactNode; style: unknown }) => (
  <View style={[{ gap: theme.space(1.5) }, useWindowDimensions().width >= 1024 && { maxWidth: theme.page.input }, style as object]}>
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ ...cap, fontWeight: theme.look.type.weight.label, fontFamily: theme.look.type.label, textTransform: "uppercase", letterSpacing: Math.max(0.6, theme.look.type.track("label", theme.font.caption)) }}>{label}</Text><Text style={cap}>{value}</Text></View>
    {children}
  </View>
);
const range = (min: number, max: number) => ({ at: (f: number) => min + f * (max - min), of: (v: number) => (max > min ? clamp((v - min) / (max - min), 0, 1) : 0) });

export const Waveform: ComponentRenderer = ({ def, node }) => {
  const max = node.number(def.max) ?? 1, r = range(0, max), a = node.number(def.start) ?? 0, b = node.number(def.end) ?? max;
  const raw = node.resolve(def.peaks), peaks = Array.isArray(raw) ? raw.map((p) => clamp(Number(p) || 0, 0, 1)) : [];
  const { box: _b, ...touch } = dragOn((fx) => {
    const v = Math.round(r.at(fx) * 1000) / 1000, key = Math.abs(v - a) <= Math.abs(v - b) ? def.start : def.end;
    node.write(key, key === def.start ? Math.min(v, b) : Math.max(v, a));
    if (def.onChange) node.dispatch(def.onChange);
  });
  // left and right move the start, up and down the end
  const keys = keysOn((dx, dy, big) => {
    const by = (dx || dy) * max * (big ? 0.1 : 0.01), v = Math.round(((dx ? a : b) + by) * 1000) / 1000;
    node.write(dx ? def.start : def.end, dx ? Math.min(Math.max(0, v), b) : Math.max(Math.min(max, v), a));
    if (def.onChange) node.dispatch(def.onChange);
  });
  return (
    <Field label={node.string(def.label)} value={`${a} – ${b}`} style={node.style}>
    <View {...touch} {...(keys as object)} role="slider" aria-label={node.string(def.label) || "Waveform"} aria-valuemin={0} aria-valuemax={max} aria-valuenow={a} aria-valuetext={`${a} – ${b}`} {...node.a11y} style={{ height: 72, flexDirection: "row", alignItems: "center", gap: 1, backgroundColor: c.solidSurface, borderRadius: theme.radius, overflow: "hidden" }}>
      {peaks.map((p, i) => <View key={i} pointerEvents="none" style={{ flex: 1, height: `${Math.max(4, p * 100)}%`, borderRadius: 1, backgroundColor: i / peaks.length >= r.of(a) && i / peaks.length <= r.of(b) ? c.accent : c.border }} />)}
    </View>
    </Field>
  );
};

export const Pad: ComponentRenderer = ({ def, node }) => {
  const lo = node.number(def.min) ?? -1, hi = node.number(def.max) ?? 1, side = node.number(def.size) ?? 220, r = range(lo, hi), ry = range(node.number(def.yMin) ?? lo, node.number(def.yMax) ?? hi);
  const x = node.number(def.x) ?? (lo + hi) / 2, y = node.number(def.y) ?? (ry.at(0.5)), round = (v: number) => Math.round(v * 100) / 100;
  const { box: _b, ...touch } = dragOn((fx, fy) => { node.write(def.x, round(r.at(fx))); node.write(def.y, round(ry.at(1 - fy))); if (def.onChange) node.dispatch(def.onChange); });
  const keys = keysOn((dx, dy, big) => {
    const by = big ? 0.1 : 0.01, near = (g: typeof r, v: number, d: number) => round(g.at(clamp(g.of(v) + d * by, 0, 1)));
    if (dx) node.write(def.x, near(r, x, dx)); else node.write(def.y, near(ry, y, dy));
    if (def.onChange) node.dispatch(def.onChange);
  });
  return (
    <Field label={node.string(def.label)} value={`${x}, ${y}`} style={node.style}>
    <View {...touch} {...(keys as object)} role="slider" aria-label={node.string(def.label) || "Pad"} aria-valuetext={`${x}, ${y}`} {...node.a11y} style={{ width: side, height: side, maxWidth: "100%", backgroundColor: c.solidSurface, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius }}>
      <View pointerEvents="none" style={{ position: "absolute", left: `${r.of(x) * 100}%`, top: `${(1 - ry.of(y)) * 100}%`, width: dot, height: dot, marginLeft: -dot / 2, marginTop: -dot / 2, borderRadius: dot / 2, backgroundColor: c.accent }} />
    </View>
    </Field>
  );
};
