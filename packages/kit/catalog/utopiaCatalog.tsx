import { Pressable, Text, View } from "react-native";
import { useExplain } from "@utopia/core/ExplainSheet";
import { CATALOG_ID } from "@utopia/runtime/package";
import { basicRendererCatalog } from "./basicCatalog";
import type { ComponentRenderer, NodeApi, RendererCatalog } from "@utopia/core/Surface";
import { Board } from "../components/board";
import { withMotion } from "@utopia/core/animate";
import { renderers as kitRenderers, frameCatalog } from "@utopia/kit";
import { DRAW } from "@utopia/kit/components/draw";
import { CAP_RENDERERS } from "../capabilities/index.gen";
import { KIT } from "../components/standard";
import { orElsewhere } from "../components/OrElsewhere";
import { Sketch } from "../components/richtext";
import { theme } from "@utopia/theme/theme";
import { panelStyle } from "@utopia/ui/panel";
import { useContext, useState } from "react";
import { InWidget, useAccent, useTileSize } from "@utopia/core/look";
import { money } from "../components/money";
import { glyph } from "@utopia/ui/glyph";
import { locale, w as tw } from "@utopia/core/host";

const c = theme.color, ty = theme.look.type;

const longWord = (label: string) => Math.max(0, ...label.split(/[\s-]+/).map((x) => [...x].length));
/** A label in a tile `wide` across (0: not measured yet), a widget's as it is: it gets smaller before its longest word breaks. */
const labelSize = (label: string, wide: number, widget: unknown) => wide && !widget ? Math.min(theme.size.sm, Math.max(9, (wide - theme.space(8) - 2) / (longWord(label) || 1) / (ty.upper ? 0.78 : 0.6))) : theme.size.sm;

/** Big number with a label: `{label, value, caption?, currency?}`. A short caption ("$", "km") reads as the value's unit. `currency` (an ISO code like "EUR", or "auto" for the device's) shows a numeric `value` as money, with its symbol. */
const Stat: ComponentRenderer = ({ def, node }) => {
  const inW = useContext(InWidget), cap = def.caption === undefined ? "" : node.string(def.caption), unit = cap.length <= 4, ex = useExplain(def.value), explain = inW?.open ?? ex; // a total you can tap: "how this was worked out"; in a widget, a tap opens its app
  const Box = explain ? Pressable : View, shown = def.currency === undefined ? node.string(def.value) : money(node.string(def.value), node.string(def.currency), locale());
  const [wide, setWide] = useState(0), em = [...shown].reduce((n, ch) => n + (/[\p{L}\p{N}$]/u.test(ch) ? 0.7 : 0.4), 0) || 1;
  const cap_ = inW ? Math.round(Math.min(inW.h * 0.55, theme.font.h1 * 1.5)) : theme.font.h1, size = wide ? Math.max(16, Math.min(cap_, Math.floor((wide - (inW ? 0 : theme.space(8)) - 4 - (unit && cap ? (cap.length + 1) * theme.size.md * 0.6 : 0)) / em))) : cap_; // a long figure shrinks to fit its tile with its unit beside it, never past the edge
  const label = node.string(def.label), small = labelSize(label, wide, inW);
  useTileSize(Math.max(shown.length, Math.floor(longWord(label) * 0.7))); // the grid picks its columns from the longest figure, or a label's longest word: a word of ten letters breaks in a third of a phone
  return (
  <Box {...(explain ? { onPress: explain, role: "button", ...(inW?.open ? {} : { accessibilityHint: tw("Shows how this was worked out") }) } : {})} onLayout={(e) => setWide(e.nativeEvent.layout.width)} style={[inW ? { minWidth: 0, flexGrow: 1, justifyContent: "flex-end" } : [panelStyle("card"), { paddingVertical: theme.space(3.5), paddingHorizontal: theme.space(4), minWidth: 96, flexGrow: 1, overflow: "hidden" }], node.style, { flexBasis: "auto" }]} {...node.a11y}>
    <Text numberOfLines={2} style={{ color: c.muted, fontSize: small, fontWeight: ty.weight.label, fontFamily: ty.label, ...(ty.upper && { textTransform: "uppercase" as const, letterSpacing: ty.track("label", small) }) }}>{label}</Text>
    <Text maxFontSizeMultiplier={1} /* it fills its tile already */ style={{ color: c.text, fontSize: size, lineHeight: Math.round(size * 1.15), fontWeight: ty.weight.num, fontFamily: ty.num, letterSpacing: ty.track("num", size), fontVariant: ["tabular-nums"] }}>
      {shown}
      {unit && cap ? <Text style={{ color: c.muted, fontSize: theme.size.md, fontWeight: "600" }}>{`\u00a0${cap}`}</Text> : null}
    </Text>
    {cap && !unit ? <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{cap}</Text> : null}
  </Box>
  );
};

/** Legacy bar chart: the kit Plot as bars (`labelKey`/`valueKey` as before). */
const Chart: ComponentRenderer = (p) => <KIT.Plot {...p} def={{ ...p.def, variant: "bar" }} />;

/** `value` 0..1 (or `value`/`max`) with optional label. */
const Progress: ComponentRenderer = ({ def, node }) => {
  const max = def.max === undefined ? 1 : node.number(def.max) || 1;
  const p = Math.max(0, Math.min(1, (node.number(def.value) ?? 0) / max)), { accent } = useAccent();
  return (
    <View style={[{ gap: 4 }, node.style]} aria-label={`${Math.round(p * 100)}%`} {...node.a11y} role="progressbar" aria-valuenow={Math.round(p * 100)}>
      {def.label !== undefined && <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{node.string(def.label)}</Text>}
      <View style={{ height: 10, backgroundColor: c.raised, borderRadius: 5, overflow: "hidden" }}>
        <View style={{ width: `${p * 100}%`, height: "100%", backgroundColor: accent }} />
      </View>
    </View>
  );
};

/** The app's content as a page: one column no wider than the theme's page width, centred, with the theme's padding. */
const Page: ComponentRenderer = ({ def, node }) => (
  <View style={[{ width: "100%", maxWidth: def.wide === true ? theme.page.wide : theme.page.max, alignSelf: "center", padding: theme.space(theme.page.gutter), gap: theme.space(4) }, node.style]} {...node.a11y}>{node.children(def.children)}</View>
);

/** A titled part of a page. With an `action`, a "See all" button on the title line runs it (put the section's id in the action's `context`). */
/** Whether a section holds nothing to show: every child is a list or column of a bound set that is empty now. Its heading would sit over nothing. */
const hollow = (node: NodeApi, kids: unknown): boolean => {
  const ids = Array.isArray(kids) ? kids : [];
  return ids.length > 0 && ids.every((id) => {
    const d = node.def(id), from = d && (d.component === "Column" || d.component === "List") && d.children && !Array.isArray(d.children) ? (d.children as { path?: unknown }).path : undefined;
    return typeof from === "string" && Array.isArray(node.resolve({ "@path": from })) && (node.resolve({ "@path": from }) as unknown[]).length === 0;
  });
};
const Section: ComponentRenderer = ({ def, node }) => {
  const { accent } = useAccent(), title = node.string(def.title);
  if (hollow(node, def.children)) return null;
  return (
    <View style={[{ gap: theme.space(3) }, node.style]} {...node.a11y}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space(2) }}>
        <Text role="heading" aria-level={2} style={{ flex: 1, color: c.text, fontSize: theme.font.h3, fontWeight: ty.weight.title }}>{title}</Text>
        {def.action ? <Pressable role="button" aria-label={`${tw("See all")} ${title}`} onPress={() => node.dispatch(def.action)} style={{ minHeight: theme.minTarget, justifyContent: "center", paddingHorizontal: theme.space(2) }}><Text style={{ color: accent, fontSize: theme.size.md, fontWeight: "700" }}>{tw("See all")}</Text></Pressable> : null}
      </View>
      {node.children(def.children)}
    </View>
  );
};

/** Disclosure (ADR 0106): a `title` line that opens and closes its `child`; closed at first. A bound `open` is kept by the app, else the screen keeps it. */
const Disclosure: ComponentRenderer = ({ def, node }) => {
  const [own, setOwn] = useState(false), bound = typeof def.open === "object" && def.open !== null, open = bound ? node.bool(def.open) : own;
  return (
    <View style={node.style}>
      <Pressable role="button" aria-expanded={open} onPress={() => (bound ? node.write(def.open, !open) : setOwn(!own))} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), minHeight: theme.minTarget }} {...node.a11y}>
        {glyph(open ? "chevron-down" : "chevron-right", theme.icon.md, c.muted)}
        <Text style={{ flex: 1, color: c.text, fontSize: theme.size.lg, fontWeight: ty.weight.strong }}>{node.string(def.title)}</Text>
      </Pressable>
      {open ? node.child(def.child) : null}
    </View>
  );
};

const { Image, AudioPlayer } = basicRendererCatalog.components;
/** What shows a file an app keeps by name. */
const FILES = { Image: orElsewhere(Image), AudioPlayer: orElsewhere(AudioPlayer), Media: orElsewhere(KIT.Media), Video: orElsewhere(KIT.Video) };
/** Basic catalog + Utopia components, under the Utopia catalog id. */
export const utopiaRendererCatalog: RendererCatalog = {
  id: CATALOG_ID,
  components: Object.fromEntries(Object.entries({ ...basicRendererCatalog.components, Stat, Chart, Progress, Board, Page, Section, Disclosure, ...KIT, ...FILES, ...DRAW, ...CAP_RENDERERS, Sketch, ...kitRenderers() }).map(([k, r]) => [k, withMotion(r)])),
};
frameCatalog.current = utopiaRendererCatalog; // a Frame (the database page) draws with the same renderers
