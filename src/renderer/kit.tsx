// The kit: high-value elements, each a thin adapter over a maintained library. Every prop is plain JSON, so any app (or AI) can use them.
import { glyph } from "./glyph";
import { Icon } from "./ui";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useVideoPlayer, VideoView } from "expo-video";
import LottiePlayer from "../../packages/native/LottiePlayer";
import { useReduceMotion } from "./motion";
import ConfettiCannon from "react-native-confetti-cannon";
import { Image } from "expo-image";
import MD, { MarkdownIt } from "react-native-markdown-display";
import QRCode from "react-native-qrcode-svg";
import Svg, { Circle, SvgXml } from "react-native-svg";
import { barcode, barcodeLoaded, barcodeReady } from "../../packages/blocks/barcode";
import { WebView } from "react-native-webview";
import { createContext, createElement, lazy, Suspense, useContext, useEffect, useRef, useState, type ComponentType } from "react";
import { Linking, Modal, Platform, Pressable, ScrollView, Text, View, type TextStyle } from "react-native";
import type { ComponentRenderer, NodeApi } from "./Surface";
import { FONTS, appColor, readable, theme } from "./theme";
import { Ink } from "./look";
import { lh, locale, track } from "../shell/strings";
import { figures } from "./money";
import { TimeGrid } from "./TimeGrid";
import { Pad, Waveform } from "./pads";
import { monthLabels, niceTicks, shortDate } from "./chartScale";
import { sinceWeekStart, weekStart } from "./week";
import { answer, ASSETS, bridgedPage, type Bridged } from "../../packages/runtime/bridge";

import { w as tw } from "../shell/strings/localize";
import { netFetch } from "../../packages/net/fetch";
const fetch = netFetch("shell");
const c = theme.color, web = Platform.OS === "web";
/** A library component that loads the first time one shows (charts, the calendar), so they stay out of the app's first load. */
function later<C>(load: () => Promise<C>): C {
  const L = lazy(async () => ({ default: (await load()) as unknown as ComponentType<object> }));
  return ((p: object) => <Suspense fallback={null}><L {...p} /></Suspense>) as unknown as C;
}
const charts = () => import("react-native-gifted-charts");
const G = { PieChart: later(() => charts().then((m) => m.PieChart)), RadarChart: later(() => charts().then((m) => m.RadarChart)), BarChart: later(() => charts().then((m) => m.BarChart)), PopulationPyramid: later(() => charts().then((m) => m.PopulationPyramid)), LineChart: later(() => charts().then((m) => m.LineChart)) };
const Cal = later(() => import("react-native-calendars").then((m) => m.Calendar));
const PALETTE = c.series;
/** The colours an app may name (a file never carries a hex): the meaning colours, text, and the eight chart colours `series0`..`series7`. Data may still hold a hex (a person's own choice). */
const TONES: Record<string, string> = { accent: c.accent, good: c.good, warn: c.warn, bad: c.danger, danger: c.danger, muted: c.muted, text: c.text, ...Object.fromEntries(c.series.map((x, i) => [`series${i}`, x])) };
const tone = (name: string | undefined) => (name ? TONES[name] ?? name : undefined);
/** Hosts the current app declared; remote content (Embed, Lottie) loads only from these. */
export const KitHosts = createContext<readonly string[]>([]);
/** The running app, for the pages it carries itself (Embed with `html`). */
export const KitBridge = createContext<Bridged | null>(null);
const allowed = (url: string, hosts: readonly string[]) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};
/** Local URIs (file:, blob:, data:, media:, relative paths, bundled assets) always load; anything else must be https from the app's hosts. */
const loadable = (url: string, hosts: readonly string[]) => /^(file|blob|data|media):/i.test(url) || (!/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url) && url !== "") || allowed(url, hosts);
export const useLoadable = () => { const hosts = useContext(KitHosts); return (url: string) => loadable(url, hosts); };
/** Links in text open under openUrl's rule: web, mail and phone links only. */
const openLink = (url: string) => (/^(https?|mailto|tel):/i.test(url) && void Linking.openURL(url), false);
const list = (node: NodeApi, v: unknown) => (Array.isArray(node.resolve(v)) ? (node.resolve(v) as Record<string, unknown>[]) : []);
/** A chart's or block's title: the same size and weight as a section heading, so one scale runs down the page. */
const Title = ({ node, t, small }: { node: NodeApi; t: unknown; small?: boolean }) => (t === undefined ? null : small ? <Text style={{ color: c.text, fontWeight: "600" }}>{node.string(t)}</Text> : <Text style={{ color: c.text, fontSize: theme.font.h2, lineHeight: lh(26), fontWeight: "700", letterSpacing: track(-0.2), marginBottom: theme.space(1) }}>{node.string(t)}</Text>);

export { glyph };
/** Set by a Button drawn on the accent fill (primary, or the page you are on in a nav row): a Glyph with no `color` of its own takes this, so it shows on the fill (ADR 0059). */
export const OnFill = createContext<string | null>(null);
const Glyph: ComponentRenderer = ({ def, node }) => {
  const ink = useContext(Ink), on = useContext(OnFill), name = node.string(def.color), shade = ink ? ({ accent: ink.accent, muted: ink.muted, text: ink.text } as Record<string, string>)[name] : undefined; // a bar with its own fill has its own ink
  return <View style={node.style} role={node.a11y["aria-label"] ? "img" : undefined} {...node.a11y}>{glyph(node.string(def.name), node.number(def.size) ?? 24, shade ?? tone(name) ?? on ?? c.accent)}</View>;
};

/** 1250 → 1.3k, 2000000 → 2M: y labels stay short enough to never truncate. */
const short = (l: string) => { const n = Number(l), a = Math.abs(n); return a >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(+n.toFixed(1)); };

/** Charts via react-native-gifted-charts. variant: line|area|bar|stacked|pie|donut|radar|pyramid. */
const Plot: ComponentRenderer = ({ def, node }) => {
  const [w, setW] = useState(300), still = useReduceMotion();
  const lk = String(def.labelKey ?? "label"), vk = String(def.valueKey ?? "value"), v = String(def.variant ?? "line");
  const rows = list(node, def.data).slice(0, 60);
  const every = Math.ceil(rows.length / 6); // long series: label every few points so labels never collide
  const data = rows.map((r, i) => ({ value: Number(r[vk]) || 0, label: rows.length > 12 && i % every ? "" : shortDate(String(r[lk] ?? ""), locale()), text: String(r[lk] ?? ""), color: PALETTE[i % PALETTE.length], frontColor: c.accent }));
  const cur = def.currency === undefined ? "" : node.string(def.currency), ring = w > 520 ? 84 : 70;
  const { fmt, total: centre } = figures(data.map((d) => d.value), cur, locale());
  const axis = { xAxisLabelTextStyle: { color: c.muted, fontSize: theme.size.xs }, yAxisTextStyle: { color: c.muted, fontSize: theme.size.xs }, rulesColor: c.border, xAxisColor: c.border, yAxisColor: c.border, noOfSections: 4, yAxisLabelWidth: 36, formatYLabel: short, height: 160, isAnimated: !still, width: w - 44, adjustToWidth: true, initialSpacing: 18, endSpacing: 18 };
  const slot = (w - 80) / Math.max(1, rows.length), bars = { adjustToWidth: false, barWidth: Math.min(28, slot * 0.6), spacing: slot - Math.min(28, slot * 0.6) };
  const top = Math.max(0, ...data.map((d) => d.value)), scale = niceTicks(top), n = data.length;
  const lineAxis = { ...axis, maxValue: scale.max, noOfSections: scale.sections, stepValue: scale.step, initialSpacing: 26, endSpacing: 26, adjustToWidth: false, spacing: n > 1 ? Math.max(8, (w - 44 - 36 - 52) / (n - 1)) : 40, xAxisLabelTextStyle: { color: c.muted, fontSize: theme.size.xs, width: 52, textAlign: "center" as const } }; // round ticks, the first and last label inside the box, the series across it
  const chart =
    v === "pie" || v === "donut" ? (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
        <G.PieChart data={data} donut={v === "donut"} radius={ring} innerRadius={Math.round(ring * 0.66)} innerCircleColor={c.solidSurface} isAnimated={!still} focusOnPress
          centerLabelComponent={v === "donut" ? () => <Text numberOfLines={1} style={{ color: c.text, fontSize: Math.max(11, Math.min(theme.size.xl, Math.floor((ring * 1.3 - 4) / (Math.max(1, centre.length) * 0.62)))), fontWeight: "700", fontVariant: ["tabular-nums"] }}>{centre}</Text> : undefined} />
        <View style={{ gap: theme.space(2), flex: 1, minWidth: 160 }}>{data.map((d, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2) }}>
            <View style={{ width: 10, height: 10, borderRadius: theme.round.pill, backgroundColor: d.color }} />
            <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: theme.size.md }}>{d.label}</Text>
            <Text style={{ color: c.muted, fontSize: theme.size.md, fontVariant: ["tabular-nums"] }}>{fmt(d.value)}</Text>
          </View>))}</View>
      </View>
    ) : v === "radar" ? (
      <G.RadarChart data={data.map((d) => d.value)} labels={data.map((d) => d.label)} labelConfig={{ stroke: c.muted, fontSize: theme.size.xs }} polygonConfig={{ fill: c.accent, stroke: c.accent, opacity: 0.4 }} gridConfig={{ stroke: c.border, fill: "transparent" }} chartSize={220} />
    ) : v === "stacked" ? (
      <G.BarChart {...axis} {...bars} stackData={rows.map((r) => ({ label: String(r[lk] ?? ""), stacks: (Array.isArray(def.keys) ? def.keys : []).map((k, i) => ({ value: Number(r[String(k)]) || 0, color: PALETTE[i % PALETTE.length] })) }))} barBorderRadius={4} />
    ) : v === "pyramid" ? (
      <G.PopulationPyramid data={rows.map((r) => ({ left: Number(r[String(def.leftKey ?? "left")]) || 0, right: Number(r[String(def.rightKey ?? "right")]) || 0, yAxisLabel: String(r[lk] ?? "") }))} height={200} />
    ) : v === "bar" ? (
      <G.BarChart {...axis} maxValue={scale.max} noOfSections={scale.sections} stepValue={scale.step} {...bars} data={data} barBorderRadius={4} frontColor={c.accent} />
    ) : (
      <G.LineChart {...lineAxis} data={data} curved areaChart={v === "area"} color={c.accent} thickness={3} startFillColor={c.accent} endFillColor={c.bg} startOpacity={0.5} endOpacity={0} dataPointsColor={c.accent} hideRules={false} />
    );
  return <View onLayout={(e) => e.nativeEvent.layout.width > 0 && setW(e.nativeEvent.layout.width)} /* a hidden screen measures 0: keep the last width */ style={[{ gap: 8, overflow: "hidden" }, node.style]} {...node.a11y}><Title node={node} t={def.title} />{data.length ? chart : <Text style={{ color: c.muted }}>{tw("No data yet")}</Text>}</View>;
};

/** Month calendar (react-native-calendars) with dots on every item's `dateKey` day; tapping a day writes it to `value`. */
const Calendar: ComponentRenderer = ({ def, node }) => {
  const key = String(def.dateKey ?? "date"), picked = node.string(def.value), month = def.month ? node.string(def.month).slice(0, 10) : undefined; // `month`: a day in the month shown, fixed (a year's twelve, say)
  const marked: Record<string, object> = {};
  for (const r of list(node, def.data)) if (typeof r[key] === "string") marked[(r[key] as string).slice(0, 10)] = { marked: true, dotColor: c.accent };
  if (picked) marked[picked.slice(0, 10)] = { ...marked[picked.slice(0, 10)], selected: true, selectedColor: c.accent };
  return (
    <View style={[{ borderRadius: theme.radius, overflow: "hidden" }, node.style]} {...node.a11y}>
      <Cal key={month} firstDay={weekStart()} current={month} hideArrows={!!month} disableMonthChange={!!month} markedDates={marked} onDayPress={(d: { dateString: string }) => (node.write(def.value, d.dateString), def.action && node.dispatch(def.action))}
        theme={{ calendarBackground: c.solidSurface, dayTextColor: c.text, monthTextColor: c.text, textDisabledColor: c.border, todayTextColor: c.accent, arrowColor: c.accent, textSectionTitleColor: c.muted, selectedDayTextColor: c.accentText }} />
    </View>
  );
};

/** GitHub-style contribution heatmap of a dated list over `weeks` weeks, ending today or on `end`. */
const Heatmap: ComponentRenderer = ({ def, node }) => {
  const [wide, setWide] = useState(0), gap = 3, label = 30, base = node.number(def.weeks) ?? 17;
  const weeks = wide ? Math.max(base, Math.min(52, Math.floor((wide - label + gap) / (22 + gap)))) : base; // a wide box shows more weeks rather than bigger cells
  const key = String(def.dateKey ?? "date"), counts: Record<string, number> = {};
  for (const r of list(node, def.data)) if (typeof r[key] === "string") counts[(r[key] as string).slice(0, 10)] = (counts[(r[key] as string).slice(0, 10)] ?? 0) + 1;
  const max = Math.max(1, ...Object.values(counts)), end = def.end ? new Date(`${node.string(def.end).slice(0, 10)}T12:00`) : new Date(), start = new Date(end); // `end`: the last day shown (a year ahead, say); default today
  start.setDate(end.getDate() - sinceWeekStart(end) - (weeks - 1) * 7);
  const day = (w: number, d: number) => { const t = new Date(start); t.setDate(start.getDate() + w * 7 + d); return t; };
  const iso = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  const cell = wide ? Math.max(9, Math.min(28, Math.floor((wide - label - (weeks - 1) * gap) / weeks))) : 14; // cells fill their box, up to a size that stays a cell
  const names = Array.from({ length: 7 }, (_, d) => day(0, d).toLocaleDateString(locale(), { weekday: "short" }));
  const months = monthLabels(Array.from({ length: weeks }, (_, w) => { const m = day(w, 0).getMonth(); return w === 0 || m !== day(w - 1, 0).getMonth() ? day(w, 0).toLocaleDateString(locale(), { month: "short" }) : ""; })); // a label only with room: never cut to "J…"
  return (
    <View onLayout={(e) => setWide(e.nativeEvent.layout.width)} style={[{ gap: theme.space(2) }, node.style]} {...node.a11y}>
      <Title node={node} t={def.title} />
      <View style={{ flexDirection: "row", gap }}>
        <View style={{ width: label - gap, gap, paddingTop: theme.size.xs + gap + 4 }}>
          {names.map((n, d) => <View key={d} style={{ height: cell, justifyContent: "center" }}>{d % 2 === 1 ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: theme.size.xs }}>{n}</Text> : null}</View>)}
        </View>
        {Array.from({ length: weeks }, (_, w) => (
          <View key={w} style={{ gap, width: cell }}>
            <Text numberOfLines={1} ellipsizeMode="clip" style={{ height: theme.size.xs + 4, color: c.muted, fontSize: theme.size.xs, width: Math.max(cell * 3, 34), lineHeight: theme.size.xs + 4 }}>{months[w]}</Text>
            {Array.from({ length: 7 }, (_, d) => { const t = day(w, d), n = counts[iso(t)] ?? 0;
              return <View key={d} role="img" accessibilityLabel={`${iso(t)}: ${n}`} style={{ width: cell, height: cell, borderRadius: Math.min(4, cell / 4), backgroundColor: t > end ? "transparent" : n ? c.accent : c.raised, opacity: n ? 0.35 + 0.65 * (n / max) : 1 }} />; })}
          </View>
        ))}
      </View>
    </View>
  );
};

/** QR code (react-native-qrcode-svg) of any text: share a link, a wifi login, a ticket. `kind` draws another code instead (code128, ean13, datamatrix, pdf417… bwip-js, utopia/barcode.ts); `text: true` prints the value under a 1D code. */
const QR: ComponentRenderer = ({ def, node }) => {
  const value = node.string(def.value), kind = node.string(def.kind) || "qr", size = node.number(def.size) ?? 180;
  const [, redraw] = useState(barcodeLoaded()); // the barcode library loads after Home (ADR 0063): the code draws as soon as it is there
  useEffect(() => { if (kind !== "qr" && !barcodeLoaded()) void barcodeReady().then(() => redraw(true), () => undefined); }, [kind]);
  const svg = kind === "qr" ? "" : barcode(kind, value, def.text === true), box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg), ratio = box ? Number(box[2]) / Number(box[1]) : 1;
  return <View style={[{ alignSelf: "center", padding: 12, backgroundColor: c.white, borderRadius: theme.radius }, node.style]} {...node.a11y}>{!value ? null : kind === "qr" ? <QRCode value={value} size={size} /> : svg ? <SvgXml xml={svg} width={size} height={size * ratio} /> : null}</View>;
};

const tall = (n: number) => (lh(100) > 100 ? { lineHeight: lh(n) } : {}); // Indian scripts: headings get room for stacked letters; others keep their spacing
const mdit = MarkdownIt({ linkify: true, typographer: true }); // bare URLs become links
/** Markdown text (react-native-markdown-display), styled from a base text style. */
const MdView = ({ text, b, onLink }: { text: string; b: TextStyle; onLink?: (url: string) => boolean }) => {
  const t = { color: c.text, ...b }, ok = useLoadable();
  const rules = { image: (n: { key: string; attributes: { src: string; alt?: string } }) => (ok(n.attributes.src) ? <Image key={n.key} source={{ uri: n.attributes.src }} contentFit="contain" accessibilityLabel={n.attributes.alt} style={{ width: "100%", height: 200 }} /> : null) };
  return <MD markdownit={mdit} rules={rules as never} onLinkPress={(u) => (onLink?.(u) ? false : openLink(u))} style={{ body: t, heading1: { ...t, fontSize: theme.font.title, ...tall(38), fontWeight: "700", letterSpacing: track(-0.4) }, heading2: { ...t, fontSize: theme.font.h2, ...tall(26), fontWeight: "700", letterSpacing: track(-0.2), marginTop: theme.space(4) }, heading3: { ...t, fontSize: theme.font.h3, ...tall(23), fontWeight: "700", marginTop: theme.space(2) }, link: { color: c.accent }, code_inline: { backgroundColor: c.raised, color: c.text, borderWidth: 0, padding: 0, paddingHorizontal: 0, paddingVertical: 0, borderRadius: 4, fontFamily: FONTS.mono } /* inline in the line: the library's default border and 10pt padding made each one a box over the lines around it */, fence: { backgroundColor: c.raised, color: c.text, borderWidth: 0 }, blockquote: { backgroundColor: c.raised, borderLeftColor: c.accent, borderLeftWidth: 3 }, hr: { backgroundColor: c.border } }}>{text}</MD>;
};
/** `onLink` sees each tapped link first; true means it handled it (an in-app link), else web, mail and phone links open as usual. */
export const md = (text: string, b: TextStyle = { color: c.text, fontSize: theme.size.lg, lineHeight: lh(23) }, onLink?: (url: string) => boolean) => <MdView text={text} b={b} onLink={onLink} />;
/** `linkAction`: a tapped link that isn't a web, mail or phone one (a relative page link) writes itself to `link` and runs it; those three open as usual. */
const Markdown: ComponentRenderer = ({ def, node }) => <View style={node.style} {...node.a11y}>{md(node.string(def.text), undefined, def.linkAction ? (u) => !/^(https?|mailto|tel):/i.test(u) && (def.link !== undefined && node.write(def.link, u), node.dispatch(def.linkAction), true) : undefined)}</View>;

/** Lottie animation from a declared host (lottie-react-native on phones, lottie-web light on the web). */
const Lottie: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), url = node.string(def.url), size = node.number(def.size) ?? 160;
  const ok = allowed(url, hosts), [anim, setAnim] = useState<object | null>(null), still = useReduceMotion();
  // Both players get the animation as data: remote-URL loading is unreliable natively, and the web player must not fetch an engine.
  useEffect(() => void (ok && fetch(url).then((r) => r.json()).then(setAnim).catch(() => undefined)), [url, ok]);
  if (!ok) return <Text style={{ color: c.muted }}>{tw("Animation blocked: {host} isn't in this app's hosts", { host: url ? new URL(url).hostname : tw("no url") })}</Text>;
  return <View style={[{ alignItems: "center", minHeight: size }, node.style]} {...node.a11y}>{anim ? <LottiePlayer data={anim} size={size} loop={def.loop !== false} still={still} /> : null}</View>;
};

/** A web page or widget (YouTube, maps, Spotify, forms…) from a declared host: iframe on web, WebView on phones. */
const box = (height: number) => ({ height, borderRadius: theme.radius, overflow: "hidden" as const, backgroundColor: c.raised });
const Frame = ({ url, autoplay }: { url: string; autoplay?: boolean }) =>
  web ? createElement("iframe", { src: url, style: { border: 0, width: "100%", height: "100%" }, sandbox: `allow-scripts allow-same-origin allow-popups${document.createElement("iframe").sandbox?.supports?.("allow-presentation") ? " allow-presentation" : ""}` /* WebKit on Linux rejects it */, allow: "autoplay; encrypted-media; fullscreen; picture-in-picture" })
    : <WebView source={{ uri: url, headers: { Referer: `${new URL(url).origin}/` } }} allowsInlineMediaPlayback allowsFullscreenVideo mediaPlaybackRequiresUserAction={!autoplay}
      originWhitelist={["https://*", "utopia:*"]} onShouldStartLoadWithRequest={(r) => !r.url.startsWith("utopia:")} />; // a page never opens Utopia's own links (runlink.ts); other schemes still go to their apps
/** A page the app carries itself (`html`), offline: it talks to the app through window.utopia (utopia/bridge.ts). A web page from a host stays display-only: it never gets the app's data. */
const PageWeb = ({ doc, rt }: { doc: string; rt: Bridged | null }) => {
  const ref = useRef<{ contentWindow: Window | null }>(null);
  useEffect(() => {
    const on = (e: MessageEvent) => e.source === ref.current?.contentWindow && void answer(rt, e.data).then((r) => r && ref.current?.contentWindow?.postMessage(r, "*"));
    globalThis.addEventListener("message", on);
    return () => globalThis.removeEventListener("message", on);
  }, [rt]);
  return <iframe ref={ref as never} srcDoc={doc} sandbox="allow-scripts" style={{ border: 0, width: "100%", height: "100%" }} />; // no allow-same-origin: the page can't touch the app
};
const PageNative = ({ doc, rt }: { doc: string; rt: Bridged | null }) => {
  const ref = useRef<{ injectJavaScript(js: string): void }>(null);
  return <WebView ref={ref as never} source={{ html: doc }} originWhitelist={["about:*", "data:*"]} onShouldStartLoadWithRequest={(r) => /^(about|data):/.test(r.url)}
    onMessage={(e) => void answer(rt, e.nativeEvent.data).then((r) => r && ref.current?.injectJavaScript(`window.dispatchEvent(new MessageEvent("message",{data:${JSON.stringify(r)}}));true;`))} />;
};
const Embed: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), rt = useContext(KitBridge), url = node.string(def.url), asset = def.asset === undefined ? "" : node.string(def.asset), known = Object.hasOwn(ASSETS, asset);
  const [shipped, setShipped] = useState<string>();
  useEffect(() => void (known && ASSETS[asset]!().then(setShipped, () => undefined)), [asset, known]);
  if (def.html !== undefined || asset) {
    if (def.html === undefined && !known) return <Text style={{ color: c.muted }}>{tw("No page called {asset} in this Utopia", { asset })}</Text>;
    const html = def.html !== undefined ? node.string(def.html) : shipped;
    if (html === undefined) return <View style={[box(node.number(def.height) ?? 220), node.style]} />;
    const P = web ? PageWeb : PageNative;
    return <View style={[box(node.number(def.height) ?? 220), node.style]} {...node.a11y}><P doc={bridgedPage(html)} rt={rt} /></View>;
  }
  // allow-scripts + allow-same-origin is safe only for another origin: a same-origin page could remove its own sandbox
  if (!allowed(url, hosts) || (web && new URL(url).origin === globalThis.location?.origin)) return <Text style={{ color: c.muted }}>{tw("Embed blocked: not in this app's hosts")}</Text>;
  return <View style={[box(node.number(def.height) ?? 220), node.style]} {...node.a11y}><Frame url={url} /></View>;
};

/** Video/audio player (expo-video). With `bind` (ADR 0085) the player writes `playing`, `position`, `duration` to the app's data; `playing` plays or pauses it and a changed `seek` (seconds, finite, >= 0) jumps. Writes only on a difference, so state and player never loop. */
const jump = (p: { currentTime: number }, t: number) => { p.currentTime = t; }; // the player's setter is its API; kept out of the component so the hook value is not mutated in render scope
type VideoBind = { node: NodeApi; def: Record<string, unknown> };
const Player = ({ url, height, bind }: { url: string; height: number; bind?: VideoBind }) => {
  const player = useVideoPlayer(url, (p) => { p.timeUpdateEventInterval = 0.5; });
  const { node, def } = bind ?? {}, playing = node && def?.playing !== undefined ? node.resolve(def.playing) : undefined, seek = node && def?.seek !== undefined ? node.resolve(def.seek) : undefined;
  const live = useRef(bind);
  useEffect(() => { live.current = bind; });
  const bound = !!def && ["playing", "position", "duration", "onEnd"].some((k) => def[k] !== undefined);
  useEffect(() => {
    if (!bound) return;
    const put = (key: "playing" | "position" | "duration", v: unknown) => { const b = live.current; if (b && b.def[key] !== undefined && b.node.resolve(b.def[key]) !== v) b.node.write(b.def[key], v); };
    const subs = [
      player.addListener("timeUpdate", (e: { currentTime: number }) => put("position", e.currentTime)),
      player.addListener("playingChange", (e: { isPlaying: boolean }) => put("playing", e.isPlaying)),
      player.addListener("sourceLoad", (e: { duration: number }) => put("duration", e.duration)),
      player.addListener("playToEnd", () => { const b = live.current; b?.def.onEnd && b.node.dispatch(b.def.onEnd as never); }),
    ];
    return () => subs.forEach((x) => x.remove());
  }, [player, bound]);
  useEffect(() => { if (typeof playing === "boolean") (playing ? player.play() : player.pause()); }, [playing, player]);
  useEffect(() => { if (typeof seek === "number" && Number.isFinite(seek) && seek >= 0) jump(player, seek); }, [seek, player]);
  return <VideoView player={player} style={{ width: "100%", height }} nativeControls contentFit="contain" allowsPictureInPicture />;
};

/** Any URL, shown as what it is: YouTube → player, video, audio, image (GIFs animate), anything else → a link card.
 * Local files and the app's declared hosts load; other sites show a blocked card (links still open on tap). */
const YT = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/;
const kindOf = (u: string) =>
  YT.test(u) ? "youtube" : /\.(mp4|m4v|mov|webm|m3u8)(\?|#|$)/i.test(u) ? "video" : /\.(mp3|m4a|aac|wav|ogg|opus|flac)(\?|#|$)/i.test(u) ? "audio"
  : /^data:image|\.(png|jpe?g|gif|webp|avif|svg|bmp|heic)(\?|#|$)/i.test(u) ? "image" : "link";
const ICON = { youtube: "smart-display", video: "movie", audio: "music-note", image: "image", link: "open-in-new" };
const Media: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), url = node.string(def.url), still = useReduceMotion();
  if (!url) return null;
  const kind = kindOf(url), host = /^https?:/.test(url) ? new URL(url).hostname.replace(/^www\./, "") : "";
  const ok = kind === "youtube" ? allowed("https://www.youtube-nocookie.com", hosts) : loadable(url, hosts); // the YouTube player loads from youtube-nocookie.com
  if (kind === "link" || !ok)
    return (
      <Pressable disabled={kind !== "link"} onPress={() => openLink(url)} {...node.a11y}
        style={[{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: theme.radius, backgroundColor: c.raised }, node.style]}>
        {glyph(ICON[kind], 22, c.accent)}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: c.text, fontWeight: "600" }}>{node.string(def.title) || (kind === "link" ? tw("Open link") : tw("{kind} blocked: not in this app's hosts", { kind: kind[0].toUpperCase() + kind.slice(1) }))}</Text>
          <Text numberOfLines={1} style={{ color: c.muted, fontSize: theme.size.sm }}>{host || url}</Text>
        </View>
      </Pressable>
    );
  const h = node.number(def.height);
  if (kind === "youtube") {
    const id = YT.exec(url)![1], loop = node.bool(def.loop) && !still; // loop: starts at once and repeats until removed
    return <View style={[box(h ?? 220), node.style]} {...node.a11y}><Frame autoplay={loop} url={`https://www.youtube-nocookie.com/embed/${id}${loop ? `?autoplay=1&loop=1&playlist=${id}&playsinline=1` : ""}`} /></View>;
  }
  if (kind === "image") return <Image source={{ uri: url }} contentFit="contain" style={[box(h ?? 220), node.style]} accessibilityLabel={node.string(def.title)} />;
  return <View style={[{ borderRadius: theme.radius, overflow: "hidden", backgroundColor: c.black }, node.style]} {...node.a11y}><Player url={url} height={h ?? (kind === "audio" ? 64 : 220)} bind={kind === "video" ? { node, def } : undefined} /></View>;
};

/** OpenStreetMap asks apps to identify themselves; phones send no browser UA of their own. */
const OSM = { "User-Agent": "Utopia/1.0 (A2UI app runtime)" };
const T = 256, MAXLAT = 85.0511;
const merc = (lat: number, lng: number) => [(lng + 180) / 360, (1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2] as const; // 0..1 world coordinates
const coord = (v: unknown, max: number) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? (Math.abs(Number(v)) <= max ? Number(v) : NaN) : NaN);
/** Pins from a list: items without a valid lat and lng are skipped; `i` is the item's index in the list. */
export const mapPins = (rows: Record<string, unknown>[], latKey: string, lngKey: string) =>
  rows.flatMap((r, i) => { const lat = coord(r?.[latKey], MAXLAT), lng = coord(r?.[lngKey], 180); return Number.isFinite(lat) && Number.isFinite(lng) ? [{ i, lat, lng }] : []; });
/** Centre (0..1 world coordinates) and whole zoom that fit every pin in w x h with `pad` px around; one pin (or all at one spot) keeps `zoom`. */
export const fitView = (pins: { lat: number; lng: number }[], w: number, h: number, zoom = 14, pad = 36) => {
  const ps = pins.map((p) => merc(p.lat, p.lng)), xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), dx = x1 - x0, dy = y1 - y0;
  const fit = Math.min(dx ? Math.log2((w - 2 * pad) / (T * dx)) : Infinity, dy ? Math.log2((h - 2 * pad) / (T * dy)) : Infinity);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: Number.isFinite(fit) ? Math.max(0, Math.min(17, Math.floor(fit))) : zoom };
};
/** Map from OpenStreetMap tiles: a pin at `lat`, `lng`, `zoom`; or, with `data` (a list) + `latKey`, `lngKey`, `titleKey`, a pin per item, all fitted in view; tapping a pin runs `action` with that item. Tapping the map opens the full map. */
const Map: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), [w, setW] = useState(360), [sel, setSel] = useState(-1);
  const tiles = allowed("https://tile.openstreetmap.org/", hosts); // tiles load only if the app declares openstreetmap.org
  const many = def.data !== undefined, k = (n: unknown, d: string) => String(n ?? d);
  const rows = many ? list(node, def.data) : [], pins = many ? mapPins(rows, k(def.latKey, "lat"), k(def.lngKey, "lng")) : [{ i: 0, lat: node.number(def.lat) ?? 0, lng: node.number(def.lng) ?? 0 }];
  const H = many ? 260 : 180, one = many ? undefined : merc(pins[0].lat, pins[0].lng);
  const v = one ? { x: one[0], y: one[1], z: node.number(def.zoom) ?? 14 } : pins.length ? fitView(pins, w, H, node.number(def.zoom)) : { x: 0.5, y: 0.5, z: 0 };
  const n = 2 ** v.z, fx = v.x * n, fy = v.y * n, cols = many ? Math.ceil(w / T) + 2 : 3, rws = many ? Math.ceil(H / T) + 2 : 3;
  const tx = many ? Math.floor(fx - cols / 2) : Math.floor(fx) - 1, ty = many ? Math.floor(fy - rws / 2) : Math.floor(fy) - 1, px = (fx - tx) * T, py = (fy - ty) * T;
  const lat = pins[0]?.lat ?? 0, lng = pins[0]?.lng ?? 0, cLat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * v.y))) * 180) / Math.PI, cLng = v.x * 360 - 180;
  const open = () => void Linking.openURL(many ? `https://www.openstreetmap.org/#map=${v.z}/${cLat}/${cLng}` : `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${v.z}/${lat}/${lng}`);
  const title = (i: number) => String(rows[i]?.[k(def.titleKey, "name")] ?? "");
  return (
    <Pressable onPress={open} onLayout={(e) => many && setW(Math.round(e.nativeEvent.layout.width) || 360)}
      style={[{ height: H, borderRadius: theme.radius, overflow: "hidden", backgroundColor: c.raised }, node.style]} {...node.a11y} accessibilityLabel={many ? tw("Map with {length} pins", { length: pins.length }) : tw("Map at {lat}, {lng}", { lat, lng })}>
      <View style={{ position: "absolute", left: "50%", top: H / 2, width: cols * T, height: rws * T, marginLeft: -px, marginTop: -py, flexDirection: "row", flexWrap: "wrap" }}>
        {tiles && Array.from({ length: cols * rws }, (_, i) => { const x = tx + (i % cols), y = ty + Math.floor(i / cols); return y < 0 || y >= n ? <View key={i} style={{ width: T, height: T }} /> : <Image key={i} source={{ uri: `https://tile.openstreetmap.org/${v.z}/${((x % n) + n) % n}/${y}.png`, headers: OSM }} style={{ width: T, height: T }} />; })}
      </View>
      {many ? pins.map((p) => {
        const [mx, my] = merc(p.lat, p.lng);
        return (
          <Pressable key={p.i} accessibilityLabel={title(p.i) || tw("Pin {p1}", { p1: p.i + 1 })} onPress={() => { setSel(p.i); if (def.action) node.dispatch(def.action, { path: def.data, index: p.i }); }}
            style={{ position: "absolute", left: (mx - v.x) * n * T + w / 2 - 14, top: (my - v.y) * n * T + H / 2 - 28, width: 28, height: 28, zIndex: sel === p.i ? 2 : 1 }}>
            {glyph("map-marker", 28, sel === p.i ? c.accent : c.danger)}
          </Pressable>
        );
      }) : <View style={{ position: "absolute", left: "50%", top: H / 2, marginLeft: -14, marginTop: -28 }}>{glyph("map-marker", 28, c.danger)}</View>}
      {many && sel >= 0 && title(sel) !== "" && <Text numberOfLines={1} style={{ position: "absolute", left: 8, top: 8, maxWidth: "70%", paddingHorizontal: 8, paddingVertical: 3, borderRadius: theme.round.sm, overflow: "hidden", backgroundColor: c.raised, color: c.text, fontSize: theme.size.sm, fontWeight: "600" }}>{title(sel)}</Text>}
      <Text style={{ position: "absolute", right: 4, bottom: 2, fontSize: theme.size.xs, color: c.muted }}>{tiles ? "© OpenStreetMap" : tw("Map tiles blocked: not in this app's hosts")}</Text>
    </Pressable>
  );
};

/** Gradient container (expo-linear-gradient): `colors`, `child`. */
const Gradient: ComponentRenderer = ({ def, node }) => {
  const colors = (Array.isArray(node.resolve(def.colors)) ? (node.resolve(def.colors) as string[]) : [c.accent, c.series[4]]) as [string, string, ...string[]];
  return <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: theme.radius + 6, padding: 18 }, node.style]} {...node.a11y}>{node.child(def.child)}</LinearGradient>;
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
  const [now, setNow] = useState(Date.now()), to = Date.parse(node.string(def.to));
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ended = useRef(now >= to); // `action` runs once when it reaches zero: timers, game clocks
  useEffect(() => { if (now >= to && !ended.current && def.action) node.dispatch(def.action); ended.current = now >= to; }, [now, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const ms = Math.abs(to - now), parts: [number, string][] = [[Math.floor(ms / 864e5), tw("days")], [Math.floor(ms / 36e5) % 24, tw("hrs")], [Math.floor(ms / 6e4) % 60, tw("min")], [Math.floor(ms / 1e3) % 60, tw("sec")]];
  return (
    <View style={[{ gap: 6 }, node.style]} {...node.a11y}>
      <Title small node={node} t={def.label} />
      {isNaN(to) ? <Text style={{ color: c.muted }}>{tw("No date")}</Text> : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {parts.map(([v, u]) => <View key={u} style={{ flex: 1, backgroundColor: c.raised, borderRadius: theme.radius, padding: 10, alignItems: "center" }}><Text style={{ color: c.text, fontSize: theme.font.h1, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{v}</Text><Text style={{ color: c.muted, fontSize: theme.size.xs }}>{u}{to < now ? " " + tw("ago") : ""}</Text></View>)}
        </View>
      )}
    </View>
  );
};

/** Horizontal swipeable cards over a list: `data`, `imageKey`, `titleKey`, `captionKey`. */
const Carousel: ComponentRenderer = ({ def, node }) => {
  const k = (n: unknown, d: string) => String(n ?? d), ok = useLoadable();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={232} decelerationRate="fast" contentContainerStyle={{ gap: 12 }} style={node.style} {...node.a11y}>
      {list(node, def.data).map((r, i) => (
        <Pressable key={String(r.id ?? i)} onPress={() => def.action && node.dispatch(def.action)} style={{ width: 220, borderRadius: theme.radius + 4, overflow: "hidden", backgroundColor: c.raised }}>
          {r[k(def.imageKey, "image")] && ok(String(r[k(def.imageKey, "image")])) ? <Image source={{ uri: String(r[k(def.imageKey, "image")]) }} style={{ width: "100%", height: 130 }} /> : <View style={{ height: 130, alignItems: "center", justifyContent: "center", backgroundColor: PALETTE[i % PALETTE.length] + "33" }}><Text style={{ fontSize: theme.size.xl * 2 }}>{String(r.icon ?? "✨")}</Text></View>}
          <View style={{ padding: 10, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: c.text, fontWeight: "600" }}>{String(r[k(def.titleKey, "name")] ?? "")}</Text>
            {r[k(def.captionKey, "caption")] !== undefined && <Text numberOfLines={2} style={{ color: c.muted, fontSize: theme.size.sm }}>{String(r[k(def.captionKey, "caption")])}</Text>}
          </View>
        </Pressable>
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
  return <View style={[{ flexDirection: "row" }, node.style]} {...node.a11y}><View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: col + "22", borderRadius: theme.round.pill, paddingHorizontal: 10, paddingVertical: 3 }}>{def.icon ? glyph(node.string(def.icon), 13, col) : null}<Text style={{ color: col, fontSize: theme.size.sm, fontWeight: "600" }}>{node.string(def.text)}</Text></View></View>;
};

/** Ring gauge: `value` of `max` with a big center number. */
const Ring: ComponentRenderer = ({ def, node }) => {
  const max = node.number(def.max) ?? 100, v = Math.max(0, Math.min(max, node.number(def.value) ?? 0)), size = node.number(def.size) ?? 120;
  return (
    <View style={[{ alignItems: "center", gap: 6 }, node.style]} aria-label={`${Math.round((v / max) * 100)}%`} {...node.a11y} role="progressbar" aria-valuenow={+v.toFixed(2)}>
      <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <Svg width={size} height={size} style={{ position: "absolute" }}>{/* a plain drawing, not a chart: nothing in it takes a tap or a place in the tab order */}
          <Circle cx={size / 2} cy={size / 2} r={size / 2 - 6} stroke={c.solidRaised} strokeWidth={12} fill={c.solidSurface} />
          <Circle cx={size / 2} cy={size / 2} r={size / 2 - 6} stroke={tone(node.string(def.color)) ?? c.accent} strokeWidth={12} fill="none" strokeDasharray={`${(v / max) * 2 * Math.PI * (size / 2 - 6)} ${2 * Math.PI * (size / 2 - 6)}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </Svg>
        <Text style={{ color: c.text, fontSize: size / 5, fontWeight: theme.look.type.weight.num, fontFamily: theme.look.type.num, letterSpacing: theme.look.type.track("num", size / 5) }}>{Math.round((v / max) * 100)}%</Text>
      </View>
      <Title small node={node} t={def.label} />
    </View>
  );
};

export const KIT = { Waveform, Pad, Glyph, Plot, Calendar, TimeGrid, Heatmap, QR, Markdown, Lottie, Embed, Media, Video: Media, Map, Gradient, Glass, Confetti, Countdown, Carousel, Avatar, Badge, Ring };

