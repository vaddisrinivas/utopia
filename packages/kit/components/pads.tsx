// Waveform (peaks with a draggable selected range) and Pad (a dot on a square): one drag helper, no gesture library (the RN responder system runs on web and phones).
import { useState } from "react";
import { Text, useWindowDimensions, View, type GestureResponderEvent, type LayoutChangeEvent } from "react-native";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";

const c = theme.color, dot = theme.minTarget / 2, clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Props that turn a touch or mouse drag on a View into `at(fx, fy)`: the 0..1 place inside it. */
const dragOn = (at: (fx: number, fy: number) => void) => {
  const [box, setBox] = useState({ w: 1, h: 1 });
  const hit = (e: GestureResponderEvent) => at(clamp(e.nativeEvent.locationX / box.w), clamp(e.nativeEvent.locationY / box.h));
  return { onLayout: (e: LayoutChangeEvent) => setBox({ w: Math.max(1, e.nativeEvent.layout.width), h: Math.max(1, e.nativeEvent.layout.height) }), onStartShouldSetResponder: () => true, onResponderGrant: hit, onResponderMove: hit, box };
};
const cap = { color: c.muted, fontSize: theme.font.caption };
/** The caption over a control: its label and the value(s) it holds; on a screen 1024 wide or more the control stops at the input width like the fields. */
const Field = ({ label, value, children, style }: { label: string; value: string; children: React.ReactNode; style: unknown }) => (
  <View style={[{ gap: theme.space(1.5) }, useWindowDimensions().width >= 1024 && { maxWidth: theme.page.input }, style as object]}>
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ ...cap, fontWeight: theme.look.type.weight.label, fontFamily: theme.look.type.label, textTransform: "uppercase", letterSpacing: Math.max(0.6, theme.look.type.track("label", theme.font.caption)) }}>{label}</Text><Text style={cap}>{value}</Text></View>
    {children}
  </View>
);
const range = (min: number, max: number) => ({ at: (f: number) => min + f * (max - min), of: (v: number) => (max > min ? clamp((v - min) / (max - min)) : 0) });

export const Waveform: ComponentRenderer = ({ def, node }) => {
  const max = node.number(def.max) ?? 1, r = range(0, max), a = node.number(def.start) ?? 0, b = node.number(def.end) ?? max;
  const raw = node.resolve(def.peaks), peaks = Array.isArray(raw) ? raw.map((p) => clamp(Number(p) || 0)) : [];
  const { box: _b, ...touch } = dragOn((fx) => {
    const v = Math.round(r.at(fx) * 1000) / 1000, key = Math.abs(v - a) <= Math.abs(v - b) ? def.start : def.end;
    node.write(key, key === def.start ? Math.min(v, b) : Math.max(v, a));
    if (def.onChange) node.dispatch(def.onChange);
  });
  return (
    <Field label={node.string(def.label)} value={`${a} – ${b}`} style={node.style}>
    <View {...touch} role="slider" aria-label={node.string(def.label) || "Waveform"} aria-valuemin={0} aria-valuemax={max} aria-valuenow={a} {...node.a11y} style={{ height: 72, flexDirection: "row", alignItems: "center", gap: 1, backgroundColor: c.solidSurface, borderRadius: theme.radius, overflow: "hidden" }}>
      {peaks.map((p, i) => <View key={i} pointerEvents="none" style={{ flex: 1, height: `${Math.max(4, p * 100)}%`, borderRadius: 1, backgroundColor: i / peaks.length >= r.of(a) && i / peaks.length <= r.of(b) ? c.accent : c.border }} />)}
    </View>
    </Field>
  );
};

export const Pad: ComponentRenderer = ({ def, node }) => {
  const lo = node.number(def.min) ?? -1, hi = node.number(def.max) ?? 1, side = node.number(def.size) ?? 220, r = range(lo, hi), ry = range(node.number(def.yMin) ?? lo, node.number(def.yMax) ?? hi);
  const x = node.number(def.x) ?? (lo + hi) / 2, y = node.number(def.y) ?? (ry.at(0.5)), round = (v: number) => Math.round(v * 100) / 100;
  const { box: _b, ...touch } = dragOn((fx, fy) => { node.write(def.x, round(r.at(fx))); node.write(def.y, round(ry.at(1 - fy))); if (def.onChange) node.dispatch(def.onChange); });
  return (
    <Field label={node.string(def.label)} value={`${x}, ${y}`} style={node.style}>
    <View {...touch} role="slider" aria-label={node.string(def.label) || "Pad"} {...node.a11y} style={{ width: side, height: side, maxWidth: "100%", backgroundColor: c.solidSurface, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius }}>
      <View pointerEvents="none" style={{ position: "absolute", left: `${r.of(x) * 100}%`, top: `${(1 - ry.of(y)) * 100}%`, width: dot, height: dot, marginLeft: -dot / 2, marginTop: -dot / 2, borderRadius: dot / 2, backgroundColor: c.accent }} />
    </View>
    </Field>
  );
};
