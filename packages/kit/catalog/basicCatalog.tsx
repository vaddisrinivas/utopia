import { useReduceMotion } from "@utopia/core/motion";
import { localeMark, parseNumber } from "@utopia/util/decimal";
import { ymd } from "@utopia/util/date";
import { createContext, createElement, useContext, type ComponentProps, type ContextType, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Modal as RNModal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch as RNSwitch, Text as RNText,
  TextInput,
  View,
  useWindowDimensions,
  type HostInstance,
  type ImageStyle,
  type StyleProp,
  type TextStyle as RNTextStyle,
  type ViewStyle,
} from "react-native";
import { Empty, held } from "@utopia/core/ui";
import { headed, headingLine, lineFor } from "../components/headed";
import { makeChoicePicker } from "@utopia/ui/choicePicker";
import { Collection, type CollectionDef } from "@utopia/kit/components/Collection";
import { BASIC_CATALOG_ID, type BasicComponentType } from "@utopia/a2ui";
import { StackedRow, type ComponentRenderer, type NodeApi, type RendererCatalog } from "@utopia/core/Surface";
import { composeGate, composing } from "@utopia/core/ime";
import { ago } from "@utopia/core/asof";
import { parsePaste } from "@utopia/core/paste";
import { cardColumns, columnsFor, stacked, useWindowClass } from "@utopia/core/layout";
import RNSlider from "@react-native-community/slider";
import { Image as XImage, type ImageContentFit } from "expo-image";
import { glyph, OnFill, useLoadable } from "@utopia/core/kit";
import { rtl } from "@utopia/ui/glyph";
import { KIT } from "../components/standard";
import { VirtualPage, type Page } from "@utopia/core/baseCatalog";
import { Depth } from "@utopia/kit/components/Tilt"; // on the web what moves it loads with the first deep card (Tilt.web.tsx)
import { money } from "../components/money";
import { AGENDA, prettyDates, when } from "@utopia/core/when";
import { useSuggest } from "@utopia/core/suggest";
import { quickAdd } from "@utopia/import/quickadd";
import { warmQuick } from "@utopia/util/quickadd";
import { Reorder } from "@utopia/kit/components/reorder";
import { emptyFigure } from "@utopia/core/emptyStats";
import { Hoist, PublishHead, PublishMenu, PublishTabs, type Act } from "@utopia/core/chrome";
import { Ink, Lead, TileGrid, hasIcon, plain, spaced, tidy, useAccent, useAppName } from "@utopia/core/look";
import { theme } from "@utopia/theme/theme";
import { FormLabel, InForm } from "../components/formContext";
import { layoutFor } from "@utopia/kit/registry";
import { Blur, Panel, panelStyle } from "@utopia/ui/panel";
import { lh, track, w as tw, locale } from "@utopia/core/host";

import { isWeb } from "@utopia/util/platform";
const c = theme.color;

const JUSTIFY: Record<string, ViewStyle["justifyContent"]> = {
  start: "flex-start", center: "center", end: "flex-end", spaceBetween: "space-between",
  spaceAround: "space-around", spaceEvenly: "space-evenly", stretch: "flex-start",
};
const ALIGN: Record<string, ViewStyle["alignItems"]> = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" };
const IMAGE_SIZE: Record<string, ImageStyle> = {
  icon: { width: 24, height: 24 },
  avatar: { width: 48, height: 48, borderRadius: theme.round.lg },
  smallFeature: { width: 96, height: 96 },
  mediumFeature: { width: "100%", height: 160 },
  largeFeature: { width: "100%", height: 240 },
  header: { width: "100%", height: 200 },
};
/** A2UI icon names (camelCase Material names) → Material Icons glyphs. */
/** Lets a Button used as a Modal trigger open its Modal in addition to running its own action. */
const web = isWeb();
/** The app lies under a lock's cover: its dialogs, which the system draws over everything, close until it is open again. */
export const Covered = createContext(false);
const Dialog = (p: ComponentProps<typeof RNModal>) => <RNModal {...p} visible={p.visible && !useContext(Covered)} />;
const ModalTrigger = createContext<(() => void) | null>(null);

/** The id the error text of a component carries, so its input can point at it (aria-describedby). */
const errorId = (node: NodeApi) => `${node.surfaceId}-${node.componentId}-err`;
function Errors({ node, show = true }: { node: NodeApi; show?: boolean }) {
  const failures = node.failures();
  if (!show || !failures.length) return null;
  return (
    <>
      {failures.map((f, i) => (
        <RNText key={i} id={i === 0 ? errorId(node) : undefined} role="alert" aria-live="polite" style={s.error}>{f.message ?? "Invalid value"}</RNText>
      ))}
    </>
  );
}
/** Whether a component's @checks include the `required` function: the field says so to assistive tech. */
const isRequired = (def: Record<string, unknown>) => Array.isArray(def["@checks"]) && def["@checks"].some((c) => (c as { condition?: { "@call"?: string } })?.condition?.["@call"] === "required");

function Label({ text }: { text: string }) {
  if (useContext(InForm)) return <FormLabel text={text} />;
  return text ? <RNText style={lab()}>{text}</RNText> : null;
}

/** Text cut to `lines`: a tap shows all of it (and again, cuts it), so a long name is never out of reach. Without `lines` it is plain Text. */
/** How far the phone's own text size may grow a text. A title is large as it is ("Toda/y"), and a line that is cut at its end says less the larger it gets ("H... S..." in the bottom bar). */
const grows = (lines: number | undefined, size = 0) => (lines === 1 ? 1.4 : size > theme.font.body ? 1.6 : undefined);
function Clamped({ text, lines, style }: { text: string; lines?: number; style: RNTextStyle }) {
  const [open, setOpen] = useState(false), pressable = useContext(InButton); // inside a Button the Text takes no press: the button gets it
  if (!lines && hasIcon(text)) return <Lead icons text={text} style={style} />; // a short line that starts with an emoji the icon set knows: the icon, not a platform's drawing
  return <RNText maxFontSizeMultiplier={grows(open ? undefined : lines, style.fontSize)} numberOfLines={open ? undefined : lines} {...(lines && !pressable ? { onPress: () => setOpen(!open) } : {})} {...(web && { dir: "auto" })} style={style}>{spaced(text)}</RNText>;
}
/** Plain text, or markdown (headings, **bold**, lists, links, bare URLs) when it looks like markdown. Inside Utopia's own apps
 * (PlainText) markdown is opt-in, `markdown: true`: they show other apps' names and imported cells, which must never become links. */
const ONE_LINE = /^\s*(?:(#{1,3})\s+|\*\*)?(.*?)(?:\*\*)?\s*$/;
const filled = (t: string) => (t.includes(" · ") ? t.split(" · ").filter((x) => !/^\s*(\*{4})?\s*$/.test(x)).join(" · ") : t); // a field nobody filled in leaves no empty "****" and no separator with nothing beside it; a "****" within a text ("Visa ****") is the person's
const MDISH = /[*_#`[]|~~\S|https?:\/\/|^\s*([-+]|\d+\.)\s/m;
export const PlainText = createContext(false);
/** A Text's heading variants (A2UI h1 to h5): one section size and one title size, never a size an app chooses. */
const HEADS = (v: string) => ({ h1: { fontSize: theme.font.h2, fontWeight: theme.look.type.weight.title }, h2: { fontSize: theme.font.h2, fontWeight: theme.look.type.weight.title, marginTop: theme.space(2) }, h3: { fontSize: theme.font.h3, fontWeight: theme.look.type.weight.title, marginTop: theme.space(2) }, h4: { fontWeight: theme.look.type.weight.title }, h5: { fontWeight: theme.look.type.weight.title } } as Record<string, RNTextStyle | undefined>)[v];
const text = ({ def, node }: Parameters<ComponentRenderer>[0], plain: boolean, ink: ContextType<typeof Ink> = null) => {
  const tone = ({ bad: c.danger, good: c.good, warn: c.warn, muted: c.muted, accent: ink?.accent ?? c.accent, onFill: c.black } as Record<string, string>)[node.string(def.color)] ?? (ink ? (def.variant === "caption" ? ink.muted : ink.text) : undefined); // a tone, never a raw colour; on a bar with its own fill, the bar's ink
  const head = HEADS(String(def.variant)), t = filled(def.currency !== undefined ? money(node.string(def.text), node.string(def.currency), locale()) : node.string(def.text)), base = { ...(def.variant === "caption" ? s.caption : body()), ...(head ?? null), ...(typeof head?.fontSize === "number" && { lineHeight: lineFor(head.fontSize) }), ...(def.align === "center" && { textAlign: "center" as const }), ...(tone && { color: tone }) };
  const markdown = def.markdown === true || (!plain && def.markdown !== false && MDISH.test(t));
  const marked = markdown && !t.includes("\n") ? ONE_LINE.exec(t) : null; // "**🏋️ Strength**", "## 📅 Plan": one bold or heading line led by an emoji the set knows: its icon, not a platform's drawing
  if (marked && !/[*_`[\n]/.test(marked[2]) && hasIcon(marked[2])) { const h = marked[1]?.length ?? 0; return <View style={node.style} {...node.a11y}><Lead icons text={marked[2]} style={[base, s.bold, h ? { fontSize: [theme.font.title, theme.font.h2, theme.font.h3][h - 1], lineHeight: headingLine(t) } : null]} /></View>; }
  const age = def.asOf !== undefined ? ago(node.resolve(def.asOf), locale()) : ""; // a connector's or cache's value says how old it is, and whether it is an estimate
  const agenda = !markdown && def.variant !== "caption" ? AGENDA.exec(t) : null; // "2026-12-14 15:00 · Dentist": a row, the day and time beside what it is
  if (agenda) return <View style={[node.style, { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: theme.space(3), rowGap: theme.space(0.5) }]} {...node.a11y}><RNText style={[s.caption, { minWidth: 176, fontVariant: ["tabular-nums"] }]}>{when(agenda[1], locale())}</RNText><RNText style={[base, s.bold, { flexGrow: 1, flexBasis: 140 }]}>{prettyDates(agenda[2], locale())}</RNText></View>;
  return <View style={node.style} {...node.a11y}>{markdown ? headed(t, base) : <Clamped text={(def.estimated === true ? "≈ " : "") + tidy(prettyDates(t, locale()), tw("Goal"))} lines={typeof def.maxLines === "number" ? def.maxLines : undefined} style={base} />}{age ? <RNText style={s.caption}>{`⏱ ${age}`}</RNText> : null}</View>;
};

const Image: ComponentRenderer = ({ def, node }) => {
  const url = node.string(def.url), ok = useLoadable(), [failed, setFailed] = useState(""), [again, setAgain] = useState(0); // remote images load only from the app's hosts
  if (url && ok(url) && failed === url) // a picture that is missing, still on another device or won't load: say so, with a way to try again, never an empty box
    return <Pressable role="button" onPress={() => (setFailed(""), setAgain(again + 1))} accessibilityLabel={tw("Couldn't load this picture. Tap to try again.")} style={[s.image, IMAGE_SIZE[String(def.variant)] ?? IMAGE_SIZE.mediumFeature, { alignItems: "center", justifyContent: "center", padding: theme.space(2) }, node.style]}><RNText style={{ color: c.muted, textAlign: "center" }}>{tw("Couldn't load this picture. Tap to try again.")}</RNText></Pressable>;
  return !url || !ok(url) ? null : (
  <XImage
    key={again}
    onError={() => setFailed(url)}
    source={{ uri: url }}
    contentFit={def.fit === "scaleDown" ? "scale-down" : ((def.fit as ImageContentFit) ?? "cover")}
    accessibilityLabel={node.string(def.description)}
    style={[s.image, IMAGE_SIZE[String(def.variant)] ?? IMAGE_SIZE.mediumFeature, node.style]}
    {...node.a11y}
  />
  );
};

const Icon: ComponentRenderer = ({ def, node }) => {
  const name = node.string(def.name);
  return <View style={node.style} role="img" aria-label={name} {...node.a11y}>{glyph(name, 22)}</View>;
};

/** Video and audio go through the kit's Media: expo-video or YouTube, tap-to-load for undeclared hosts. */
const Media = (height: number): ComponentRenderer => (p) => <KIT.Media {...p} def={{ height, ...p.def }} />;

/** The ids of a component's children when they are listed, not templated. */
const childIds = (children: unknown): unknown[] => (Array.isArray(children) ? children : []);

/** A Button as something the app route can draw elsewhere: its words (or the screen reader name an icon-only one has), its icon, what it does. Null when it has neither words nor name. */
const actOf = (node: NodeApi, id: unknown): Act | null => {
  const d = node.def(id), k = d?.component === "Button" ? node.def(d.child) : undefined;
  if (!d || !k) return null;
  const icon = k.component === "Icon" || k.component === "Glyph" ? node.string(k.name) : undefined, said = (d["@accessibility"] as { label?: unknown } | undefined)?.label;
  const label = (k.component === "Text" ? node.string(k.text) : said !== undefined ? node.string(said) : "").replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "").trim() || (icon ? icon.replace(/[-_]/g, " ").replace(/^./, (x) => x.toUpperCase()) : "");
  return label ? { key: `${node.componentId}/${String(id)}`, label, icon, run: () => node.dispatch(d.action) } : null;
};
/** An app's header row: its own title (which the bar already shows) and buttons. The route draws them once: the first primary or worded button in the bar, the rest in its ⋯ menu. */
const headRow = (node: NodeApi, ids: unknown[], app: string): { primary?: Act; extra: Act[] } | null => {
  const title = ids.filter((id) => node.kind(id) === "Text");
  if (!app || title.length !== 1 || ids.length < 2 || ids.length > 5) return null;
  const t = node.def(title[0]), text = t && typeof t.text === "string" ? t.text : "";
  if (!text || !(/^h[1-3]$/.test(String(t?.variant)) || /^\s*#{1,2}\s/.test(text)) || plain(text) !== plain(app)) return null;
  const btns = ids.filter((id) => id !== title[0]).map((id) => ({ id, act: actOf(node, id), primary: node.string(node.def(id)?.variant) === "primary" }));
  if (!btns.length || btns.some((b) => !b.act)) return null;
  const main = btns.find((b) => b.primary) ?? btns.find((b) => !b.act!.icon);
  return { primary: main?.act ?? undefined, extra: btns.filter((b) => b !== main).map((b) => b.act!) };
};

/** Where a navigation button goes: the screen named in its action's context (`to`); empty for a button that does something else. */
const navTo = (node: NodeApi, id: unknown): string => node.string((node.def(id)?.action as { event?: { context?: { to?: unknown } } } | undefined)?.event?.context?.to);

/** A strip that scrolls sideways says so: its far edge fades into the page (web; a phone shows the cut itself), and its content ends with as much room, so the last tab comes clear of it. */
const FADE = 28, far = () => (rtl() ? "left" : "right");
const EdgeFade = () => isWeb() ? <View pointerEvents="none" style={{ position: "absolute", [far()]: 0, top: 0, bottom: 0, width: FADE, backgroundImage: `linear-gradient(to ${far()}, transparent, ${c.bg})` } as object} /> : null;

const def_empty = (node: NodeApi, id: unknown): boolean => emptyFigure(node.string(node.def(id)?.value));

type Props = Parameters<ComponentRenderer>[0]["def"];
const every = (node: NodeApi, ids: unknown[], kind: string) => ids.length > 0 && ids.every((id) => node.kind(id) === kind);
/** `wrap: true`: a row of chips runs onto more lines inside its column; a number field that has no room for its − and + beside another field takes the next line. */
const chipRow = (def: Props, node: NodeApi, ids: unknown[]) => def.wrap === true || (ids.length > 1 && (every(node, ids, "Badge") || ids.some((id) => node.kind(id) === "TextField" && node.def(id)?.variant === "number")));
/** Buttons (Sync now, Check, Copy; text ones too, unless they share the width as tabs do) wrap onto a second line: none is cut at the screen edge. */
const buttonRow = (def: Props, node: NodeApi, ids: unknown[], weighted: boolean) => ids.length > 1 && ids.every((id) => node.kind(id) === "Button" && (node.def(id)?.variant !== "borderless" || (!weighted && def.shape !== "pill")));
/** A title with its notes under it is one block: close, not a column's usual gap. */
const titled = (node: NodeApi, ids: unknown[]) => ids.length > 1 && ids.length < 4 && every(node, ids, "Text") && ids.slice(1).every((id) => node.def(id)?.variant === "caption");
/** What a row's or a column's own hints and children make of its box. */
function shapeOf(def: Props, node: NodeApi, ids: unknown[], direction: "row" | "column", cls: ReturnType<typeof useWindowClass>) {
  const row = direction === "row", weighted = row && ids.some((id) => typeof node.def(id)?.weight === "number");
  return {
    dir: row && stacked(cls, def.stackBelow) ? "column" as const : direction, cols: row ? columnsFor(cls, def.columns) : 0, weighted, // responsive hints (U040)
    tiles: row && ids.length > 1 && every(node, ids, "Stat"), // a row of tiles is a grid: 2 across on a phone, up to 4 on a desktop
    pair: !row && titled(node, ids),
    chips: row && ids.length > 2 && every(node, ids, "Button") && ["spaceBetween", "spaceAround", "spaceEvenly"].includes(String(def.justify)), // buttons of a set sit together from the left, not spread across the screen
    wraps: row && (chipRow(def, node, ids) || buttonRow(def, node, ids, weighted)),
  };
}
type Shape = ReturnType<typeof shapeOf>;
const stretched = (def: Props, direction: "row" | "column", { dir }: Shape) => (dir !== direction && def.align === "start" ? undefined : ALIGN[String(def.align)]) ?? (dir === "row" ? "center" : "stretch"); // a stacked row's `start` meant tops: in a column it would shrink every child to its content
const flexStyle = (def: Props, direction: "row" | "column", shape: Shape): StyleProp<ViewStyle>[] => {
  const { dir, cols, weighted, pair, chips, wraps } = shape, across = dir === "row";
  return [
    across ? s.row : s.column,
    pair && { gap: theme.space(0.5) },
    def.shape === "pill" && s.pill, // `shape: "pill"`: a rounded, outlined box (a search field's look)
    (cols > 0 || chips || wraps) && across && [s.wrap, cols > 0 && { width: "100%", alignSelf: "stretch" }],
    weighted && across && { width: "100%", maxWidth: "100%" }, // a weighted child has flex-basis 0, so a row shrink-wrapped by its parent would give it no width (a label one letter per line)
    { justifyContent: chips ? "flex-start" : JUSTIFY[String(def.justify)] ?? "flex-start", alignItems: stretched(def, direction, shape) },
  ];
};
const flex = (direction: "row" | "column"): ComponentRenderer =>
  function Flex({ def, node }) {
    const linky = useContext(LinkButton), cls = useWindowClass(), kids = node.children(def.children), hoist = useContext(Hoist), app = useAppName();
    const head = direction === "row" && hoist && Array.isArray(def.children) ? headRow(node, def.children, app) : null;
    if (head) return <PublishHead primary={head.primary} extra={head.extra} />; // the route draws it in the header bar
    const ids = childIds(def.children);
    const ext = layoutFor(direction === "row" ? "Row" : "Column", node, ids); if (ext) return <ext.render node={node} ids={ids} />; // a layout from packages/kit (the add/edit form)
    const shape = shapeOf(def, node, ids, direction, cls);
    if (!kids.length && typeof def.children === "object" && !Array.isArray(def.children)) return null; // an empty list's placeholder takes no gap
    if (shape.tiles) return ids.every((id) => def_empty(node, id)) ? null : <TileGrid kids={kids} style={node.style} a11y={node.a11y} />; // every tile reads zero: tiles of zeros look broken, the empty state speaks instead
    const inCells = shape.cols > 0 && shape.dir === "row";
    const box = <View style={[...flexStyle(def, direction, shape), node.style]} {...node.a11y}>{inCells ? kids.map((k, i) => <View key={i} style={{ flexBasis: `${100 / shape.cols - 2}%`, flexGrow: 1, minWidth: 0 }}>{k}</View>) : kids}</View>;
    const stack = <StackedRow.Provider value={shape.dir !== direction}><InColumn.Provider value={shape.dir === "column"}>{box}</InColumn.Provider></StackedRow.Provider>;
    return linky ? <ButtonTextColor.Provider value={null}><LinkButton.Provider value={false}>{stack}</LinkButton.Provider></ButtonTextColor.Provider> : stack; // a text button holding a layout (a choice row): its texts keep their own colours
  };

/** The wrapping row a set of buttons or chips that keep their own look runs in. */
const wrapped = (def: Props, node: NodeApi) => <View style={[node.style, s.row, s.wrap, { gap: theme.space(2) }]} {...node.a11y}>{node.children(def.children)}</View>;
const emptyList = (def: Props, node: NodeApi, rows: ReturnType<NodeApi["rows"]>): boolean => {
  const listed = def.item ? node.resolve({ "@path": (def.children as { path?: string } | undefined)?.path ?? "" }) : undefined;
  if (def.empty === undefined) return false;
  if (rows) return !rows.length;
  return !(def.item ? Array.isArray(listed) && listed.length : node.children(def.children).length);
};
/** A column of things you act on has its own component; undefined is a plain column. */
function boundList(def: Props, node: NodeApi) {
  if (def.item && def.keys !== true) return <Collection def={def as unknown as CollectionDef} node={node} />; // ADR 0040: one way to show things you own or act on
  if (def.drag) return <Reorder def={def} node={node} />; // drag-reorder (renderer/reorder.tsx)
  if (def.select !== undefined || def.keys === true) return <Picked def={def} node={node} />;
}
/** The sections of the app a row of buttons names, for the route to draw (a bottom bar on a phone, a column when expanded); null when it is not that. */
function sectionsOf(node: NodeApi, ids: unknown[], cls: ReturnType<typeof useWindowClass>, hoist: boolean) {
  if (!hoist || cls === "medium" || ids.length < 2 || ids.length > 9 || !ids.every((id) => navTo(node, id))) return null;
  const places = ids.map((id) => ({ ...actOf(node, id), to: navTo(node, id), on: navTo(node, id) === node.surfaceId }) as Act);
  return places.every((p) => p.label) ? places : null;
}
/** A row of buttons is a tab bar: one segmented control, scrolling on a phone, the screen you are on filled. */
function tabStrip(def: Props, node: NodeApi, ids: unknown[], cls: ReturnType<typeof useWindowClass>, hoist: boolean) {
  const places = sectionsOf(node, ids, cls, hoist);
  if (places) return <PublishTabs tabs={places} />;
  if (!ids.every((id) => node.def(id)?.variant === "borderless" && node.kind(node.def(id)?.child) !== "Glyph")) return wrapped(def, node); // buttons that are buttons (Open file, Paste link) or swatches wrap as they are: a bordered strip round bordered chips is a border in a border, and a scroller cuts the last one at the edge
  const bar = <NavRow.Provider value><View style={s.navBar}>{node.children(def.children)}</View></NavRow.Provider>;
  return cls === "compact" ? <View style={[node.style, { flexGrow: 0 }]}><ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={isWeb() && { [far() === "left" ? "paddingLeft" : "paddingRight"]: FADE }} {...node.a11y}>{bar}</ScrollView><EdgeFade /></View> : <View style={[node.style, { alignItems: "flex-start" }]} {...node.a11y}>{bar}</View>;
}
/** A choice made of one button per option (Small, Default, Large): it wraps like chips, so the last is never cut at the edge. */
const onePerOption = (node: NodeApi, ids: unknown[]) => ids.length === 1 && node.kind(ids[0]) === "Row" && (node.def(ids[0])?.children as unknown[] | undefined)?.every?.((k) => node.kind(k) === "Column");
/** What a horizontal List is; undefined: a plain scroller. */
function stripKind(node: NodeApi, ids: unknown[], children: unknown) {
  if (ids.length > 1 && every(node, ids, "Stat")) return "tiles";
  if (every(node, ids, "Button")) {
    const wide = ids.filter((id) => node.def(id)?.width !== undefined).length;
    if (wide === ids.length) return "cards"; // a row of cards (buttons with a width)
    if (!wide) return "tabs";
  }
  if (!node.children(children).length) return "nothing"; // an empty strip (the faces of nobody) takes no room
  if (onePerOption(node, ids)) return "options";
}
function strip(def: Props, node: NodeApi, ids: unknown[], cls: ReturnType<typeof useWindowClass>, hoist: boolean) {
  switch (stripKind(node, ids, def.children)) {
    case "tiles": return ids.every((id) => def_empty(node, id)) ? null : <TileGrid kids={node.children(def.children)} style={node.style} a11y={node.a11y} />; // tiles in a row are a grid: none is cut off at the edge
    case "cards": return <Cards kids={node.children(def.children)} card={Number(node.def(ids[0])?.width)} rows={node.number(def.rows)} style={node.style} a11y={node.a11y} />;
    case "tabs": return tabStrip(def, node, ids, cls, hoist);
    case "nothing": return null;
    case "options": return wrapped(def, node);
  }
}

const LONG = 60, STEP = 20; // up to LONG rows render all at once, as everywhere else; past it, rows come and go STEP at a time
const List: ComponentRenderer = ({ def, node }) => {
  const cls = useWindowClass(), hoist = useContext(Hoist), horizontal = def.direction === "horizontal", page = useContext(VirtualPage), rows = page && !horizontal ? node.rows(def.children) : null;
  if (emptyList(def, node, rows)) return <View style={node.style} role="status" {...node.a11y}><Empty compact icon={node.string(def.emptyIcon) || undefined} note={node.string(def.empty)} />{node.string(def.scope) ? <RNText style={s.caption}>{node.string(def.scope)}</RNText> : null}</View>; // T023: an empty list says why, naming the filters in force (`scope`); one empty state everywhere (ui.tsx Empty): one muted line, the section's own small icon (`emptyIcon`) or none
  // A row of buttons is a tab or nav row: on a narrow screen it wraps to a second line, so every tab shows (a row of cards still scrolls sideways)
  const ids: unknown[] = Array.isArray(def.children) ? def.children : [(def.children as { componentId?: unknown } | undefined)?.componentId];
  const other = horizontal ? strip(def, node, ids, cls, hoist) : boundList(def, node);
  if (other !== undefined) return other;
  return <Plain def={def} node={node} ids={ids} rows={rows} page={page} />;
};
/** A List that is nothing special: long rows come and go, lines of text share one panel, anything else scrolls. */
function Plain({ def, node, ids, rows, page }: { def: Props; node: NodeApi; ids: unknown[]; rows: ReturnType<NodeApi["rows"]>; page: Page | null }) {
  const horizontal = def.direction === "horizontal", deep = node.resolve(def.depth) === true; // `depth: true`: every row tips toward the pointer or the phone's tilt
  const align = { alignItems: ALIGN[String(def.align)] ?? (horizontal ? "center" : "stretch") };
  if (rows && rows.length > LONG) return <Rows page={page!} rows={rows} style={[s.column, align, node.style]} a11y={node.a11y} deep={deep} />;
  if (!horizontal && every(node, ids, "Text")) // lines of text are rows of one panel, each with its own line under it
    return <View style={[s.panel, node.style]} {...node.a11y}>{node.children(def.children).map((k, i) => <View key={i} style={[s.line, i > 0 && { borderTopWidth: 1, borderTopColor: c.border }]}>{k}</View>)}</View>;
  return (
    <ScrollView horizontal={horizontal} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={[node.style, horizontal && { flexGrow: 0 }]} contentContainerStyle={[horizontal ? s.row : s.column, align]} {...node.a11y}>
      {deep ? node.children(def.children).map((k, i) => <Depth key={i}>{k}</Depth>) : node.children(def.children)}
    </ScrollView>
  );
}

/**
 * A vertical List with `select` (a bound list of row ids) or `keys: true`. Web: Shift-click takes the rows from the last one clicked, Cmd/Ctrl-click toggles one, Esc clears;
 * a plain click acts as it always did. `keys`: ArrowDown/ArrowUp move between the rows (from a text field too, which ArrowUp returns to), Enter takes the row.
 */
function Picked({ def, node }: { def: Parameters<ComponentRenderer>[0]["def"]; node: NodeApi }) {
  const box = useRef<HostInstance>(null), anchor = useRef(0), typing = useRef<HTMLElement | null>(null), kids = def.item ? [] : node.children(def.children);
  const path = (def.children as { path?: string } | undefined)?.path, bound = def.select !== undefined, on = node.resolve(def.select);
  const chosen = Array.isArray(on) ? on.map(String) : [], ids = () => { const l = path ? node.resolve({ "@path": path }) : []; return Array.isArray(l) ? l.map((x) => String((x as { id?: unknown })?.id)) : []; };
  const set = (v: string[]) => node.write(def.select, v);
  const click = (ev: MouseEvent) => {
    const row = (ev.target as HTMLElement).closest?.("[data-row]");
    if (!bound || !row || !(ev.shiftKey || ev.metaKey || ev.ctrlKey)) return;
    const i = Number(row.getAttribute("data-row")), all = ids(), id = all[i];
    ev.preventDefault(); ev.stopPropagation();
    set(ev.shiftKey ? [...new Set([...chosen, ...all.slice(Math.min(anchor.current, i), Math.max(anchor.current, i) + 1)])] : chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
    anchor.current = i;
  };
  useEffect(() => { // no deps: reads this render's selection
    if (Platform.OS !== "web") return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, within = (box.current as unknown as HTMLElement | null)?.contains(t), field = /^(INPUT|TEXTAREA)$/.test(t.tagName), d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (e.key === "Escape" && bound && within && chosen.length) return (e.preventDefault(), set([])); // consumed: the global Escape (back) sees it was handled
      if (!def.keys || !d || !(within || field)) return;
      const rows = [...(box.current as unknown as HTMLElement).querySelectorAll<HTMLElement>("button,a,[role=button],[tabindex='0']")], at = rows.findIndex((r) => r.contains(t)), to = rows[at + d];
      if (field && d > 0) typing.current = t;
      if (to || (at === 0 && typing.current)) (e.preventDefault(), (to ?? typing.current)!.focus());
    };
    const at = box.current as unknown as HTMLElement; // React Native Web does not pass onClickCapture on
    document.addEventListener("keydown", key);
    at.addEventListener("click", click, true);
    return () => (document.removeEventListener("keydown", key), at.removeEventListener("click", click, true));
  });
  const all = bound ? ids() : [];
  if (def.item) return <View ref={box} style={{ display: "contents" }}><Collection def={def as unknown as CollectionDef} node={node} /></View>;
  return (
    <View ref={box} style={node.style} {...node.a11y}>
      <View style={[s.column, { alignItems: "stretch" }]}>
        {kids.map((k, i) => <View key={i} {...({ dataSet: { row: i } } as object)} style={chosen.includes(all[i]) && { backgroundColor: c.surface, borderRadius: theme.radius }}>{k}</View>)}
      </View>
    </View>
  );
}

/** Inside a card grid's cell: the Button fills the cell instead of keeping its own width. */
const Cell = createContext(false);
/**
 * A collection of cards (a horizontal List of Buttons with a `width`). With `rows: n` (a preview, e.g. under a Section's "See all"): one line you swipe on a phone, none of it
 * hidden, and a wrapping grid of at most n rows on a tablet or desktop; without `rows`, a grid of all of them at every width. The columns follow the width the list is given
 * (cards never narrower than their `width`) and share it out. No scrollbar is drawn: on a desktop the grid has none to need, on a phone you swipe.
 */
function Cards({ kids, card, rows, style, a11y }: { kids: ReactNode[]; card: number; rows?: number; style: StyleProp<ViewStyle>; a11y: Record<string, unknown> }) {
  const [w, setW] = useState(0), gap = theme.space(3), cols = cardColumns(w, card, gap);
  return (
    <Cell.Provider value>
      <View onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))} style={[style, s.row, s.wrap, { gap, alignItems: "stretch" }]} {...a11y}>
        <InColumn.Provider value={false}>{(rows ? kids.slice(0, rows * cols) : kids).map((k, i) => <View key={i} style={{ width: w ? Math.floor((w - (cols - 1) * gap) / cols) : card }}>{k}</View>)}</InColumn.Provider>{/* grid cells, not lines of a column: a tile stays centred whatever holds the grid */}
      </View>
    </Cell.Provider>
  );
}

/**
 * A long List on the app screen: the rows within a screen of what's shown, between spacers as tall as the rows they stand for
 * (as measured once seen, the average until then). Placed against the page's content view, not its scroller, so scrolling
 * doesn't skew the measure on any platform.
 */
function Rows({ page, rows, style, a11y, deep }: { page: Page; rows: NonNullable<ReturnType<NodeApi["rows"]>>; style: StyleProp<ViewStyle>; a11y: Record<string, unknown>; deep: boolean }) {
  const box = useRef<HostInstance>(null), [size] = useState<number[]>(() => []), [win, setWin] = useState([0, 30]), n = rows.length;
  useEffect(() => {
    let top = 0; // where the list sits in the page's content
    const fit = () => {
      const { y, h } = page.at(), o = starts(size, n), row = (v: number) => { const i = o.findIndex((x) => x > v); return i < 0 ? n : i; }; // the first row starting past v
      if (!h) return; // not laid out yet: the first rows stay
      const a = Math.floor(Math.max(0, row(y - top - h) - 1) / STEP) * STEP, b = Math.min(n, Math.ceil(row(y - top + 2 * h) / STEP) * STEP);
      setWin((w) => (w[0] === a && w[1] === b ? w : [a, b]));
    };
    const measure = (at = page.content()) => at && box.current?.measureLayout(at, (_x, y) => ((top = y), fit()), () => undefined);
    measure();
    return page.on((layout) => (layout ? measure() : fit()));
  }, [page, size, n]);
  // a focused row keeps STEP rows either side, so Tab and Shift+Tab reach the next row before the scroll catches up
  const near = (i: number) => setWin((w) => { const a = Math.max(0, Math.min(w[0], Math.floor((i - STEP) / STEP) * STEP)), b = Math.min(n, Math.max(w[1], Math.ceil((i + STEP + 1) / STEP) * STEP)); return w[0] === a && w[1] === b ? w : [a, b]; });
  const o = starts(size, n), a = Math.min(win[0], n), b = Math.min(win[1], n);
  return (
    <View ref={box} style={style} {...a11y}>
      {a > 0 && <View style={{ height: o[a] - GAP }} />}
      {Array.from({ length: b - a }, (_, k) => a + k).map((i) => <View key={i} onFocus={() => near(i)} onLayout={(e) => void (size[i] = e.nativeEvent.layout.height)}>{deep ? <Depth>{rows.row(i)}</Depth> : rows.row(i)}</View>)}
      {b < n && <View style={{ height: o[n] - o[b] - GAP }} />}
    </View>
  );
}
const GAP = theme.space(3); // s.column's, between rows
/** Where each of `n` rows starts in a list, and where the last ends: as measured, the average for rows not seen yet. */
const starts = (size: number[], n: number) => {
  const seen = size.filter((x) => x > 0), avg = seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : 64, o = [0];
  for (let i = 0; i < n; i++) o.push(o[i] + (size[i] || avg) + GAP);
  return o;
};

/** A raised box. `depth` (default: the theme's, off unless it opts in) tips it toward the pointer or the phone's tilt. */
/** The words of a button that only opens the thing it sits in ("Open", "Edit", "View", "Details"), in this person's language: it is the card's tap, not a button. */
const OPENS = () => ["Open", "Edit", "View", "Details"].flatMap((x) => [x, tw(x)]);
/** A Card holding one Row that ends in such a button: the button's action and the row's other children; null for any other card. */
const openCard = (node: NodeApi, child: unknown): { action: unknown; label: string; rest: unknown[] } | null => {
  const row = node.def(child), ids = row?.component === "Row" && Array.isArray(row.children) ? row.children : [], last = ids[ids.length - 1], b = node.def(last), t = b?.component === "Button" ? node.def(b.child) : undefined;
  const variant = node.string(b?.variant) || "default";
  if (ids.length < 2 || !b || t?.component !== "Text" || (variant !== "default" && variant !== "borderless") || !OPENS().includes(node.string(t.text).trim())) return null;
  const said = (b["@accessibility"] as { label?: unknown } | undefined)?.label;
  return { action: b.action, label: said !== undefined ? node.string(said) : node.string(t.text), rest: ids.slice(0, -1) };
};

const Card: ComponentRenderer = ({ def, node }) => {
  const open = openCard(node, def.child), { accent } = useAccent();
  const card = open ? ( // a card whose row ends in an "Open" / "Edit" button: the whole card is that button, with a chevron (ADR 0053); no button drawn
    <Pressable role="button" accessibilityLabel={open.label} onPress={() => node.dispatch(open.action)} {...(Platform.OS === "android" ? { android_ripple: { color: c.border } } : {})}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [s.card, { flexDirection: "row", alignItems: "center", gap: theme.space(2) }, (pressed || hovered) && { backgroundColor: c.raised, borderColor: accent }, node.style]} {...node.a11y}>
      <Blur />
      <View style={{ flex: 1, minWidth: 0 }}>{node.children(open.rest)}</View>
      {Platform.OS === "android" ? null : glyph("chevron-right", 20, c.muted)}
    </Pressable>
  ) : <Panel variant="card" style={[{ padding: theme.space(4) }, node.style]} {...node.a11y}>{node.child(def.child)}</Panel>;
  return (node.resolve(def.depth) ?? theme.depth) === true ? <Depth style={node.style}>{card}</Depth> : card;
};

const Divider: ComponentRenderer = ({ def, node }) => (
  <View style={[def.axis === "vertical" ? s.dividerV : s.dividerH, node.style]} {...node.a11y} />
);

/** The tabs of an app (ADR 0053): a strip along the top that wraps onto a second line on a phone (a scrolling strip clipped labels and hid the active tab), and a column of places beside the content where the window is expanded, like a sidebar. Where they are never changes what they say. */
const Tabs: ComponentRenderer = ({ def, node }) => {
  const [active, setActive] = useState(0), { accent } = useAccent(), cls = useWindowClass();
  const tabs = Array.isArray(def.tabs) ? (def.tabs as { title?: unknown; child?: unknown }[]) : [], side = cls === "expanded" && tabs.length > 1 && tabs.length <= 8;
  const current = tabs[Math.min(active, tabs.length - 1)];
  const items = tabs.map((t, i) => (
    <Pressable key={i} role="tab" aria-selected={i === active} onPress={() => setActive(i)} style={[s.tab, side ? i === active && { backgroundColor: c.raised, borderLeftColor: accent, borderLeftWidth: 3 } : i === active && { borderBottomColor: accent, borderBottomWidth: 2 }]}>
      <Lead text={node.string(t.title)} style={[body(), i === active && s.bold]} />
    </Pressable>
  ));
  return (
    <View style={[side ? s.row : s.column, node.style]} {...node.a11y}>
      {side ? <View style={s.sideTabs} role="tablist">{items}</View>
        : <View style={[s.tabBar, s.wrap]} role="tablist">{items}</View>}
      <View style={side ? { flex: 1 } : undefined}>{current ? node.child(current.child) : null}</View>
    </View>
  );
};

/** A dialog over the page. `trigger` opens it; or `open` (bound to a yes/no) shows it while true, and `onClose` (an action) runs when it is closed. */
const Modal: ComponentRenderer = ({ def, node }) => {
  const [here, setHere] = useState(false), still = useReduceMotion(), tall = useWindowDimensions().height, bound = def.open !== undefined, open = bound ? node.resolve(def.open) === true : here;
  const setOpen = (v: boolean) => void (bound ? v || node.dispatch(def.onClose) : setHere(v));
  useEffect(() => { // a side panel closes on Escape
    if (!def.side || !open || !web) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), setOpen(false));
    document.addEventListener("keydown", h, true); // capture: a text field inside does not swallow it
    return () => document.removeEventListener("keydown", h, true);
  });
  const lift = useContext(Hoist) && def.trigger !== undefined && !def.side && ["Icon", "Glyph"].includes(String(node.kind(node.def(def.trigger)?.child))) ? actOf(node, def.trigger) : null; // an icon-only "…" trigger on an app page moves into the shell's ⋯ menu
  if (def.side) return open ? <View role="dialog" {...({ dataSet: { escape: "1" } } as object)} style={[{ position: "absolute", top: 0, right: 0, bottom: 0, zIndex: 20, padding: theme.space(3), backgroundColor: theme.paper.surface, borderLeftWidth: 1, borderLeftColor: theme.paper.border }, node.bool(def.wide) ? { left: 0 } : { width: 440, maxWidth: "100%" }]} {...node.a11y}>{node.child(def.content)}</View> : null; // `side`: a panel over the right of the page (a peek), `wide` fills it
  return (
    <View style={node.style} {...node.a11y}>
      {lift && <PublishMenu act={{ ...lift, run: () => setOpen(true) }} />}
      {def.trigger !== undefined && !lift && <ModalTrigger.Provider value={() => setOpen(true)}>
        {node.kind(def.trigger) === "Button" ? node.child(def.trigger) : <Pressable role="button" onPress={() => setOpen(true)}>{node.child(def.trigger)}</Pressable>}{/* a Button opens it itself: a button inside a button is not a page */}
      </ModalTrigger.Provider>}
      <Dialog visible={open} transparent animationType={still ? "none" : "fade"} onRequestClose={() => setOpen(false)}>
        <View style={s.backdrop}>
          <Pressable role="button" aria-label={tw("Close")} onPress={() => setOpen(false)} style={StyleSheet.absoluteFill} />{/* tap outside closes */}
          <View style={[s.modalCard, s.modal, { maxHeight: tall * 0.86 }]}>
            <Pressable style={s.modalX} onPress={() => setOpen(false)} role="button" aria-label={tw("Close")}><RNText style={{ color: c.muted, fontSize: theme.size.lg }} aria-hidden>✕</RNText></Pressable>
            {/* over the page, scrolling inside the sheet when taller than the screen: its lists render every row */}
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: theme.space(3), paddingRight: theme.space(1) }} keyboardShouldPersistTaps="handled">
              <VirtualPage.Provider value={null}>{node.child(def.content)}</VirtualPage.Provider>
            </ScrollView>
          </View>
        </View>
      </Dialog>
    </View>
  );
};

/** A button drawn once per row, with a name that is the same in many ("Edit bill", "On"), also says its row's name: a screen reader hears which one. */
const ROW_NAME = ["name", "title", "label", "what", "text", "note", "action"];
/** The rows of the list around a button, when there are two or more: with one row there is nothing to tell apart. */
const InMany = createContext<readonly Record<string, unknown>[] | null>(null);
/** What tells rows with one name apart, first the day. */
const TWIN_KEYS = ["date", "day", "due", "at", "time", "when", "amount", "cost", "value"];
const twinOf = (rows: readonly Record<string, unknown>[], field: string, name: string, read: (k: string) => unknown): string => {
  const twins = rows.filter((r) => r?.[field] === name);
  if (twins.length < 2) return "";
  const k = TWIN_KEYS.find((key) => { const v = read(key); return (typeof v === "string" || typeof v === "number") && v !== "" && twins.filter((r) => r[key] === v).length === 1; }) ?? TWIN_KEYS.find((key) => read(key) !== undefined && read(key) !== "" && new Set(twins.map((r) => r[key])).size > 1);
  return k ? `, ${prettyDates(String(read(k)), locale())}` : "";
};
const listOf = (R: ComponentRenderer): ComponentRenderer => function ListOf(p) {
  const path = (p.def.children as { path?: unknown } | undefined)?.path, outer = useContext(InMany), rows = typeof path === "string" ? p.node.resolve({ "@path": path }) : undefined;
  return typeof path === "string" ? <InMany.Provider value={Array.isArray(rows) && rows.length > 1 ? rows : outer}><R {...p} /></InMany.Provider> : <R {...p} />;
};
/** Words written in the app, or a choice between such words; not a label that already reads the row. */
const sameForAll = (v: unknown): boolean => { const i = v as { "@call"?: string; args?: { then?: unknown; else?: unknown } } | null; return typeof v === "string" ? !v.includes("${") : i?.["@call"] === "if" && sameForAll(i.args?.then) && sameForAll(i.args?.else); };
const rowLabel = (def: Record<string, unknown>, node: Parameters<ComponentRenderer>[0]["node"], rows: readonly Record<string, unknown>[]): string | undefined => {
  const own = (def["@accessibility"] as { label?: unknown } | undefined)?.label, child = own === undefined ? node.def(def.child) : undefined;
  const fixed = own ?? (child?.component === "Text" ? child.text : undefined);
  if (!sameForAll(fixed)) return undefined;
  const says = node.string(fixed), [row, field] = (ROW_NAME.map((k) => [node.resolve({ "@path": k }), k, node.resolve({ "@path": `/${k}` })]).find(([v, , top]) => typeof v === "string" && v && top === undefined) ?? []) as [string?, string?]; // outside a row both paths are one
  return row && says && !says.includes(row) ? `${says}: ${row}${twinOf(rows, field!, row, (k) => node.resolve({ "@path": k }))}` : undefined;
};

const Button: ComponentRenderer = ({ def, node }) => {
  const openModal = useContext(ModalTrigger);
  const disabled = node.failures().length > 0, many = useContext(InMany), named = many ? rowLabel(def, node, many) : undefined;
  const nav = useContext(NavRow) && node.string(def.variant) === "borderless", listed = useContext(InColumn) && node.string(def.variant) === "borderless" && !nav;
  const to = nav ? node.string((def.action as { event?: { context?: { to?: unknown } } } | undefined)?.event?.context?.to) : "", here = nav && !!to && to === node.surfaceId; // this tab is the screen shown
  const variant = node.string(def.variant) || "default", composite = ["Row", "Column"].includes(node.kind(def.child) ?? "") && def.width === undefined; // may be bound, e.g. primary when chosen
  const { accent, accentText } = useAccent(), cls = useWindowClass(), still = useReduceMotion(), cell = useContext(Cell), ink = useContext(Ink), fit = useFieldStyle(def);
  const small = def.size === "compact", outlined = variant === "outlined"; // ADR 0106: compact keeps WCAG 2.5.8's 24 pt floor and a 44 pt hit area; outlined is the accent line
  return (
    <Pressable
      role="button"
      hitSlop={small ? Math.max(0, (theme.minTarget - 24) / 2) : undefined}
      aria-disabled={disabled}
      aria-current={here ? "page" : undefined}
      disabled={disabled}
      onPress={() => {
        node.dispatch(def.action);
        openModal?.();
      }}
      {...held(def.hold ? () => node.dispatch(def.hold) : undefined)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        s.button,
        web && s.glide,
        variant === "primary" ? { backgroundColor: accent } : variant === "borderless" ? (nav ? [s.navChip, cls === "compact" && { paddingHorizontal: theme.space(2) }, here && { backgroundColor: accent }] : s.buttonBorderless) : variant === "danger" ? s.buttonDanger : s.buttonDefault,
        listed && { alignItems: "flex-start", paddingHorizontal: 0 },
        outlined && { backgroundColor: "transparent", borderColor: accent, borderWidth: 1 },
        small && { minWidth: 24, minHeight: 24, paddingVertical: theme.space(1), paddingHorizontal: theme.space(2) },
        def.shape === "pill" && { borderRadius: theme.round.pill },
        composite && variant === "borderless" && !listed && { paddingHorizontal: theme.space(0.5) }, // a tab (icon over a label) gives its label the cell: "Home" never breaks inside the word
        composite && { alignItems: "stretch", alignSelf: "stretch" }, // a button that holds a row or a column (a list row, a card) fills its line: a trailing chevron sits at the end
        hovered && !disabled && !pressed && { opacity: 0.9 },
        pressed && { opacity: 0.8, ...(!still && { transform: [{ scale: 0.97 }] }) }, // a press you can feel; none with reduced motion
        disabled && { opacity: 0.4 },
        variant === "primary" && !cell && fit, // a full-width primary button stops where the inputs do
        node.style,
        cell && { width: "100%", flexGrow: 1 },
      ]}
      {...node.a11y}
      {...(named && { "aria-label": named })}
    >
      <InButton.Provider value><ButtonTextColor.Provider value={variant === "primary" ? accentText : outlined ? accent : variant === "borderless" ? (nav ? (here ? accentText : ink?.text ?? c.text) : accent) : variant === "danger" ? c.danger : c.text}>
        <OnFill.Provider value={variant === "primary" || here ? accentText : null}><LinkButton.Provider value={variant === "borderless"}><Cell.Provider value={false}>{node.child(def.child)}</Cell.Provider></LinkButton.Provider></OnFill.Provider>
      </ButtonTextColor.Provider></InButton.Provider>
    </Pressable>
  );
};
const ButtonTextColor = createContext<string | null>(null);
const InButton = createContext(false);
/** Inside a row of navigation buttons: a text button there is a chip, so a row of links reads as a set of places to go. */
const NavRow = createContext(false);
const LinkButton = createContext(false);
/** Whether the nearest Row/Column is a column: a text button there is a list item or link, on the left edge; in a row it is one of a set. */
const InColumn = createContext(false);

// Beyond the A2UI enum (shortText|longText|number|obscured): keyboard and autofill hints. A code asks for the one-time-code autofill: iOS and web call it one-time-code, Android sms-otp. Unknown variants render as plain text (lint warns).
const hints = (x: Record<string, unknown>) => ({ autoCapitalize: "none", autoCorrect: false, ...x });
export const FIELD_PROPS: Record<string, Record<string, unknown>> = {
  email: hints({ keyboardType: "email-address", inputMode: "email", autoComplete: "email", textContentType: "emailAddress" }),
  phone: hints({ keyboardType: "phone-pad", inputMode: "tel", autoComplete: "tel", textContentType: "telephoneNumber" }),
  url: hints({ keyboardType: "url", inputMode: "url", autoComplete: "off", textContentType: "URL" }),
  code: hints({ keyboardType: "number-pad", inputMode: "numeric", autoComplete: Platform.OS === "android" ? "sms-otp" : "one-time-code", textContentType: "oneTimeCode" }),
  pin: hints({ keyboardType: "number-pad", inputMode: "numeric", secureTextEntry: true, maxLength: 12, autoComplete: "off" }), // digits only (below), hidden
};
/** A field whose label and placeholder say the same thing ("Search" over "Find tasks…", "Name" over "Name of the task") shows only the placeholder: the label stays its screen reader name. */
const words = (x: string) => x.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((v) => v.length > 2);
const asks = (label: string, place: string) => !!label && !!place && words(label).some((v) => words(place).some((p) => p.startsWith(v.slice(0, 4)) || v.startsWith(p.slice(0, 4))));
const SEARCH = () => new RegExp(`(?:^(?:search|find|filter)${[tw("Search"), tw("Find")].map((x) => x.toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, "")).filter((x) => x && !/^(search|find)$/.test(x)).map((x) => `|(?<![\\p{Script=Latin}\\d_])${x}`).join("")})(?![\\p{Script=Latin}\\d_])`, "iu"); // in Hindi, Japanese or German the word may stand last; not \b: it knows only Latin letters
/** A `url` field may be `multiline`: a link, or a whole file pasted in its place, with nothing corrected or made a capital. */
const lines = (def: Props) => def.variant === "longText" || (def.variant === "url" && def.multiline === true);
/** What a phone's keyboard writes on its Enter key. */
const enterKey = (search: boolean, tall: boolean, def: Parameters<ComponentRenderer>[0]["def"]) => (search ? "search" : !tall && (def.onSubmit || def.quickAdd) ? "done" : undefined);
/** A search box's glass, and while it holds text the × that empties it, runs its search again and leaves you in it. */
function SearchMarks({ def, node, value, empty }: { def: Parameters<ComponentRenderer>[0]["def"]; node: NodeApi; value: string; empty: () => void }) {
  const clear = () => { empty(); node.write(def.value, ""); if (def.action) node.dispatch(def.action, undefined, { value: "" }); };
  return (
    <>
      <View pointerEvents="none" style={{ position: "absolute", left: theme.space(3.5), top: 0, bottom: 0, justifyContent: "center", zIndex: 1 }}>{glyph("magnify", 18, c.muted)}</View>
      {value ? <Pressable role="button" aria-label={tw("Clear")} onPress={clear} style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: theme.minTarget, alignItems: "center", justifyContent: "center" }}>{glyph("close", 18, c.muted)}</Pressable> : null}
    </>
  );
}
const TextField: ComponentRenderer = ({ def, node }) => {
  const fit = useFieldStyle(def), tall = lines(def);
  const variant = String(def.variant ?? "shortText"), labelText = node.string(def.label), place = node.string(def.placeholder);
  const search = variant === "shortText" && def.multiline !== true && (SEARCH().test(labelText.trim()) || SEARCH().test(place.trim())), quiet = search || asks(labelText, place); // a search box is a pill with its icon; no label over it
  const value = node.string(def.value);
  const number = variant === "number", isNumber = (x: string) => !x.trim() || parseNumber(x, { decimal: localeMark(locale()) }) !== null;
  const [held, setHeld] = useState<{ text: string; at: string } | null>(null); // text that is not a number: shown, never stored, dropped when the data changes
  const shown = held && held.at === value ? held.text : number && node.resolve(def.value) === 0 && place ? "" : value; // a stored 0 reads as the placeholder (0.00), not as typed
  const notNumber = number && !isNumber(shown) && !/^\s*[-+]?[.,]?\s*$/.test(shown); // "-" or "." is a number being typed
  const [touched, setTouched] = useState(false); // don't scold before the user has typed
  const composingNow = useRef(false);
  const invalid = notNumber || ((touched || value !== "") && node.failures().length > 0);
  const box = useRef<unknown>(null), paste = useRef<(e: ClipboardEvent) => void>(() => {});
  const [gate] = useState(() => composeGate());
  const sg = useSuggest(def, node, value, () => def.action && node.dispatch(def.action)); // suggest: type-ahead (renderer/suggest.tsx)
  useEffect(() => { // the paste handler always sees this render's node
    paste.current = (e) => { const p = parsePaste(e.clipboardData?.getData("text") ?? ""); if (p) (e.preventDefault(), node.write(def.pasteTo, p), def.onPaste && node.dispatch(def.onPaste)); };
  });
  useEffect(() => { // web only (a native paste has no text event): several lines or a spreadsheet range go to `pasteTo` as rows, not squashed into one value
    const el = web && def.pasteTo ? (box.current as HTMLElement | null) : null, on = (e: Event) => paste.current(e as ClipboardEvent);
    el?.addEventListener("paste", on);
    return () => el?.removeEventListener("paste", on);
  }, [def.pasteTo]);
  return (
    <View style={[s.field, !search && fit, node.style, variant === "number" && s.number]}>
      {quiet ? null : <Label text={labelText} />}
      <View style={[s.row, { alignItems: "stretch" }]}>
      <TextInput
        ref={box as never}
        value={shown}
        onChange={(e) => { composingNow.current = composing(e); }} // before onChangeText: an IME candidate is provisional
        onChangeText={(t) => (setTouched(true), number && !isNumber(t)) ? setHeld({ text: t, at: value }) : (setHeld(null), node.write(def.value, variant === "pin" ? t.replace(/\D/g, "") : t), def.action && gate.change(composingNow.current, () => node.dispatch(def.action, undefined, { value: t })))} // action: after each change, once a composed word is done; `$event.value` is the new text
        onBlur={() => (setTouched(true), gate.flush(), sg.blur())}
        onFocus={(e) => (sg.focus(), (def.quickAdd || def.onSubmit) && warmQuick(), (e.target as unknown as { scrollIntoView?: (o: object) => void }).scrollIntoView?.({ block: "nearest" }))} // web: keep the field above the soft keyboard (native: the page adjusts its insets)
        {...(web && { dir: "auto" })} // a Telugu or Arabic value in a Latin app (or the reverse) takes its own direction
        placeholder={node.string(def.placeholder)}
        placeholderTextColor={c.muted}
        multiline={tall}
        secureTextEntry={variant === "obscured"}
        selectTextOnFocus={def.selectOnFocus === true} // a tap selects all, so typing replaces it
        autoFocus={def.autoFocus === true}
        enterKeyHint={enterKey(search, tall, def)}
        onSubmitEditing={def.onSubmit || def.quickAdd ? () => (def.quickAdd && node.write(def.quickAdd, quickAdd(value, node.resolve(def.quickFields), new Date(), locale())), def.onSubmit && node.dispatch(def.onSubmit)) : undefined} // Enter writes the line as fields to `quickAdd` (limited to `quickFields`), then runs `onSubmit`
        keyboardType={variant === "number" ? "decimal-pad" : "default"}
        {...(Object.hasOwn(FIELD_PROPS, variant) ? FIELD_PROPS[variant] : {})}
        {...sg.input}
        aria-label={node.string(def.label)}
        aria-required={isRequired(def) || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId(node) : undefined}
        style={[s.input, { flex: 1, minWidth: 0 }, search && { borderRadius: theme.round.pill, paddingLeft: theme.space(10), paddingRight: theme.minTarget, backgroundColor: c.surface }, tall && { minHeight: 96, textAlignVertical: "top" }]}
        {...node.a11y}
      />
      {search ? <SearchMarks def={def} node={node} value={value} empty={() => { gate.cancel(); (box.current as { focus?: () => void } | null)?.focus?.(); }} /> : null}
      {variant === "number" ? (
        <>
          {(["−", "+"] as const).map((sign) => (
            <Pressable key={sign} role="button" aria-label={`${sign === "+" ? "Increase" : "Decrease"} ${node.string(def.label)}`} onPress={() => { const n = String(value ?? "").trim() ? parseNumber(value, { decimal: localeMark(locale()) }) : 0; if (n === null) return; setHeld(null); setTouched(true); const t = String(Math.round((n + (sign === "+" ? 1 : -1)) * 1000) / 1000).replace(".", localeMark(locale()) ?? "."); node.write(def.value, t); def.action && node.dispatch(def.action, undefined, { value: t }); }} style={s.step}>
              <RNText style={[body(), { fontSize: theme.size.xl }]}>{sign}</RNText>
            </Pressable>
          ))}
        </>
      ) : null}
      </View>
      {sg.list}
      {notNumber ? <RNText id={errorId(node)} role="alert" aria-live="polite" style={s.error}>{tw("Enter a number")}</RNText> : <Errors node={node} show={touched || value !== ""} />}
    </View>
  );
};

/** The web switch is drawn 24 px tall; the part that takes the finger is as tall as its row. */
const finger = (v: unknown) => { const i = web ? (v as Element | null)?.querySelector("input") : null; if (i) Object.assign(i.style, { top: `${(SWITCH_MIN - theme.minTarget) / 2}px`, height: `${theme.minTarget}px` }); };
const SWITCH_MIN = 24; // WCAG 2.5.8: a switch is at least 24 CSS px tall (the web switch is 20 by default)
/** With an `action` the box runs it instead of writing `value` (a read-only value, like a system app's); `variant: "switch"` draws a switch. */
const CheckBox: ComponentRenderer = ({ def, node }) => {
  const { accent, accentText } = useAccent(), checked = node.bool(def.value), flip = () => (def.action ? node.dispatch(def.action) : node.write(def.value, !checked));
  if (def.variant === "switch")
    return (
      <View ref={finger} style={[s.row, { minHeight: theme.minTarget, alignItems: "center" }, node.style]}>
        {def.label ? <RNText style={[body(), { flex: 1 }]}>{node.string(def.label)}</RNText> : null}
        <RNSwitch value={checked} disabled={node.failures().length > 0} onValueChange={flip} trackColor={{ true: accent, false: c.border }} thumbColor={c.white} aria-label={node.string(def.label) || undefined} style={web ? { height: SWITCH_MIN } : undefined} hitSlop={SWITCH_MIN / 2} {...node.a11y} />
        <Errors node={node} />
      </View>
    );
  return (
    <View style={node.style}>
      <Pressable role="checkbox" aria-checked={checked} onPress={flip} style={[s.row, { minHeight: theme.minTarget, alignItems: "center" }]} {...node.a11y}>
        <View style={[s.box, checked && { backgroundColor: accent, borderColor: accent }]}>{checked ? <RNText style={[s.check, { color: accentText }]}>✓</RNText> : null}</View>
        <Lead icons text={node.string(def.label)} style={body()} />
      </Pressable>
      <Errors node={node} />
    </View>
  );
};

const ChoicePicker = makeChoicePicker(() => ({ s, c, web, tw, body, useAccent, Label, Errors, Lead } as never));

/** A form field stops at the theme's input width on a wide screen (a stretched text box is hard to read across). One that shares a row takes its share: with a limit on it, the phone's layout gave every field of the row its smallest width. */
const useFieldStyle = (def: Props) => { const wide = useWindowDimensions().width >= 1024, inForm = useContext(InForm), column = useContext(InColumn); return wide && !inForm && (column || typeof def.weight !== "number") ? { maxWidth: theme.page.input } : null; }; // both hooks on every render: a window can grow past 1024
const Slider: ComponentRenderer = ({ def, node }) => {
  const fit = useFieldStyle(def), thick = node.string(def.size) === "large";
  const { accent, accentText } = useAccent(), min = typeof def.min === "number" ? def.min : 0;
  const max = typeof def.max === "number" ? def.max : 100;
  const value = Math.min(max, Math.max(min, node.number(def.value) ?? min));
  const steps = typeof def.steps === "number" && def.steps > 0 ? def.steps : 0;
  const label = node.string(def.label);
  if (steps === max - min && steps > 0 && steps <= 10 && Number.isInteger(min)) {
    const stars = /rat|star|score|quality|enjoy|mood/i.test(label) && min <= 1 && max <= 5;
    const picks = Array.from({ length: steps + 1 }, (_, i) => min + i).filter((n) => !stars || n > 0);
    return (
      <View style={[s.field, fit, node.style]} role="radiogroup" {...node.a11y}>
        <Label text={label} />
        <View style={[s.row, s.wrap]}>
          {picks.map((n) => {
            const on = stars ? n <= value : n === value;
            return (
              <Pressable key={n} role="radio" aria-checked={n === value} aria-label={`${label} ${n}`} onPress={() => node.write(def.value, n)} style={stars ? { padding: 4 } : [s.chip, { minWidth: theme.minTarget, alignItems: "center" }, on && { backgroundColor: accent, borderColor: accent }]}>
                <RNText style={stars ? { fontSize: theme.font.h1, color: on ? c.warn : c.border } : [body(), on && { color: accentText }]}>{stars ? "★" : n}</RNText>
              </Pressable>
            );
          })}
        </View>
        <Errors node={node} />
      </View>
    );
  }
  return (
    <View style={[s.field, fit, node.style]}>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Label text={node.string(def.label)} />
        <RNText style={s.caption}>{value}</RNText>
      </View>
      {web ? ( // a range input: the community slider's web view takes no focus or keys
        createElement("input", { type: "range", min, max, step: steps ? (max - min) / steps : "any", value, "aria-label": label, ...node.a11y, onChange: (e: { target: { value: string } }) => node.write(def.value, Math.round(Number(e.target.value) * 1000) / 1000), style: { width: "100%", height: thick ? theme.minTarget * 1.5 : theme.minTarget, margin: 0, accentColor: accent } })
      ) : <RNSlider style={thick ? { height: theme.minTarget * 1.5, transform: [{ scaleY: 1.4 }] } : undefined} minimumValue={min} maximumValue={max} step={steps ? (max - min) / steps : 0} value={value} accessibilityLabel={label} {...node.a11y}
        onValueChange={(v: number) => node.write(def.value, Math.round(v * 1000) / 1000)} minimumTrackTintColor={accent} maximumTrackTintColor={c.border} thumbTintColor={c.text} />}
      <Errors node={node} />
    </View>
  );
};

// Native date picker is loaded only on phones (web uses the browser's own input).
const Picker = Platform.OS === "web" ? null : (require("@react-native-community/datetimepicker").default as React.ComponentType<Record<string, unknown>>);
const hm = (d: Date) => d.toTimeString().slice(0, 5);
const DateTimeInput: ComponentRenderer = ({ def, node }) => {
  const fit = useFieldStyle(def);
  const { accent, accentText } = useAccent(), date = def.enableDate !== false, time = def.enableTime === true;
  const type = date && time ? "datetime-local" : time ? "time" : "date";
  const v = node.string(def.value);
  const [open, setOpen] = useState(false);
  const [half, setHalf] = useState<Date | null>(null); // Android date-and-time: the picked date, waiting for its time
  const d = !v ? null : new Date(time && !date ? `2000-01-01T${v}` : v.length === 10 ? `${v}T${time ? "00" : "12"}:00` : v);
  const ok = d && !isNaN(+d);
  const put = (x: Date) => node.write(def.value, type === "date" ? ymd(x) : type === "time" ? hm(x) : `${ymd(x)}T${hm(x)}`);
  const pretty = !ok ? tw("Pick…") : [date && d.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }), time && d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })].filter(Boolean).join(" · ");
  const label = node.string(def.label);
  const quick: [string, number][] = date && def.quick ? [[tw("Today"), 0], [tw("Tomorrow"), 1], [tw("Next week"), 7]] : [];
  return (
    <View style={[s.field, fit, node.style]}>
      <Label text={label} />
      {Platform.OS === "web" ? (
        <View>{/* the field reads as the app's own (formatted date, themed); the browser's picker opens from an invisible input over it */}
          <View style={s.input} pointerEvents="none"><RNText style={[body(), !ok && { color: c.muted }]}>{pretty}</RNText></View>
          {createElement("input", { type, value: v, "aria-label": label || type, onClick: (e: { currentTarget: { showPicker?: () => void } }) => { try { e.currentTarget.showPicker?.(); } catch { /* not user-activated */ } }, onChange: (e: { target: { value: string } }) => node.write(def.value, e.target.value), style: { position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", colorScheme: theme.mode } })}
        </View>
      ) : (
        <Pressable role="button" aria-label={label} onPress={() => setOpen(!open)} style={s.input} {...node.a11y}>
          <RNText style={[body(), !ok && { color: c.muted }]}>{pretty}</RNText>
        </Pressable>
      )}
      {open && Picker ? (
        <Picker key={half ? "time" : "date"} value={half ?? (ok ? d : new Date())} mode={type === "datetime-local" ? (Platform.OS === "ios" ? "datetime" : half ? "time" : "date") : type} display={Platform.OS === "ios" ? (type === "time" ? "spinner" : "inline") : "default"} themeVariant={theme.mode}
          onChange={(e: { type: string }, x?: Date) => {
            const next = e.type === "set" && x;
            if (Platform.OS === "android" && type === "datetime-local" && !half && next) return setHalf(next); // date first, then the time picker; nothing is written until both are set
            setOpen(Platform.OS === "ios" && !half);
            setHalf(null);
            if (next) put(next);
          }} />
      ) : null}
      {quick.length ? (
        <View style={[s.row, s.wrap]}>
          {quick.map(([name, days]) => {
            const t = new Date(); t.setDate(t.getDate() + days); // by the calendar: the day the clocks change has 23 or 25 hours
            const on = v.startsWith(ymd(t));
            return (
              <Pressable key={name} role="button" onPress={() => (put(ok && time ? new Date(`${ymd(t)}T${hm(d)}`) : t), setOpen(false))} style={[s.chip, on && { backgroundColor: accent, borderColor: accent }]}>
                <RNText style={[s.caption, { color: on ? accentText : c.text }]}>{name}</RNText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <Errors node={node} />
    </View>
  );
};

/** Text inside a Button inherits the button's text color; a caption stays a caption (a card's description). */
const ButtonAwareText: ComponentRenderer = (props) => {
  const color = useContext(ButtonTextColor), plainText = useContext(PlainText), ink = useContext(Ink), app = useAppName(), lines = typeof props.def.maxLines === "number" ? props.def.maxLines : undefined;
  if (!color || props.def.variant === "caption") { // the app's own name as a heading says again what the top bar says: left out
    const t = props.node.string(props.def.text);
    if (app && !color && (/^h[1-3]$/.test(String(props.def.variant)) || /^\s*#{1,2}\s/.test(t)) && plain(t) === plain(app)) return <View style={{ flexGrow: 1, flexShrink: 1 }} />;
    return text(props, plainText, ink);
  }
  return <Lead icons lines={lines} text={props.node.string(props.def.text)} style={[body(), s.bold, { color }, props.node.style]} />;
};

export const basicRendererCatalog: RendererCatalog = {
  id: BASIC_CATALOG_ID,
  components: {
    Text: ButtonAwareText,
    Image,
    Icon,
    Video: Media(220),
    AudioPlayer: Media(64),
    Row: listOf(flex("row")),
    Column: listOf(flex("column")),
    List: listOf(List),
    Card,
    Tabs,
    Modal,
    Divider,
    Button,
    TextField,
    CheckBox,
    ChoicePicker,
    Slider,
    DateTimeInput,
  } satisfies Record<BasicComponentType, ComponentRenderer>,
};

/** Text styles read at each draw: Indian scripts need more line height and no letter-spacing (theme.ts lh, track), and a language switch has no reload. */
const body = () => ({ color: c.text, fontSize: theme.font.body, lineHeight: lh(22) });
const lab = () => ({ color: c.muted, fontSize: theme.font.caption, fontWeight: theme.look.type.weight.label, fontFamily: theme.look.type.label, textTransform: "none" as const, letterSpacing: track(0) });
const fixed = StyleSheet.create({
  bold: { fontWeight: theme.look.type.weight.strong },
  row: { flexDirection: "row", gap: theme.space(2) },
  column: { flexDirection: "column", gap: theme.space(3) },
  wrap: { flexWrap: "wrap" },
  panel: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius, overflow: "hidden" },
  line: { paddingVertical: theme.space(3), paddingHorizontal: theme.space(4) },
  image: { borderRadius: theme.radius, backgroundColor: c.raised },
  pill: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: theme.round.pill, paddingHorizontal: theme.space(3) },
  card: { ...panelStyle("card"), padding: theme.space(4) },
  modalCard: { ...panelStyle("card", { solid: true }), padding: theme.space(4) }, // a sheet over a page must hide the page: never the translucent fill
  dividerH: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, alignSelf: "stretch" },
  dividerV: { width: StyleSheet.hairlineWidth, backgroundColor: c.border, alignSelf: "stretch" },
  tabBar: { flexDirection: "row", gap: theme.space(1), borderBottomColor: c.border, borderBottomWidth: 1 },
  tab: { paddingVertical: theme.space(2), paddingHorizontal: theme.space(3), minHeight: theme.minTarget, justifyContent: "center" },
  sideTabs: { width: theme.nav.rail - theme.space(8), gap: theme.space(1), paddingRight: theme.space(3) },
  backdrop: { flex: 1, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center", padding: theme.space(6) },
  modal: { minWidth: 280, width: "100%", maxWidth: 560, gap: theme.space(3), overflow: "hidden" },
  modalX: { position: "absolute", top: theme.space(2), right: theme.space(2), zIndex: 2, minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center" },
  button: { minWidth: theme.minTarget, borderRadius: theme.radius, paddingVertical: theme.space(2.5), paddingHorizontal: theme.space(4), minHeight: theme.minTarget, alignItems: "center", justifyContent: "center" },
  buttonDefault: { backgroundColor: c.raised, borderColor: c.border, borderWidth: 1 },
  glide: { transitionProperty: "opacity, transform", transitionDuration: `${theme.motion.fast}ms`, transitionTimingFunction: theme.motion.curve } as ViewStyle,
  buttonBorderless: { backgroundColor: "transparent" },
  navBar: { flexDirection: "row", alignItems: "center", gap: theme.space(0.5), padding: theme.space(1), backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: theme.round.pill, alignSelf: "flex-start" },
  navChip: { backgroundColor: "transparent", borderRadius: theme.round.pill, paddingHorizontal: theme.space(3.5), paddingVertical: theme.space(1), minHeight: theme.minTarget },
  buttonDanger: { backgroundColor: c.raised, borderColor: c.danger, borderWidth: 1 },
  buttonTextBorderless: { color: c.accent, fontWeight: "700" },
  field: { gap: theme.space(1.5) },
  number: { minWidth: theme.minTarget * 2 + theme.space(22) }, // − and + and about five digits: narrower, the + lies over the next field and the number can't be read
  step: { minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.radius - 4, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: c.muted, alignItems: "center", justifyContent: "center" },
  chip: { minHeight: theme.minTarget, minWidth: theme.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.round.pill, borderWidth: 1, borderColor: c.border, paddingVertical: theme.space(1.5), paddingHorizontal: theme.space(3), backgroundColor: c.raised },
});
/** The styles; the ones with a text size are made when drawn: it can change while Utopia runs (theme.ts setTextScale). */
const s = {
  ...fixed,
  get caption() { return { color: c.muted, fontSize: theme.font.caption }; },
  get error() { return { color: c.danger, fontSize: theme.font.caption }; },
  get icon() { return { color: c.text, fontSize: theme.size.xl }; },
  get input() { return { color: c.text, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius - 4, paddingHorizontal: theme.space(3), paddingVertical: theme.space(2.5), minHeight: theme.minTarget, fontSize: theme.font.body }; },
  get check() { return { color: c.accentText, fontWeight: "900", fontSize: theme.size.md } as const; },
};
