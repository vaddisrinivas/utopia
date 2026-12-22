// The generic capabilities a look needs (ADR 0061), all read from tokens: a Panel (a surface with a variant: card, raised, glass) with a translucent fill, backdrop blur and layered shadow; the app icon tile; the ambient page. No component here knows which look is on.
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { isIOS, isWeb } from "@utopia/util/platform";
import { alpha, appColor, boxShadow, lighten, theme, toneFill } from "@utopia/theme/theme";

const c = theme.color;
/** Whether transparency is off: the look says so (high contrast, e-ink, the web's media query) or the phone's OS does (asked once, lives on). */
let os: boolean | null = null;
const subs = new Set<(v: boolean) => void>();
if (isIOS()) {
  void AccessibilityInfo.isReduceTransparencyEnabled().then((v) => ((os = v), subs.forEach((f) => f(v))), () => undefined);
  AccessibilityInfo.addEventListener("reduceTransparencyChanged", (v) => ((os = v), subs.forEach((f) => f(v))));
}
const useSolid = (): boolean => {
  const [on, set] = useState(os === true);
  useEffect(() => (subs.add(set), () => void subs.delete(set)), []);
  return theme.look.solid || on;
};
/** The opaque colour for a translucent one of the palette. */
const opaque = (fill: string) => (fill === c.surface ? c.solidSurface : fill === c.raised ? c.solidRaised : fill);

/** The style of a surface variant: its fill, edge, corner and shadow; `tone` (an app's colour) tints it as the look says. */
export const panelStyle = (variant: "card" | "raised" | "glass", o: { tone?: string; solid?: boolean; radius?: number } = {}): ViewStyle => {
  const v = theme.look.variant(variant), blur = o.solid ? 0 : v.blur;
  return {
    backgroundColor: o.solid ? opaque(v.fill) : o.tone ? toneFill(o.tone) : v.fill,
    borderColor: v.border,
    borderWidth: 1,
    borderRadius: o.radius ?? theme.look.widget,
    ...theme.elevation(v.shadow),
    ...(isWeb() && blur ? ({ backdropFilter: `blur(${blur}px) saturate(${v.saturate})`, WebkitBackdropFilter: `blur(${blur}px) saturate(${v.saturate})` } as ViewStyle) : null),
  };
};

/** The blur behind a surface on a phone (the web blurs by CSS in the surface's own style): nothing where the variant has none or transparency is off. Put it first among the children. */
export const Blur = ({ variant = "card", radius }: { variant?: "card" | "raised" | "glass"; radius?: number }) => {
  const solid = useSolid(), v = theme.look.variant(variant);
  if (isWeb() || !v.blur || solid) return null;
  return <BlurView pointerEvents="none" intensity={Math.min(100, v.blur * 2.5)} tint={theme.mode} style={[StyleSheet.absoluteFill, { borderRadius: radius ?? theme.look.widget, overflow: "hidden" }]} />;
};

/** A surface: a card, a raised sheet or a glass bar. With blur on a phone, a BlurView sits behind the children (clipped to the corner). `tone` is an app's colour. */
export const Panel = ({ variant = "card", tone, radius, style, children, ...rest }: ViewProps & { variant?: "card" | "raised" | "glass"; tone?: string; radius?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) => {
  const solid = useSolid(), v = theme.look.variant(variant), corner = radius ?? theme.look.widget, native = !isWeb() && v.blur > 0 && !solid;
  return (
    <View {...rest} style={[panelStyle(variant, { tone, solid, radius: corner }), style]}>
      {native ? <Blur variant={variant} radius={corner} /> : null}
      {children}
    </View>
  );
};

/** The look's app icon tile of `size`: the colour (a gradient, a gloss, a ring or a hard shadow, a tilted layer behind: whatever the icon tokens ask) with `children` (the glyph) on it. */
export const IconTile = ({ color, size, dashed, children }: { color?: string; size: number; dashed?: boolean; children: ReactNode }) => {
  const i = theme.look.icon, base = dashed ? "transparent" : color ? appColor(color) : c.raised, radius = size * i.radius;
  const lit = color && i.gradient > 0 ? lighten(base, i.lift) : base;
  const rad = (i.gradient * Math.PI) / 180, vx = Math.sin(rad) / 2, vy = -Math.cos(rad) / 2;
  const ring = i.ring === 0 ? null : { borderWidth: Math.max(1, size / 40), borderColor: alpha(i.ring > 0 ? c.white : c.black, Math.abs(i.ring)) };
  const shadow = !color || dashed ? null : boxShadow([...(i.hard ? [{ x: i.hard, y: i.hard, blur: 0, spread: 0, color: c.hard }] : []), ...(i.glow ? [{ x: 0, y: size * 0.18, blur: size * 0.36, spread: -size * 0.16, color: alpha(base, 0.8) }] : [])]);
  return (
    <View style={{ width: size, height: size }}>
      {color && i.layer > 0 ? <View style={{ position: "absolute", inset: 0, borderRadius: size * i.radius, backgroundColor: base, opacity: i.layer, transform: [{ rotate: "-12deg" }, { translateX: -size * 0.05 }, { translateY: size * 0.04 }] }} /> : null}
      <View style={[{ width: size, height: size, borderRadius: radius, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: base, borderStyle: dashed ? "dashed" : "solid", borderWidth: dashed ? 1 : 0, borderColor: c.border }, !dashed && ring, shadow ? { boxShadow: shadow } : null]}>
        {color && i.gradient > 0 ? <LinearGradient pointerEvents="none" colors={[lit, base]} start={{ x: 0.5 - vx, y: 0.5 - vy }} end={{ x: 0.5 + vx, y: 0.5 + vy }} style={StyleSheet.absoluteFill} /> : null}
        {color && i.gloss > 0 ? <LinearGradient pointerEvents="none" colors={[alpha(c.white, i.gloss), alpha(c.white, 0)]} style={{ position: "absolute", left: "8%", right: "8%", top: "3%", height: "42%", borderRadius: size * 0.5 }} /> : null}
        {children}
      </View>
    </View>
  );
};
