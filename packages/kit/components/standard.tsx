// The standard kit widgets (Plot, Calendar, Heatmap, QR, Markdown, Embed, Media, Map, TimeGrid, Pad, Waveform, Glyph): thin adapters over maintained libraries. They moved out of core (ADR 0110); catalogs draw them through KIT, core reaches them by name through the installed catalog.
import { glyph } from "@utopia/ui/glyph";
import { localDay, ymd } from "@utopia/util/date";

import { useVideoPlayer, VideoView } from "expo-video";
import { useReduceMotion } from "@utopia/core/motion";
import { Image } from "expo-image";
import QRCode from "react-native-qrcode-svg";
import { SvgXml } from "react-native-svg";
import { barcode, barcodeLoaded, barcodeReady } from "@utopia/blocks/barcode";
import { hostName } from "@utopia/blocks/draw";
import { parseNumber } from "@utopia/util/decimal";
import { tapOut } from "@utopia/util/openOut";
import { WebView } from "react-native-webview";
import { createElement, lazy, Suspense, useContext, useEffect, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { ComponentRenderer, NodeApi } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { BASE_URL } from "@utopia/util/baseUrl";
import { Ink } from "@utopia/core/look";
import { locale, w as tw } from "@utopia/core/host";
import { figures } from "./money";
import { TimeGrid } from "@utopia/kit/components/TimeGrid";
import { fitLabels, underPoint } from "./chartLabels";
import { headed } from "./headed";
import { monthLabels, niceTicks, shortDate } from "@utopia/core/chartScale";
import { sinceWeekStart, weekStart } from "@utopia/util/week";
import { answer, ASSETS, bridgedPage, EMBED_PAGE, STAYS, type Bridged } from "@utopia/runtime/bridge";
import { authorise } from "@utopia/runtime/perms";
import type { Region } from "@utopia/native/regions";
import { KitBridge, KitHosts, OnFill, Title, allowed, list, loadable, tone, } from "@utopia/core/kit";


const c = theme.color, web = Platform.OS === "web";
/** A library component that loads the first time one shows (charts, the calendar), so they stay out of the app's first load. */
function later<C>(load: () => Promise<C>): C {
  const L = lazy(async () => ({ default: (await load()) as unknown as ComponentType<object> }));
  return ((p: object) => <Suspense fallback={null}><L {...p} /></Suspense>) as unknown as C;
}
const charts = () => import("react-native-gifted-charts");
const G = { PieChart: later(() => charts().then((m) => m.PieChart)), RadarChart: later(() => charts().then((m) => m.RadarChart)), BarChart: later(() => charts().then((m) => m.BarChart)), PopulationPyramid: later(() => charts().then((m) => m.PopulationPyramid)), LineChart: later(() => charts().then((m) => m.LineChart)) };
const Pad = later(() => import("./pads").then((m) => m.Pad)), Waveform = later(() => import("./pads").then((m) => m.Waveform));
const Cal = later(() => import("react-native-calendars").then((m) => m.Calendar));
const inert = (v: unknown) => { if (web) (v as Element | null)?.setAttribute("inert", ""); };
const PALETTE = c.series;
/** The colours an app may name (a file never carries a hex): the meaning colours, text, and the eight chart colours `series0`..`series7`. Data may still hold a hex (a person's own choice). */
const Glyph: ComponentRenderer = ({ def, node }) => {
  const ink = useContext(Ink), on = useContext(OnFill), name = node.string(def.color), shade = ink ? ({ accent: ink.accent, muted: ink.muted, text: ink.text } as Record<string, string>)[name] : undefined; // a bar with its own fill has its own ink
  return <View style={node.style} role={node.a11y["aria-label"] ? "img" : undefined} {...node.a11y}>{glyph(node.string(def.name), node.number(def.size) ?? 24, shade ?? tone(name) ?? on ?? c.accent)}</View>;
};

/** A charted value: a number field stores what was typed ("72,5", "1,250"). */
const num = (x: unknown) => (typeof x === "string" ? parseNumber(x, { locale: locale() }) : Number(x)) || 0;

/** 1250 → 1.3k, 2000000 → 2M: y labels stay short enough to never truncate. */
const short = (l: string) => { const n = Number(l), a = Math.abs(n); return a >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(+n.toFixed(1)); };

/** What one bar of a stack is made of. */
const stackOf = (keys: unknown) => (r: Record<string, unknown>) => (Array.isArray(keys) ? keys : []).map((k) => num(r[String(k)]));
/** The value axis: what each bar adds up to, on whole steps where only whole things are counted. */
const scaleOf = (variant: string, stacks: number[][], data: { value: number }[]) => { const parts = variant === "stacked" ? stacks : data.map((d) => [d.value]); return niceTicks(Math.max(0, ...parts.map((p) => p.reduce((x, y) => x + y, 0))), parts.flat().every(Number.isInteger)); };
/** Bars in a chart `w` wide, one `slot` each, with room for the half of the first name that reaches left of its bar. */
const barsOf = (w: number, names: string[], scale: ReturnType<typeof niceTicks>) => {
  const lead = Math.max(18, Math.min(60, (names[0]?.length ?? 0) * theme.size.xs * 0.3 - 8)), slot = (w - 62 - lead) / Math.max(1, names.length), barWidth = Math.min(28, slot * 0.6);
  return { slot, adjustToWidth: false, initialSpacing: lead, barWidth, spacing: slot - barWidth, maxValue: scale.max, noOfSections: scale.sections, stepValue: scale.step };
};

/** Charts via react-native-gifted-charts. variant: line|area|bar|stacked|pie|donut|radar|pyramid. */
const Plot: ComponentRenderer = ({ def, node }) => {
  const [w, setW] = useState(300), still = useReduceMotion();
  const lk = String(def.labelKey ?? "label"), vk = String(def.valueKey ?? "value"), v = def.variant === "columns" ? "bar" : String(def.variant ?? "line"); // "columns": what many apps call bars
  const all = list(node, def.data), line = v === "line" || v === "area";
  const rows = all.length > 60 && line ? Array.from({ length: 60 }, (_, i) => all[Math.round((i * (all.length - 1)) / 59)]) : all.slice(0, 60); // a long line is thinned and keeps its ends; other charts say what they leave out
  const every = Math.ceil(rows.length / 6); // long series: label every few points so labels never collide
  const data = rows.map((r, i) => ({ value: num(r[vk]), label: rows.length > 12 && i % every ? "" : shortDate(String(r[lk] ?? ""), locale()), text: String(r[lk] ?? ""), color: PALETTE[i % PALETTE.length], frontColor: c.accent }));
  const cur = def.currency === undefined ? "" : node.string(def.currency), ring = w > 520 ? 84 : 70;
  const { fmt, total: centre } = figures(data.map((d) => d.value), cur, locale());
  const axis = { xAxisTextNumberOfLines: 2,  xAxisLabelTextStyle: { color: c.muted, fontSize: theme.size.xs }, yAxisTextStyle: { color: c.muted, fontSize: theme.size.xs }, rulesColor: c.border, xAxisColor: c.border, yAxisColor: c.border, noOfSections: 4, yAxisLabelWidth: 36, formatYLabel: short, height: 160, isAnimated: !still && Platform.OS !== "ios" /* the library fades the names under a chart in, and on iPhone they stayed nearly invisible */, width: w - 44, adjustToWidth: true, initialSpacing: 18, endSpacing: 18 };
  const names = rows.map((r) => shortDate(String(r[lk] ?? ""), locale())), stack = stackOf(def.keys), n = data.length;
  const scale = scaleOf(v, rows.map(stack), data), { slot, ...bars } = barsOf(w, names, scale);
  const spacing = n > 1 ? Math.max(8, (w - 44 - 36 - 60) / (n - 1)) : 40; // between a line chart's points
  const xs = fitLabels(names, v === "bar" ? slot : spacing, theme.size.xs), keyed = v === "bar" && data.some((d) => d.value < 0); // bars below zero cover names on the axis: the key under the chart names them, by colour
  const fitted = data.map((d, i) => ({ ...d, ...(keyed ? { label: "", frontColor: d.color } : xs[i]), ...(v === "bar" && xs[i].labelWidth && { labelTextStyle: [axis.xAxisLabelTextStyle, { textAlign: "center" as const, transform: [{ translateX: (bars.barWidth - xs[i].labelWidth!) / 2 }] }] }) })); // a label starts at its bar's left edge: centre it under the bar
  const lineAxis = { ...axis, maxValue: scale.max, noOfSections: scale.sections, stepValue: scale.step, initialSpacing: 26, endSpacing: 34, adjustToWidth: false, spacing, xAxisLabelTextStyle: { color: c.muted, fontSize: theme.size.xs, ...underPoint(xs.find((x) => x.labelWidth)?.labelWidth ?? 52, spacing) } }; // round ticks, the first and last label inside the box, the series across it
  const sides = rows.map((r) => ({ left: num(r[String(def.leftKey ?? "left")]), right: num(r[String(def.rightKey ?? "right")]), yAxisLabel: String(r[lk] ?? "") }));
  if (!rows.length || (v === "pyramid" ? sides.every((s) => !s.left && !s.right) : v !== "stacked" && data.every((d) => !d.value))) return <View style={node.style} {...node.a11y}><Title node={node} t={def.title} /><Text style={{ color: c.muted, fontSize: theme.size.md, paddingVertical: theme.space(3) }}>{tw("Nothing to chart yet")}</Text></View>; // an empty list is a sentence, not a bare axis
  const key = (
        <View style={{ gap: theme.space(2), flex: 1, minWidth: 160 }}>{data.map((d, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2) }}>
            <View style={{ width: 10, height: 10, borderRadius: theme.round.pill, backgroundColor: d.color }} />
            <Text numberOfLines={2} style={{ flex: 1, color: c.text, fontSize: theme.size.md }}>{d.label}</Text>
            <Text style={{ color: c.muted, fontSize: theme.size.md, fontVariant: ["tabular-nums"] }}>{fmt(d.value)}</Text>
          </View>))}</View>
  );
  const chart =
    v === "pie" || v === "donut" ? (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
        <View role="img" aria-label={`${node.string(def.title)} ${v === "donut" ? centre : ""}`.trim() || undefined}><View ref={inert} /* the library makes the ring a Tab stop that does nothing */>
        <G.PieChart data={data} donut={v === "donut"} radius={ring} innerRadius={Math.round(ring * 0.66)} innerCircleColor={c.solidSurface} isAnimated={!still}
          centerLabelComponent={v === "donut" ? () => <Text numberOfLines={1} style={{ color: c.text, fontSize: Math.max(11, Math.min(theme.size.xl, Math.floor((ring * 1.3 - 4) / (Math.max(1, centre.length) * 0.62)))), fontWeight: "700", fontVariant: ["tabular-nums"] }}>{centre}</Text> : undefined} />
        </View></View>
        {key}
      </View>
    ) : v === "radar" ? (
      <G.RadarChart data={data.map((d) => d.value)} labels={data.map((d) => d.label)} labelConfig={{ stroke: c.muted, fontSize: theme.size.xs }} polygonConfig={{ fill: c.accent, stroke: c.accent, opacity: 0.4 }} gridConfig={{ stroke: c.border, fill: "transparent" }} chartSize={220} />
    ) : v === "stacked" ? (
      <G.BarChart {...axis} {...bars} stackData={rows.map((r) => ({ label: String(r[lk] ?? ""), stacks: stack(r).map((value, i) => ({ value, color: PALETTE[i % PALETTE.length] })) }))} barBorderRadius={4} />
    ) : v === "pyramid" ? (
      <G.PopulationPyramid data={sides} height={200} />
    ) : v === "bar" ? (
      <G.BarChart {...axis} {...bars} data={fitted} barBorderRadius={4} frontColor={c.accent} />
    ) : (
      // curveType 1 (quadratic) stays between its points; the cubic default dips under 0 after a fall and rises over the highest value
      <G.LineChart {...lineAxis} data={fitted} curved curveType={1} areaChart={v === "area"} color={c.accent} thickness={3} startFillColor={c.accent} endFillColor={c.bg} startOpacity={0.5} endOpacity={0} dataPointsColor={c.accent} hideRules={false} />
    );
  // the bars and points do nothing when tapped, but the library makes each a Tab stop: the chart is one picture that says its values. A line too long for its box stays live, to scroll.
  const picture = v !== "pie" && v !== "donut" && ((v !== "line" && v !== "area") || spacing > 8);
  const says = [node.string(def.title), v === "stacked" || v === "pyramid" ? data.map((d) => d.text).join(", ") : data.slice(0, 12).map((d) => `${shortDate(d.text, locale())} ${fmt(d.value)}`).join(", ") + (data.length > 12 ? "…" : "")].filter(Boolean).join(": ");
  return <View onLayout={(e) => e.nativeEvent.layout.width > 0 && setW(e.nativeEvent.layout.width)} /* a hidden screen measures 0: keep the last width */ style={[{ gap: 8, overflow: "hidden" }, node.style]} {...node.a11y}><Title node={node} t={def.title} />{data.length ? (picture ? <View role="img" aria-label={says}><View ref={inert}>{chart}</View></View> : chart) : <Text style={{ color: c.muted }}>{tw("No data yet")}</Text>}{keyed ? key : null}{!line && all.length > rows.length ? <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{tw("Showing the first {shown} of {total} points", { shown: rows.length, total: all.length })}</Text> : null}</View>;
};

/** A day's button is a finger wide where the month has room, else its own seventh (never over the next day); the room between the weeks is taken off again, so the month is as tall as before. */
const dayCells = () => ({
  "stylesheet.day.basic": { base: { width: "100%", maxWidth: theme.minTarget, height: theme.minTarget, alignItems: "center", justifyContent: "center" }, text: { marginTop: 0, fontSize: theme.size.md, color: c.text }, selected: { backgroundColor: c.accent, borderRadius: theme.minTarget / 2 } },
  "stylesheet.calendar.main": { week: { marginVertical: 1, flexDirection: "row", justifyContent: "space-around" } }
});
/** The day a dated value falls on here: a moment with a zone ("…Z") is turned to local time, anything else is read as written. */
const dayOf = (s: string) => (/T.*(Z|[+-]\d\d:?\d\d)$/.test(s) && Date.parse(s) ? localDay(Date.parse(s)) : s.slice(0, 10));
/** Month calendar (react-native-calendars) with dots on every item's `dateKey` day; tapping a day writes it to `value`. */
const Calendar: ComponentRenderer = ({ def, node }) => {
  const key = String(def.dateKey ?? "date"), picked = node.string(def.value), month = def.month ? node.string(def.month).slice(0, 10) : undefined; // `month`: a day in the month shown, fixed (a year's twelve, say)
  const [away, setAway] = useState(false), [back, setBack] = useState(0), today = ymd(new Date()); // turned to another month; how often Today brought this one back
  const marked: Record<string, object> = {};
  for (const r of list(node, def.data)) if (typeof r[key] === "string") marked[dayOf(r[key] as string)] = { marked: true, dotColor: c.accent };
  if (picked) marked[picked.slice(0, 10)] = { ...marked[picked.slice(0, 10)], selected: true, selectedColor: c.accent };
  return (
    <View style={[{ borderRadius: theme.radius, overflow: "hidden" }, node.style]} {...node.a11y}>
      <Cal key={month ?? back} firstDay={weekStart()} current={month ?? (back ? today : undefined)} onMonthChange={(m: { dateString: string }) => setAway(m.dateString.slice(0, 7) !== today.slice(0, 7))} hideArrows={!!month} disableMonthChange={!!month} renderArrow={(to: "left" | "right") => <View role="button" aria-label={to === "left" ? tw("Previous month") : tw("Next month")} style={{ width: theme.minTarget, height: theme.minTarget, margin: -10, alignItems: "center", justifyContent: "center" }}>{glyph(to === "left" ? "chevron-left" : "chevron-right", 24, c.accent)}</View>} markedDates={marked} onDayPress={(d: { dateString: string }) => (node.write(def.value, d.dateString), def.action && node.dispatch(def.action))}
        theme={{ calendarBackground: c.solidSurface, dayTextColor: c.text, monthTextColor: c.text, textDisabledColor: c.border, todayTextColor: c.accent, arrowColor: c.accent, textSectionTitleColor: c.muted, selectedDayTextColor: c.accentText, ...dayCells() } as object} />
      {away && !month ? <Pressable role="button" onPress={() => (setAway(false), setBack(back + 1))} style={{ minHeight: theme.minTarget, alignItems: "center", justifyContent: "center", backgroundColor: c.solidSurface }}><Text style={{ color: c.accent, fontSize: theme.size.md, fontWeight: "700" }}>{tw("Today")}</Text></Pressable> : null}
    </View>
  );
};

/** GitHub-style contribution heatmap of a dated list over `weeks` weeks, ending today or on `end`. */
const Heatmap: ComponentRenderer = ({ def, node }) => {
  const [wide, setWide] = useState(0), gap = 3, label = 30, base = node.number(def.weeks) ?? 17;
  const weeks = wide ? Math.max(base, Math.min(52, Math.floor((wide - label + gap) / (22 + gap)))) : base; // a wide box shows more weeks rather than bigger cells
  const key = String(def.dateKey ?? "date"), counts: Record<string, number> = {};
  for (const r of list(node, def.data)) if (typeof r[key] === "string") counts[dayOf(r[key] as string)] = (counts[dayOf(r[key] as string)] ?? 0) + 1;
  const max = Math.max(1, ...Object.values(counts)), end = def.end ? new Date(`${node.string(def.end).slice(0, 10)}T12:00`) : new Date(), start = new Date(end); // `end`: the last day shown (a year ahead, say); default today
  start.setDate(end.getDate() - sinceWeekStart(end) - (weeks - 1) * 7);
  const day = (w: number, d: number) => { const t = new Date(start); t.setDate(start.getDate() + w * 7 + d); return t; };
    const cell = wide ? Math.max(9, Math.min(28, Math.floor((wide - label - (weeks - 1) * gap) / weeks))) : 14; // cells fill their box, up to a size that stays a cell
  const names = Array.from({ length: 7 }, (_, d) => day(0, d).toLocaleDateString(locale(), { weekday: "short" }));
  const months = monthLabels(Array.from({ length: weeks }, (_, w) => { const m = day(w, 0).getMonth(); return w === 0 || m !== day(w - 1, 0).getMonth() ? day(w, 0).toLocaleDateString(locale(), { month: "short" }) : ""; })); // a label only with room: never cut to "J…"
  const from = ymd(start), to = ymd(end), shown = Object.entries(counts).filter(([k]) => k >= from && k <= to).sort((a, b) => b[1] - a[1]);
  const total = shown.reduce((n, [, v]) => n + v, 0), [best, most] = shown[0] ?? [];
  const summary = best ? tw("{from} to {to}: {total} entries, most on {best} ({most})", { from, to, total, best, most }) : tw("{from} to {to}: nothing yet", { from, to }); // one summary: a label per day buries the page
  return (
    <View onLayout={(e) => setWide(e.nativeEvent.layout.width)} style={[{ gap: theme.space(2) }, node.style]} {...node.a11y}>
      <Title node={node} t={def.title} />
      <View role="img" accessible accessibilityLabel={summary} style={{ flexDirection: "row", gap }}>
        <View style={{ width: label - gap, gap, paddingTop: theme.size.xs + gap + 4 }}>
          {names.map((n, d) => <View key={d} style={{ height: cell, justifyContent: "center" }}>{d % 2 === 1 ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: theme.size.xs }}>{n}</Text> : null}</View>)}
        </View>
        {Array.from({ length: weeks }, (_, w) => (
          <View key={w} style={{ gap, width: cell }}>
            <Text numberOfLines={1} ellipsizeMode="clip" style={{ height: theme.size.xs + 4, color: c.muted, fontSize: theme.size.xs, width: Math.max(cell * 3, 34), maxWidth: Math.max(cell * 3, 34), lineHeight: theme.size.xs + 4 }}>{months[w]}</Text>
            {Array.from({ length: 7 }, (_, d) => { const t = day(w, d), n = counts[ymd(t)] ?? 0;
              return <View key={d} style={{ width: cell, height: cell, borderRadius: Math.min(4, cell / 4), backgroundColor: t > end ? "transparent" : n ? c.accent : c.raised, opacity: n ? 0.35 + 0.65 * (n / max) : 1 }} />; })}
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

/** `linkAction`: a tapped link that isn't a web, mail or phone one (a relative page link) writes itself to `link` and runs it; those three open as usual. */
const Markdown: ComponentRenderer = ({ def, node }) => <View style={node.style} {...node.a11y}>{headed(node.string(def.text), undefined, def.linkAction ? (u) => !/^(https?|mailto|tel):/i.test(u) && (def.link !== undefined && node.write(def.link, u), node.dispatch(def.linkAction), true) : undefined)}</View>;

const box = (height: number) => ({ height, borderRadius: theme.radius, overflow: "hidden" as const, backgroundColor: c.raised });
/** A web frame contacts its host only after the person taps the poster; then a player starts on that same tap. */
const Frame = ({ url }: { url: string }) => {
  const [on, setOn] = useState("");
  if (on === url) return <Loaded url={url} />;
  const said = tw("Load content from {hosts}", { hosts: hostName(url).replace(/^www\./, "") });
  return (
    <Pressable role="button" aria-label={said} onPress={() => setOn(url)} style={{ flex: 1, width: "100%", alignItems: "center", justifyContent: "center", gap: 8, padding: 12 }}>
      {glyph("play-circle-outline", 48, c.accent)}
      <Text style={{ color: c.muted, fontSize: theme.size.sm, textAlign: "center" }}>{said}</Text>
    </Pressable>
  );
};
const Loaded = ({ url }: { url: string }) =>
  web ? createElement("iframe", { src: url, style: { border: 0, width: "100%", height: "100%" }, sandbox: `allow-scripts allow-same-origin allow-popups${document.createElement("iframe").sandbox?.supports?.("allow-presentation") ? " allow-presentation" : ""}` /* WebKit on Linux rejects it */, allow: "autoplay; encrypted-media; fullscreen; picture-in-picture" })
    : <WebView source={{ uri: url, headers: { Referer: `${new URL(url).origin}/` } }} allowsInlineMediaPlayback allowsFullscreenVideo mediaPlaybackRequiresUserAction={false}
      originWhitelist={["https://*", "utopia:*"]} onShouldStartLoadWithRequest={(r) => !r.url.startsWith("utopia:")} />; // a page never opens Utopia's own links (runlink.ts); other schemes still go to their apps
/** A page the app carries itself (`html`), offline: it talks to the app through window.utopia (utopia/bridge.ts). A web page from a host stays display-only: it never gets the app's data. */
const PageWeb = ({ html, rt }: { html: string; rt: Bridged | null }) => {
  const ref = useRef<{ contentWindow: Window | null }>(null), link = useRef<{ from: Window; port: MessagePort } | null>(null);
  useEffect(() => { // ADR 0107: only the port our own page hands over first is heard or answered; what the frame's window posts later (a page it navigated to) is not
    const serve = (port: MessagePort) => { port.onmessage = (e) => void answer(rt, e.data).then((r) => r && port.postMessage(r)); };
    if (link.current) serve(link.current.port);
    const on = (e: MessageEvent) => {
      const from = ref.current?.contentWindow, port = e.ports?.[0];
      if (!from || e.source !== from || e.data?.utopiaEmbed !== 1 || !port || link.current?.from === from) return;
      link.current = { from, port };
      serve(port);
      port.postMessage({ utopiaEmbed: 1, html });
    };
    globalThis.addEventListener("message", on);
    return () => globalThis.removeEventListener("message", on);
  }, [rt, html]);
  return <iframe key={html} ref={ref as never} src={`${BASE_URL}/${EMBED_PAGE}`} sandbox="allow-scripts" style={{ border: 0, width: "100%", height: "100%" }} />; // static page of this site with its own policy (a srcdoc frame inherits the app's); no allow-same-origin: the page can't touch the app
};
const PageNative = ({ doc, rt }: { doc: string; rt: Bridged | null }) => {
  const ref = useRef<{ injectJavaScript(js: string): void }>(null);
  return <WebView ref={ref as never} source={{ html: doc }} {...STAYS}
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
    return <View style={[box(node.number(def.height) ?? 220), node.style]} {...node.a11y}>{web ? <PageWeb html={html} rt={rt} /> : <PageNative doc={bridgedPage(html)} rt={rt} />}</View>;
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
/** A link a component offers, opened when the person taps it. */
const tapLink = (url: string) => void (authorise("", "link", url) ?? tapOut(url));
const ICON = { youtube: "smart-display", video: "movie", audio: "music-note", image: "image", link: "open-in-new" };
/** What Record writes while it runs; an app closed at that moment may have kept only this word, with no sound behind it. */
const MediaOrWord: ComponentRenderer = (p) =>
  p.node.string(p.def.url) === "recording" ? <Text style={[{ color: c.muted, fontSize: theme.size.sm, padding: 12 }, p.node.style]} {...p.node.a11y}>{tw("Recording not finished")}</Text> : <Media {...p} />;
const Media: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), url = node.string(def.url), still = useReduceMotion();
  if (!url) return null;
  const kind = kindOf(url), host = /^https?:/.test(url) ? hostName(url).replace(/^www\./, "") : "";
  const ok = kind === "youtube" ? allowed("https://www.youtube-nocookie.com", hosts) : loadable(url, hosts); // the YouTube player loads from youtube-nocookie.com
  if (kind === "link" || !ok)
    return (
      <Pressable disabled={kind !== "link"} onPress={() => tapLink(url)} {...node.a11y}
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
    return <View style={[box(h ?? 220), node.style]} {...node.a11y}><Frame url={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1${loop ? `&loop=1&playlist=${id}&playsinline=1` : ""}`} /></View>;
  }
  if (kind === "image") return <Image source={{ uri: url }} contentFit="contain" style={[box(h ?? 220), node.style]} accessibilityLabel={node.string(def.title)} />;
  return <View style={[{ borderRadius: theme.radius, overflow: "hidden", backgroundColor: c.black }, node.style]} {...node.a11y}><Player url={url} height={h ?? (kind === "audio" ? 64 : 220)} bind={kind === "video" ? { node, def } : undefined} /></View>;
};

/** OpenStreetMap asks apps to identify themselves; phones send no browser UA of their own. A browser does, and with this header Safari asks the tile server first, which refuses. */
const OSM = { "User-Agent": "Utopia/1.0 (A2UI app runtime)" };
export const TILES = "https://tile.openstreetmap.org/";
/** Whether a Map may load its pictures (`listed`: the app lists the address), what its corner says when not, and what stands under it. The shell answers (src/shellui/maps.tsx). */
export const Maps: { useMap: (listed: boolean) => { tiles: boolean; note: string; foot?: ReactNode } } = { useMap: (listed) => ({ tiles: listed, note: tw("Map unavailable") }) };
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
/** A map part the app saved for use without a network (native mapRegionAdd), as Map draws it: its zooms, whose map it is, and the saved tiles in view ("z/x/y" → address). */
const useRegion = (rt: Bridged | null, name: string) => {
  const [region, setRegion] = useState<Region | null>(null), [urls, setUrls] = useState<Record<string, string>>({}), [keys, setKeys] = useState("");
  useEffect(() => { let gone = false; if (name && rt) void Promise.resolve(rt.native("mapRegions", {})).then((l) => !gone && setRegion((l as Region[]).find((x) => x.name === name) ?? null), () => undefined); return () => { gone = true; }; }, [rt, name]); // refused: the usual map
  useEffect(() => {
    let gone = false, got: string[] = [];
    const free = () => got.filter((u) => u.startsWith("blob:")).forEach((u) => URL.revokeObjectURL(u));
    if (region && keys) void import("@utopia/native/regions").then((m) => m.tileUrls(region.dir, keys.split(" "))).then((u) => { got = Object.values(u); if (gone) free(); else setUrls(u); });
    return () => { gone = true; free(); };
  }, [region, keys]);
  return { region, urls, look: setKeys };
};
/** A map with what stands under it: both in the place, and the size, the app gave the map. */
const withFoot = (map: (style?: NodeApi["style"]) => ReactElement, style: NodeApi["style"], foot: ReactNode) => (foot ? <View style={style}>{map()}{foot}</View> : map(style));
/** Map from OpenStreetMap tiles: a pin at `lat`, `lng`, `zoom`; or, with `data` (a list) + `latKey`, `lngKey`, `titleKey`, a pin per item, all fitted in view; tapping a pin runs `action` with that item. Tapping the map opens the full map. `region`: the name of a saved part, drawn instead of the network's tiles. */
const Map: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), rt = useContext(KitBridge), [w, setW] = useState(360), [sel, setSel] = useState(-1), { region, urls, look } = useRegion(rt, def.region === undefined ? "" : node.string(def.region));
  const may = Maps.useMap(allowed(TILES, hosts)), tiles = !region && may.tiles, foot = region ? undefined : may.foot, asking = foot && !tiles;
  const many = def.data !== undefined, k = (n: unknown, d: string) => String(n ?? d);
  const rows = many ? list(node, def.data) : [], pins = many ? mapPins(rows, k(def.latKey, "lat"), k(def.lngKey, "lng")) : [{ i: 0, lat: node.number(def.lat) ?? 0, lng: node.number(def.lng) ?? 0 }];
  const H = many ? 260 : 180, one = many ? undefined : merc(pins[0].lat, pins[0].lng);
  const fit = one ? { x: one[0], y: one[1], z: node.number(def.zoom) ?? 14 } : pins.length ? fitView(pins, w, H, node.number(def.zoom)) : { x: 0.5, y: 0.5, z: 0 }, v = region ? { ...fit, z: Math.min(region.maxZoom, Math.max(region.minZoom, fit.z)) } : fit;
  const n = 2 ** v.z, fx = v.x * n, fy = v.y * n, cols = many ? Math.ceil(w / T) + 2 : 3, rws = many ? Math.ceil(H / T) + 2 : 3;
  const tx = many ? Math.floor(fx - cols / 2) : Math.floor(fx) - 1, ty = many ? Math.floor(fy - rws / 2) : Math.floor(fy) - 1, px = (fx - tx) * T, py = (fy - ty) * T;
  const tile = (i: number) => { const x = tx + (i % cols), y = ty + Math.floor(i / cols); return y < 0 || y >= n ? "" : `${v.z}/${((x % n) + n) % n}/${y}`; }, keys = region ? Array.from({ length: cols * rws }, (_, i) => tile(i)).filter(Boolean).join(" ") : "";
  useEffect(() => look(keys), [keys, look]);
  const lat = pins[0]?.lat ?? 0, lng = pins[0]?.lng ?? 0, cLat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * v.y))) * 180) / Math.PI, cLng = v.x * 360 - 180;
  const open = () => tapLink(many ? `https://www.openstreetmap.org/#map=${v.z}/${cLat}/${cLng}` : `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${v.z}/${lat}/${lng}`);
  const title = (i: number) => String(rows[i]?.[k(def.titleKey, "name")] ?? "");
  return withFoot((style) => (
    <Pressable onPress={asking ? undefined : open} onLayout={(e) => many && setW(Math.round(e.nativeEvent.layout.width) || 360)}
      style={[{ height: H, borderRadius: theme.radius, overflow: "hidden", backgroundColor: c.raised }, style]} {...node.a11y} accessibilityLabel={many ? tw("Map with {length} pins", { length: pins.length }) : tw("Map at {lat}, {lng}", { lat, lng })}>
      <View style={{ position: "absolute", left: "50%", top: H / 2, width: cols * T, height: rws * T, marginLeft: -px, marginTop: -py, flexDirection: "row", flexWrap: "wrap" }}>
        {(tiles || region) && Array.from({ length: cols * rws }, (_, i) => { const t = tile(i), uri = region ? urls[t] : t && `${TILES}${t}.png`; return uri ? <Image key={i} source={{ uri, ...(!region && Platform.OS !== "web" && { headers: OSM }) }} style={{ width: T, height: T }} /> : <View key={i} style={{ width: T, height: T }} />; })}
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
      {!asking && <Text style={{ position: "absolute", right: 0, bottom: 0, maxWidth: "100%", paddingHorizontal: 6, paddingVertical: 2, fontSize: theme.size.xs, color: c.text, backgroundColor: c.surface }}>{region ? region.attribution : tiles ? "© OpenStreetMap" : may.note}</Text>}
    </Pressable>
  ), node.style, foot);
};

export const KIT = { Waveform, Pad, Glyph, Plot, Calendar, TimeGrid, Heatmap, QR, Markdown, Embed, Media: MediaOrWord, Video: Media, Map };

