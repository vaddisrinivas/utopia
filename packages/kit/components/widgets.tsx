// Gradient, Glass, Confetti, Countdown, Carousel, Avatar, Badge, Ring, Lottie: leaf renderers moved out of core/kit.tsx, registered not imported (ADR 0110, ADR 0091).
import { useContext, useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import ConfettiCannon from "react-native-confetti-cannon";
import Svg, { Circle } from "react-native-svg";
import LottiePlayer from "@utopia/native/LottiePlayer";
import { netFetch } from "@utopia/net/fetch";
import { hostName } from "@utopia/blocks/draw";
import { isWeb } from "@utopia/util/platform";
import { contrast, theme } from "@utopia/theme/theme";
import { glyph } from "@utopia/ui/glyph";
import { Icon } from "@utopia/core/ui";
import { Ink } from "@utopia/core/look";
import { useReduceMotion } from "@utopia/core/motion";
import { w as tw } from "@utopia/core/host";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { KitHosts, Title, allowed, list, tone, useLoadable, TONES } from "@utopia/core/kit";
import { defineComponent, type KitRenderer } from "../registry";
const fetch = netFetch("shell");
const c = theme.color, web = isWeb(), PALETTE = c.series;

/** Lottie animation from a declared host (lottie-react-native on phones, lottie-web light on the web). */
const Lottie: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), url = node.string(def.url), size = node.number(def.size) ?? 160;
  const ok = allowed(url, hosts), [anim, setAnim] = useState<object | null>(null), still = useReduceMotion();
  // Both players get the animation as data: remote-URL loading is unreliable natively, and the web player must not fetch an engine.
  useEffect(() => void (ok && fetch(url).then((r) => r.json()).then(setAnim).catch(() => undefined)), [url, ok]);
  if (!ok) return <Text style={{ color: c.muted }}>{tw("Animation blocked: {host} isn't in this app's hosts", { host: url ? hostName(url) : tw("no url") })}</Text>;
  return <View style={[{ alignItems: "center", minHeight: size }, node.style]} {...node.a11y}>{anim ? <LottiePlayer data={anim} size={size} loop={def.loop !== false} still={still} /> : null}</View>;
};


const Gradient: ComponentRenderer = ({ def, node }) => {
  const colors = (Array.isArray(node.resolve(def.colors)) ? (node.resolve(def.colors) as string[]) : [c.accent, c.series[4]]) as [string, string, ...string[]];
  const hex = colors.filter((x) => /^#[0-9a-f]{6}$/i.test(x)), worst = (ink: string) => Math.min(...hex.map((x) => contrast(ink, x))); // text on the fill, not on the page: white or black, whichever reads on the weakest stop
  const ink = hex.length ? (worst(c.white) >= worst(c.black) ? c.white : c.black) : null;
  const child = node.child(def.child);
  return <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: theme.radius + 6, padding: 18 }, node.style]} {...node.a11y}>{ink ? <Ink.Provider value={{ text: ink, muted: ink, accent: ink }}>{child}</Ink.Provider> : child}</LinearGradient>;
};
/** Frosted glass container (expo-blur). Android gets the tint only: its real blur (blurMethod "dimezisBlurView", expo-blur 58) needs a BlurTargetView around the content behind, which only the screen shell can add, so `blurMethod` stays at its "none" default there. */
const Glass: ComponentRenderer = ({ def, node }) => (
  <BlurView intensity={node.number(def.intensity) ?? 40} tint={theme.mode} style={[{ borderRadius: theme.radius + 6, padding: 16, overflow: "hidden", borderWidth: 1, borderColor: c.white + "22" }, node.style]} {...node.a11y}>{node.child(def.child)}</BlurView>
);

/** Confetti burst each time `when` changes to a truthy value (a flag turning on, or a counter going up) (react-native-confetti-cannon). */
const Confetti: ComponentRenderer = ({ def, node }) => {
  const v = JSON.stringify(node.resolve(def.when) ?? null), on = node.bool(def.when), [k, setK] = useState(0), was = useRef(v), still = useReduceMotion();
  useEffect(() => void (on && v !== was.current && setK((x) => x + 1), (was.current = v)), [v, on]);
  if (!k || still) return null; // reduced motion: no burst
  const burst = <ConfettiCannon key={k} count={160} origin={{ x: 180, y: -20 }} fadeOut autoStart onAnimationEnd={() => setK(0)} />;
  return web ? <View pointerEvents="none" style={{ position: "fixed" as "absolute", inset: 0, zIndex: 99 }}>{burst}</View> : <Modal transparent visible>{burst}</Modal>;
};

/** Live countdown to `to` (ISO date/time), or time since it when past. */
const Countdown: ComponentRenderer = ({ def, node }) => {
  const [now, setNow] = useState(Date.now()), to = Date.parse(node.string(def.to).replace(/^\d{4}-\d\d-\d\d$/, "$&T00:00")); // a day alone is this place's midnight, not UTC's
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ended = useRef(now >= to); // `action` runs once when it reaches zero: timers, game clocks
  useEffect(() => { if (now >= to && !ended.current && def.action) node.dispatch(def.action); ended.current = now >= to; }, [now, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const ms = Math.abs(to - now), parts: [number, string][] = [[Math.floor(ms / 864e5), tw("days")], [Math.floor(ms / 36e5) % 24, tw("hrs")], [Math.floor(ms / 6e4) % 60, tw("min")], [Math.floor(ms / 1e3) % 60, tw("sec")]];
  return (
    <View style={[{ gap: 6 }, node.style]} {...node.a11y}>
      <Title small node={node} t={def.label} />
      {isNaN(to) ? (node.string(def.to) ? <Text style={{ color: c.muted }}>{tw("No date")}</Text> : null) : ( // nothing picked yet (a rest timer at rest): the label says enough
        <View style={{ flexDirection: "row", gap: 8 }}>
          {parts.map(([v, u]) => <View key={u} style={{ flex: 1, backgroundColor: c.raised, borderRadius: theme.radius, padding: 10, alignItems: "center" }}><Text style={{ color: c.text, fontSize: theme.font.h1, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{v}</Text><Text style={{ color: c.muted, fontSize: theme.size.xs }}>{u}{to < now ? " " + tw("ago") : ""}</Text></View>)}
        </View>
      )}
    </View>
  );
};

/** Horizontal swipeable cards over a list: `data`, `imageKey`, `titleKey`, `captionKey`. */
const Carousel: ComponentRenderer = ({ def, node }) => {
  const k = (n: unknown, d: string) => String(n ?? d), ok = useLoadable(), Card = (def.action ? Pressable : View) as typeof Pressable; // a card with nothing to do is not a button
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={232} decelerationRate="fast" contentContainerStyle={{ gap: 12 }} style={node.style} {...node.a11y}>
      {list(node, def.data).map((r, i) => (
        <Card key={String(r.id ?? i)} {...(def.action ? { role: "button", "aria-label": [r[k(def.titleKey, "name")], r[k(def.captionKey, "caption")]].filter(Boolean).join(", "), onPress: () => node.dispatch(def.action, { path: def.data, index: i }) } : {})} style={{ width: 220, borderRadius: theme.radius + 4, overflow: "hidden", backgroundColor: c.raised }}>
          {r[k(def.imageKey, "image")] && ok(String(r[k(def.imageKey, "image")])) ? <Image source={{ uri: String(r[k(def.imageKey, "image")]) }} style={{ width: "100%", height: 130 }} /> : <View style={{ height: 130, alignItems: "center", justifyContent: "center", backgroundColor: PALETTE[i % PALETTE.length] + "33" }}><Text style={{ fontSize: theme.size.xl * 2 }}>{String(r.icon ?? "✨")}</Text></View>}
          <View style={{ padding: 10, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: c.text, fontWeight: "600" }}>{String(r[k(def.titleKey, "name")] ?? "")}</Text>
            {r[k(def.captionKey, "caption")] !== undefined && <Text numberOfLines={2} style={{ color: c.muted, fontSize: theme.size.sm }}>{String(r[k(def.captionKey, "caption")])}</Text>}
          </View>
        </Card>
      ))}
    </ScrollView>
  );
};

/** Initials avatar with a stable color per name (or an image `url`). With `glyph` (a name of the icon set) or `icon`: an app icon on its `color` tile. */
const Avatar: ComponentRenderer = ({ def, node }) => {
  const name = node.string(def.name), size = node.number(def.size) ?? 40, ok = useLoadable(), url = node.string(def.url);
  const icon = node.string(def.glyph) || node.string(def.icon), color = tone(node.string(def.color));
  if (!(url && ok(url)) && icon) return <View style={node.style} {...node.a11y}><Icon icon={icon} color={color} size={size} /></View>;
  const hue = PALETTE[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % PALETTE.length];
  return url && ok(url) ? <Image source={{ uri: url }} style={[{ width: size, height: size, borderRadius: size / 2 }, node.style]} {...node.a11y} />
    : <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: hue + "33", alignItems: "center", justifyContent: "center" }, node.style]} {...node.a11y}><Text style={{ color: hue, fontWeight: "700", fontSize: size * 0.38 }}>{name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?"}</Text></View>;
};

/** Small colored pill: `text`, `tone` (accent|good|warn|bad|muted), optional `icon`. */
const Badge: ComponentRenderer = ({ def, node }) => {
  const col = TONES[node.string(def.tone)] ?? c.accent;
  return <View style={[{ flexDirection: "row" }, node.style]} {...node.a11y}><View style={{ backgroundColor: c.solidSurface, borderRadius: theme.round.pill /* its words are read on this, whatever colour the card has */ }}><View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: col + "22", borderRadius: theme.round.pill, paddingHorizontal: 10, paddingVertical: 3 }}>{def.icon ? glyph(node.string(def.icon), 13, col) : null}<Text style={{ color: col, fontSize: theme.size.sm, fontWeight: "600" }}>{node.string(def.text)}</Text></View></View></View>;
};

/** Ring gauge: `value` of `max` with a big center number. */
const Ring: ComponentRenderer = ({ def, node }) => {
  const max = node.number(def.max) ?? 100, v = Math.max(0, Math.min(max, node.number(def.value) ?? 0)), size = node.number(def.size) ?? 120;
  return (
    <View style={[{ alignItems: "center", gap: 6 }, node.style]} aria-label={`${Math.round((v / max) * 100)}%`} {...node.a11y} role="progressbar" aria-valuenow={+v.toFixed(2)}>
      <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <Svg width={size} height={size} style={{ position: "absolute" }}>{/* a plain drawing, not a chart: nothing in it takes a tap or a place in the tab order */}
          <Circle cx={size / 2} cy={size / 2} r={size / 2 - 12} fill={c.solidSurface} /><Circle cx={size / 2} cy={size / 2} r={size / 2 - 6} stroke={c.border} strokeWidth={12} fill="none" />{/* the line colour is see-through: over the filled middle it would show as two bands */}
          <Circle cx={size / 2} cy={size / 2} r={size / 2 - 6} stroke={tone(node.string(def.color)) ?? c.accent} strokeWidth={12} fill="none" strokeDasharray={`${(v / max) * 2 * Math.PI * (size / 2 - 6)} ${2 * Math.PI * (size / 2 - 6)}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </Svg>
        <Text style={{ color: c.text, fontSize: size / 5, fontWeight: theme.look.type.weight.num, fontFamily: theme.look.type.num, letterSpacing: theme.look.type.track("num", size / 5) }}>{Math.round((v / max) * 100)}%</Text>
      </View>
      <Title small node={node} t={def.label} />
    </View>
  );
};

const WIDGETS: Record<string, ComponentRenderer> = { Lottie, Gradient, Glass, Confetti, Countdown, Carousel, Avatar, Badge, Ring };
for (const [name, render] of Object.entries(WIDGETS)) defineComponent({ name, doc: `${name}: kit widget.`, props: { type: "object", properties: {} }, render: render as unknown as KitRenderer });
