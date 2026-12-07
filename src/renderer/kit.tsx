// The kit: high-value elements, each a thin adapter over a maintained library. Every prop is plain JSON, so any app (or AI) can use them.
import * as VI from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useVideoPlayer, VideoView } from "expo-video";
import LottieView, { type AnimationObject } from "lottie-react-native";
import { Calendar as Cal } from "react-native-calendars";
import ConfettiCannon from "react-native-confetti-cannon";
import * as G from "react-native-gifted-charts";
import { Image } from "expo-image";
import MD, { MarkdownIt } from "react-native-markdown-display";
import QRCode from "react-native-qrcode-svg";
import { WebView } from "react-native-webview";
import { createContext, createElement, useContext, useEffect, useRef, useState } from "react";
import { Linking, Modal, Platform, Pressable, ScrollView, Text, View, type TextStyle } from "react-native";
import type { ComponentRenderer, NodeApi } from "./Surface";
import { theme } from "./theme";

const c = theme.color, web = Platform.OS === "web";
const PALETTE = [c.accent, "#ff9f6b", "#5fd4a0", "#f7c948", "#c08bff", "#ff6b81", "#4fc3f7", "#a3e635"];
/** Hosts the current app declared; remote content (Embed, Lottie) loads only from these. */
export const KitHosts = createContext<readonly string[]>([]);
const allowed = (url: string, hosts: readonly string[]) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};
const list = (node: NodeApi, v: unknown) => (Array.isArray(node.resolve(v)) ? (node.resolve(v) as Record<string, unknown>[]) : []);
const Title = ({ node, t }: { node: NodeApi; t: unknown }) => (t === undefined ? null : <Text style={{ color: c.text, fontWeight: "600" }}>{node.string(t)}</Text>);

/** Icon from any @expo/vector-icons set: "mdi:rocket-launch", "ion:heart", "fa6:github", "feather:zap", or a bare MaterialIcons name. */
const SETS: Record<string, keyof typeof VI> = {
  mdi: "MaterialCommunityIcons", md: "MaterialIcons", ion: "Ionicons", fa: "FontAwesome", fa5: "FontAwesome5", fa6: "FontAwesome6", feather: "Feather",
  ant: "AntDesign", entypo: "Entypo", evil: "EvilIcons", fontisto: "Fontisto", foundation: "Foundation", octicons: "Octicons", sli: "SimpleLineIcons", zocial: "Zocial",
};
export const glyph = (name: string, size = 24, color: string = c.text) => {
  const [set, icon] = name.includes(":") ? name.split(":") : ["md", name];
  const Set = VI[SETS[set] ?? "MaterialIcons"] as unknown as React.ComponentType<{ name: string; size: number; color: string }>;
  return Set ? <Set name={icon} size={size} color={color} /> : null;
};
const Glyph: ComponentRenderer = ({ def, node }) => (
  <View style={node.style} {...node.a11y}>{glyph(node.string(def.name), node.number(def.size) ?? 24, def.color ? node.string(def.color) : c.accent)}</View>
);

/** 1250 → 1.3k, 2000000 → 2M: y labels stay short enough to never truncate. */
const short = (l: string) => { const n = Number(l), a = Math.abs(n); return a >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(+n.toFixed(1)); };

/** Charts via react-native-gifted-charts. variant: line|area|bar|stacked|pie|donut|radar|pyramid. */
const Plot: ComponentRenderer = ({ def, node }) => {
  const [w, setW] = useState(300);
  const lk = String(def.labelKey ?? "label"), vk = String(def.valueKey ?? "value"), v = String(def.variant ?? "line");
  const rows = list(node, def.data).slice(0, 60);
  const every = Math.ceil(rows.length / 6); // long series: label every few points so labels never collide
  const data = rows.map((r, i) => ({ value: Number(r[vk]) || 0, label: rows.length > 12 && i % every ? "" : String(r[lk] ?? ""), text: String(r[lk] ?? ""), color: PALETTE[i % PALETTE.length], frontColor: c.accent }));
  const axis = { xAxisLabelTextStyle: { color: c.muted, fontSize: 10 }, yAxisTextStyle: { color: c.muted, fontSize: 10 }, rulesColor: c.border, xAxisColor: c.border, yAxisColor: c.border, noOfSections: 4, yAxisLabelWidth: 36, formatYLabel: short, height: 160, isAnimated: true, width: w - 44, adjustToWidth: true, initialSpacing: 18, endSpacing: 18 };
  const slot = (w - 80) / Math.max(1, rows.length), bars = { adjustToWidth: false, barWidth: Math.min(28, slot * 0.6), spacing: slot - Math.min(28, slot * 0.6) };
  const chart =
    v === "pie" || v === "donut" ? (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <G.PieChart data={data} donut={v === "donut"} radius={70} innerRadius={46} innerCircleColor={c.surface} isAnimated focusOnPress
          centerLabelComponent={v === "donut" ? () => <Text style={{ color: c.text, fontSize: 20, fontWeight: "700" }}>{data.reduce((a, d) => a + d.value, 0)}</Text> : undefined} />
        <View style={{ gap: 4, flex: 1 }}>{data.map((d, i) => <Text key={i} style={{ color: c.muted, fontSize: 12 }}><Text style={{ color: d.color }}>● </Text>{d.label} · {d.value}</Text>)}</View>
      </View>
    ) : v === "radar" ? (
      <G.RadarChart data={data.map((d) => d.value)} labels={data.map((d) => d.label)} labelConfig={{ stroke: c.muted, fontSize: 10 }} polygonConfig={{ fill: c.accent, stroke: c.accent, opacity: 0.4 }} gridConfig={{ stroke: c.border, fill: "transparent" }} chartSize={220} />
    ) : v === "stacked" ? (
      <G.BarChart {...axis} {...bars} stackData={rows.map((r) => ({ label: String(r[lk] ?? ""), stacks: (Array.isArray(def.keys) ? def.keys : []).map((k, i) => ({ value: Number(r[String(k)]) || 0, color: PALETTE[i % PALETTE.length] })) }))} barBorderRadius={4} />
    ) : v === "pyramid" ? (
      <G.PopulationPyramid data={rows.map((r) => ({ left: Number(r[String(def.leftKey ?? "left")]) || 0, right: Number(r[String(def.rightKey ?? "right")]) || 0, yAxisLabel: String(r[lk] ?? "") }))} height={200} />
    ) : v === "bar" ? (
      <G.BarChart {...axis} {...bars} data={data} barBorderRadius={4} frontColor={c.accent} />
    ) : (
      <G.LineChart {...axis} data={data} curved areaChart={v === "area"} color={c.accent} thickness={3} startFillColor={c.accent} endFillColor={c.bg} startOpacity={0.5} endOpacity={0} dataPointsColor={c.accent} hideRules={false} />
    );
  return <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[{ gap: 8, overflow: "hidden" }, node.style]} {...node.a11y}><Title node={node} t={def.title} />{data.length ? chart : <Text style={{ color: c.muted }}>No data yet</Text>}</View>;
};

/** Month calendar (react-native-calendars) with dots on every item's `dateKey` day; tapping a day writes it to `value`. */
const Calendar: ComponentRenderer = ({ def, node }) => {
  const key = String(def.dateKey ?? "date"), picked = node.string(def.value);
  const marked: Record<string, object> = {};
  for (const r of list(node, def.data)) if (typeof r[key] === "string") marked[(r[key] as string).slice(0, 10)] = { marked: true, dotColor: c.accent };
  if (picked) marked[picked.slice(0, 10)] = { ...marked[picked.slice(0, 10)], selected: true, selectedColor: c.accent };
  return (
    <View style={[{ borderRadius: theme.radius, overflow: "hidden" }, node.style]} {...node.a11y}>
      <Cal markedDates={marked} onDayPress={(d: { dateString: string }) => (node.write(def.value, d.dateString), def.action && node.dispatch(def.action))}
        theme={{ calendarBackground: c.surface, dayTextColor: c.text, monthTextColor: c.text, textDisabledColor: c.border, todayTextColor: c.accent, arrowColor: c.accent, textSectionTitleColor: c.muted, selectedDayTextColor: c.accentText }} />
    </View>
  );
};

/** GitHub-style contribution heatmap of a dated list over `weeks` weeks. */
const Heatmap: ComponentRenderer = ({ def, node }) => {
  const key = String(def.dateKey ?? "date"), weeks = node.number(def.weeks) ?? 17, counts: Record<string, number> = {};
  for (const r of list(node, def.data)) if (typeof r[key] === "string") counts[(r[key] as string).slice(0, 10)] = (counts[(r[key] as string).slice(0, 10)] ?? 0) + 1;
  const max = Math.max(1, ...Object.values(counts)), end = new Date(), start = new Date(end);
  start.setDate(end.getDate() - end.getDay() - (weeks - 1) * 7);
  const day = (w: number, d: number) => { const t = new Date(start); t.setDate(start.getDate() + w * 7 + d); return t; };
  const iso = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  return (
    <View style={[{ gap: 6 }, node.style]} {...node.a11y}>
      <Title node={node} t={def.title} />
      <View style={{ flexDirection: "row", gap: 3, maxWidth: weeks * 21 }}>
        {Array.from({ length: weeks }, (_, w) => (
          <View key={w} style={{ gap: 3, flex: 1 }}>
            {Array.from({ length: 7 }, (_, d) => { const t = day(w, d), n = counts[iso(t)] ?? 0;
              return <View key={d} accessibilityLabel={`${iso(t)}: ${n}`} style={{ aspectRatio: 1, borderRadius: 3, backgroundColor: t > end ? "transparent" : n ? c.accent : c.raised, opacity: n ? 0.35 + 0.65 * (n / max) : 1 }} />; })}
          </View>
        ))}
      </View>
    </View>
  );
};

/** QR code (react-native-qrcode-svg) of any text: share a link, a wifi login, a ticket. */
const QR: ComponentRenderer = ({ def, node }) => {
  const value = node.string(def.value);
  return <View style={[{ alignSelf: "center", padding: 12, backgroundColor: "#fff", borderRadius: theme.radius }, node.style]} {...node.a11y}>{value ? <QRCode value={value} size={node.number(def.size) ?? 180} /> : null}</View>;
};

const mdit = MarkdownIt({ linkify: true, typographer: true }); // bare URLs become links
/** Markdown text (react-native-markdown-display), styled from a base text style. */
export const md = (text: string, b: TextStyle = { color: c.text, fontSize: 16, lineHeight: 23 }) => {
  const t = { color: c.text, ...b };
  return <MD markdownit={mdit} style={{ body: t, heading1: { ...t, fontSize: 26, fontWeight: "700" }, heading2: { ...t, fontSize: 21, fontWeight: "700" }, heading3: { ...t, fontSize: 18, fontWeight: "700" }, link: { color: c.accent }, code_inline: { backgroundColor: c.raised, color: c.text }, fence: { backgroundColor: c.raised, color: c.text, borderWidth: 0 }, blockquote: { backgroundColor: c.raised, borderLeftColor: c.accent, borderLeftWidth: 3 }, hr: { backgroundColor: c.border } }}>{text}</MD>;
};
const Markdown: ComponentRenderer = ({ def, node }) => <View style={node.style} {...node.a11y}>{md(node.string(def.text))}</View>;

/** Lottie animation from a declared host (lottie-react-native; dotLottie on web). */
const Lottie: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), url = node.string(def.url), size = node.number(def.size) ?? 160;
  const ok = allowed(url, hosts), [anim, setAnim] = useState<AnimationObject | null>(null);
  // Phones get the animation as data (remote-URL loading is unreliable natively); the web player streams the URL.
  useEffect(() => void (ok && !web && fetch(url).then((r) => r.json()).then(setAnim).catch(() => undefined)), [url, ok]);
  if (!ok) return <Text style={{ color: c.muted }}>Animation blocked: {url ? new URL(url).hostname : "no url"} isn't in this app's hosts</Text>;
  const source = web ? { uri: url } : anim;
  return <View style={[{ alignItems: "center", minHeight: size }, node.style]} {...node.a11y}>{source ? <LottieView source={source} autoPlay loop={def.loop !== false} style={{ width: size, height: size }} /> : null}</View>;
};

/** A web page or widget (YouTube, maps, Spotify, forms…) from a declared host: iframe on web, WebView on phones. */
const box = (height: number) => ({ height, borderRadius: theme.radius, overflow: "hidden" as const, backgroundColor: c.raised });
const Frame = ({ url, autoplay }: { url: string; autoplay?: boolean }) =>
  web ? createElement("iframe", { src: url, style: { border: 0, width: "100%", height: "100%" }, sandbox: "allow-scripts allow-same-origin allow-presentation allow-popups", allow: "autoplay; encrypted-media; fullscreen; picture-in-picture" })
    : <WebView source={{ uri: url, headers: { Referer: `${new URL(url).origin}/` } }} allowsInlineMediaPlayback allowsFullscreenVideo mediaPlaybackRequiresUserAction={!autoplay} originWhitelist={["https://*"]} />;
const Embed: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), url = node.string(def.url);
  if (!allowed(url, hosts)) return <Text style={{ color: c.muted }}>Embed blocked: not in this app's hosts</Text>;
  return <View style={[box(node.number(def.height) ?? 220), node.style]} {...node.a11y}><Frame url={url} /></View>;
};

/** Video/audio player (expo-video). */
const Player = ({ url, height }: { url: string; height: number }) => {
  const player = useVideoPlayer(url);
  return <VideoView player={player} style={{ width: "100%", height }} nativeControls contentFit="contain" allowsPictureInPicture />;
};

/** Any URL, shown as what it is: YouTube → player, video, audio, image (GIFs animate), anything else → a link card.
 * Local files and the app's declared hosts load at once; other sites wait for a tap, so nothing tracks you unasked. */
const YT = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/;
const kindOf = (u: string) =>
  YT.test(u) ? "youtube" : /\.(mp4|m4v|mov|webm|m3u8)(\?|#|$)/i.test(u) ? "video" : /\.(mp3|m4a|aac|wav|ogg|opus|flac)(\?|#|$)/i.test(u) ? "audio"
  : /^data:image|\.(png|jpe?g|gif|webp|avif|svg|bmp|heic)(\?|#|$)/i.test(u) ? "image" : "link";
const ICON = { youtube: "smart-display", video: "movie", audio: "music-note", image: "image", link: "open-in-new" };
const Media: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), url = node.string(def.url), [asked, setAsked] = useState(false);
  if (!url) return null;
  const kind = kindOf(url), host = /^https?:/.test(url) ? new URL(url).hostname.replace(/^www\./, "") : "";
  const ok = !host || asked || allowed(url, hosts) || (kind === "youtube" && allowed("https://www.youtube-nocookie.com", hosts));
  if (kind === "link" || !ok)
    return (
      <Pressable onPress={() => (kind === "link" ? void Linking.openURL(url) : setAsked(true))} {...node.a11y}
        style={[{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: theme.radius, backgroundColor: c.raised }, node.style]}>
        {glyph(ICON[kind], 22, c.accent)}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: c.text, fontWeight: "600" }}>{node.string(def.title) || (kind === "link" ? "Open link" : `Tap to load ${kind}`)}</Text>
          <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>{host || url}</Text>
        </View>
      </Pressable>
    );
  const h = node.number(def.height);
  if (kind === "youtube") {
    const id = YT.exec(url)![1], loop = node.bool(def.loop); // loop: starts at once and repeats until removed
    return <View style={[box(h ?? 220), node.style]} {...node.a11y}><Frame autoplay={loop} url={`https://www.youtube-nocookie.com/embed/${id}${loop ? `?autoplay=1&loop=1&playlist=${id}&playsinline=1` : ""}`} /></View>;
  }
  if (kind === "image") return <Image source={{ uri: url }} contentFit="contain" style={[box(h ?? 220), node.style]} accessibilityLabel={node.string(def.title)} />;
  return <View style={[{ borderRadius: theme.radius, overflow: "hidden", backgroundColor: "#000" }, node.style]} {...node.a11y}><Player url={url} height={h ?? (kind === "audio" ? 64 : 220)} /></View>;
};

/** OpenStreetMap asks apps to identify themselves; phones send no browser UA of their own. */
const OSM = { "User-Agent": "Utopia/1.0 (A2UI app runtime)" };
/** Map with a pin from OpenStreetMap tiles: `lat`, `lng`, `zoom`. Tapping opens the full map. */
const Map: ComponentRenderer = ({ def, node }) => {
  const lat = node.number(def.lat) ?? 0, lng = node.number(def.lng) ?? 0, z = node.number(def.zoom) ?? 14, n = 2 ** z;
  const fx = ((lng + 180) / 360) * n, r = (lat * Math.PI) / 180, fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const T = 256, tx = Math.floor(fx) - 1, ty = Math.floor(fy) - 1, px = (fx - tx) * T, py = (fy - ty) * T;
  return (
    <Pressable onPress={() => void Linking.openURL(`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${z}/${lat}/${lng}`)}
      style={[{ height: 180, borderRadius: theme.radius, overflow: "hidden", backgroundColor: c.raised }, node.style]} {...node.a11y} accessibilityLabel={`Map at ${lat}, ${lng}`}>
      <View style={{ position: "absolute", left: "50%", top: 90, width: 3 * T, height: 3 * T, marginLeft: -px, marginTop: -py, flexDirection: "row", flexWrap: "wrap" }}>
        {Array.from({ length: 9 }, (_, i) => <Image key={i} source={{ uri: `https://tile.openstreetmap.org/${z}/${tx + (i % 3)}/${ty + Math.floor(i / 3)}.png`, headers: OSM }} style={{ width: T, height: T }} />)}
      </View>
      <View style={{ position: "absolute", left: "50%", top: 90, marginLeft: -14, marginTop: -28 }}>{glyph("mdi:map-marker", 28, c.danger)}</View>
      <Text style={{ position: "absolute", right: 4, bottom: 2, fontSize: 9, color: c.muted }}>© OpenStreetMap</Text>
    </Pressable>
  );
};

/** Gradient container (expo-linear-gradient): `colors`, `child`. */
const Gradient: ComponentRenderer = ({ def, node }) => {
  const colors = (Array.isArray(node.resolve(def.colors)) ? (node.resolve(def.colors) as string[]) : [c.accent, "#c08bff"]) as [string, string, ...string[]];
  return <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: theme.radius + 6, padding: 18 }, node.style]} {...node.a11y}>{node.child(def.child)}</LinearGradient>;
};
/** Frosted glass container (expo-blur). */
const Glass: ComponentRenderer = ({ def, node }) => (
  <BlurView intensity={node.number(def.intensity) ?? 40} tint="dark" style={[{ borderRadius: theme.radius + 6, padding: 16, overflow: "hidden", borderWidth: 1, borderColor: "#ffffff22" }, node.style]} {...node.a11y}>{node.child(def.child)}</BlurView>
);

/** Confetti burst each time `when` changes to a truthy value (a flag turning on, or a counter going up) (react-native-confetti-cannon). */
const Confetti: ComponentRenderer = ({ def, node }) => {
  const v = JSON.stringify(node.resolve(def.when) ?? null), on = node.bool(def.when), [k, setK] = useState(0), was = useRef(v);
  useEffect(() => void (on && v !== was.current && setK((x) => x + 1), (was.current = v)), [v, on]);
  if (!k) return null;
  const burst = <ConfettiCannon key={k} count={160} origin={{ x: 180, y: -20 }} fadeOut autoStart onAnimationEnd={() => setK(0)} />;
  return web ? <View pointerEvents="none" style={{ position: "fixed" as "absolute", inset: 0, zIndex: 99 }}>{burst}</View> : <Modal transparent visible>{burst}</Modal>;
};

/** Live countdown to `to` (ISO date/time), or time since it when past. */
const Countdown: ComponentRenderer = ({ def, node }) => {
  const [now, setNow] = useState(Date.now()), to = Date.parse(node.string(def.to));
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ended = useRef(now >= to); // `action` runs once when it reaches zero: timers, game clocks
  useEffect(() => { if (now >= to && !ended.current && def.action) node.dispatch(def.action); ended.current = now >= to; }, [now, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const ms = Math.abs(to - now), parts: [number, string][] = [[Math.floor(ms / 864e5), "days"], [Math.floor(ms / 36e5) % 24, "hrs"], [Math.floor(ms / 6e4) % 60, "min"], [Math.floor(ms / 1e3) % 60, "sec"]];
  return (
    <View style={[{ gap: 6 }, node.style]} {...node.a11y}>
      <Title node={node} t={def.label} />
      {isNaN(to) ? <Text style={{ color: c.muted }}>No date</Text> : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {parts.map(([v, u]) => <View key={u} style={{ flex: 1, backgroundColor: c.raised, borderRadius: theme.radius, padding: 10, alignItems: "center" }}><Text style={{ color: c.text, fontSize: 26, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{v}</Text><Text style={{ color: c.muted, fontSize: 11 }}>{u}{to < now ? " ago" : ""}</Text></View>)}
        </View>
      )}
    </View>
  );
};

/** Horizontal swipeable cards over a list: `data`, `imageKey`, `titleKey`, `captionKey`. */
const Carousel: ComponentRenderer = ({ def, node }) => {
  const k = (n: unknown, d: string) => String(n ?? d);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={232} decelerationRate="fast" contentContainerStyle={{ gap: 12 }} style={node.style} {...node.a11y}>
      {list(node, def.data).map((r, i) => (
        <Pressable key={String(r.id ?? i)} onPress={() => def.action && node.dispatch(def.action)} style={{ width: 220, borderRadius: theme.radius + 4, overflow: "hidden", backgroundColor: c.raised }}>
          {r[k(def.imageKey, "image")] ? <Image source={{ uri: String(r[k(def.imageKey, "image")]) }} style={{ width: "100%", height: 130 }} /> : <View style={{ height: 130, alignItems: "center", justifyContent: "center", backgroundColor: PALETTE[i % PALETTE.length] + "33" }}><Text style={{ fontSize: 44 }}>{String(r.icon ?? "✨")}</Text></View>}
          <View style={{ padding: 10, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: c.text, fontWeight: "600" }}>{String(r[k(def.titleKey, "name")] ?? "")}</Text>
            {r[k(def.captionKey, "caption")] !== undefined && <Text numberOfLines={2} style={{ color: c.muted, fontSize: 12 }}>{String(r[k(def.captionKey, "caption")])}</Text>}
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
};

/** Initials avatar with a stable color per name (or an image `url`). */
const Avatar: ComponentRenderer = ({ def, node }) => {
  const name = node.string(def.name), size = node.number(def.size) ?? 40, url = node.string(def.url);
  const hue = PALETTE[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % PALETTE.length];
  return url ? <Image source={{ uri: url }} style={[{ width: size, height: size, borderRadius: size / 2 }, node.style]} {...node.a11y} />
    : <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: hue + "33", alignItems: "center", justifyContent: "center" }, node.style]} {...node.a11y}><Text style={{ color: hue, fontWeight: "700", fontSize: size * 0.38 }}>{name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?"}</Text></View>;
};

/** Small colored pill: `text`, `tone` (accent|good|warn|bad|muted), optional `icon`. */
const TONES: Record<string, string> = { accent: c.accent, good: "#5fd4a0", warn: "#f7c948", bad: c.danger, muted: c.muted };
const Badge: ComponentRenderer = ({ def, node }) => {
  const col = TONES[node.string(def.tone)] ?? c.accent;
  return <View style={[{ flexDirection: "row" }, node.style]} {...node.a11y}><View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: col + "22", borderRadius: 99, paddingHorizontal: 10, paddingVertical: 3 }}>{def.icon ? glyph(node.string(def.icon), 13, col) : null}<Text style={{ color: col, fontSize: 12, fontWeight: "600" }}>{node.string(def.text)}</Text></View></View>;
};

/** Ring gauge: `value` of `max` with a big center number. */
const Ring: ComponentRenderer = ({ def, node }) => {
  const max = node.number(def.max) ?? 100, v = Math.max(0, Math.min(max, node.number(def.value) ?? 0)), size = node.number(def.size) ?? 120;
  return (
    <View style={[{ alignItems: "center", gap: 6 }, node.style]} {...node.a11y} role="progressbar" aria-valuenow={v}>
      <G.PieChart donut radius={size / 2} innerRadius={size / 2 - 12} innerCircleColor={c.surface} data={[{ value: v, color: def.color ? node.string(def.color) : c.accent }, { value: max - v || 0.0001, color: c.raised }]}
        centerLabelComponent={() => <Text style={{ color: c.text, fontSize: size / 5, fontWeight: "700" }}>{Math.round((v / max) * 100)}%</Text>} />
      <Title node={node} t={def.label} />
    </View>
  );
};

export const KIT = { Glyph, Plot, Calendar, Heatmap, QR, Markdown, Lottie, Embed, Media, Video: Media, Map, Gradient, Glass, Confetti, Countdown, Carousel, Avatar, Badge, Ring };

