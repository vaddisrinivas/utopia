import { useReduceMotion } from "./motion";
import { createContext, createElement, useContext, type ContextType, useEffect, useRef, useState, type ReactNode } from "react";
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
import { Empty, held } from "./ui";
import { Collection, type CollectionDef } from "./Collection";
import { BASIC_CATALOG_ID, type BasicComponentType } from "@utopia/a2ui";
import { StackedRow, type ComponentRenderer, type NodeApi, type RendererCatalog } from "./Surface";
import { composeGate, composing } from "./ime";
import { ago } from "./asof";
import { parsePaste } from "./paste";
import { cardColumns, columnsFor, stacked, useWindowClass } from "./layout";
import RNSlider from "@react-native-community/slider";
import { Image as XImage, type ImageContentFit } from "expo-image";
import { glyph, KIT, md, OnFill, useLoadable } from "./kit";
import { Depth } from "./Tilt";
import { money } from "./money";
import { AGENDA, prettyDates, when } from "./when";
import { useSuggest } from "./suggest";
import { quickAdd } from "@utopia/import/quickadd";
import { warmQuick } from "@utopia/util/quickadd";
import { Reorder } from "./reorder";
import { emptyFigure } from "./emptyStats";
import { Hoist, PublishHead, PublishMenu, PublishTabs, type Act } from "./chrome";
import { Ink, Lead, TileGrid, hasIcon, plain, spaced, tidy, useAccent, useAppName } from "./look";
import { theme } from "@utopia/theme/theme";
import { FormLabel, InForm } from "./form";
import { layoutFor } from "@utopia/kit/registry";
import { Blur, Panel, panelStyle } from "./panel";
import { lh, track, w as tw, locale } from "./host";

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
function Clamped({ text, lines, style }: { text: string; lines?: number; style: StyleProp<RNTextStyle> }) {
  const [open, setOpen] = useState(false), pressable = useContext(InButton); // inside a Button the Text takes no press: the button gets it
  if (!lines && hasIcon(text)) return <Lead icons text={text} style={style} />; // a short line that starts with an emoji the icon set knows: the icon, not a platform's drawing
  return <RNText numberOfLines={open ? undefined : lines} {...(lines && !pressable ? { onPress: () => setOpen(!open) } : {})} {...(web && { dir: "auto" })} style={style}>{spaced(text)}</RNText>;
}
/** Plain text, or markdown (headings, **bold**, lists, links, bare URLs) when it looks like markdown. Inside Utopia's own apps
 * (PlainText) markdown is opt-in, `markdown: true`: they show other apps' names and imported cells, which must never become links. */
const ONE_LINE = /^\s*(?:(#{1,3})\s+|\*\*)?(.*?)(?:\*\*)?\s*$/;
const MDISH = /[*_#`[]|https?:\/\/|^\s*([-+]|\d+\.)\s/m;
export const PlainText = createContext(false);
/** A Text's heading variants (A2UI h1 to h5): one section size and one title size, never a size an app chooses. */
const HEADS: Record<string, RNTextStyle> = { h1: { fontSize: theme.font.h2, fontWeight: theme.look.type.weight.title }, h2: { fontSize: theme.font.h2, fontWeight: theme.look.type.weight.title, marginTop: theme.space(2) }, h3: { fontSize: theme.font.h3, fontWeight: theme.look.type.weight.title, marginTop: theme.space(2) }, h4: { fontWeight: theme.look.type.weight.title }, h5: { fontWeight: theme.look.type.weight.title } };
const text = ({ def, node }: Parameters<ComponentRenderer>[0], plain: boolean, ink: ContextType<typeof Ink> = null) => {
  const tone = ({ bad: c.danger, good: c.good, warn: c.warn, muted: c.muted, accent: ink?.accent ?? c.accent, onFill: c.black } as Record<string, string>)[node.string(def.color)] ?? (ink ? (def.variant === "caption" ? ink.muted : ink.text) : undefined); // a tone, never a raw colour; on a bar with its own fill, the bar's ink
  const t = def.currency !== undefined ? money(node.string(def.text), node.string(def.currency), locale()) : node.string(def.text), base = { ...(def.variant === "caption" ? s.caption : body()), ...(HEADS[String(def.variant)] ?? null), ...(def.align === "center" && { textAlign: "center" as const }), ...(tone && { color: tone }) };
  const markdown = def.markdown === true || (!plain && def.markdown !== false && MDISH.test(t));
  const marked = markdown && !t.includes("\n") ? ONE_LINE.exec(t) : null; // "**🏋️ Strength**", "## 📅 Plan": one bold or heading line led by an emoji the set knows: its icon, not a platform's drawing
  if (marked && !/[*_`[\n]/.test(marked[2]) && hasIcon(marked[2])) { const h = marked[1]?.length ?? 0; return <View style={node.style} {...node.a11y}><Lead icons text={marked[2]} style={[base, s.bold, h ? { fontSize: [theme.font.title, theme.font.h2, theme.font.h3][h - 1] } : null]} /></View>; }
  const age = def.asOf !== undefined ? ago(node.resolve(def.asOf), locale()) : ""; // a connector's or cache's value says how old it is, and whether it is an estimate
  const agenda = !markdown && def.variant !== "caption" ? AGENDA.exec(t) : null; // "2026-12-14 15:00 · Dentist": a row, the day and time beside what it is
  if (agenda) return <View style={[node.style, { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: theme.space(3), rowGap: theme.space(0.5) }]} {...node.a11y}><RNText style={[s.caption, { minWidth: 176, fontVariant: ["tabular-nums"] }]}>{when(agenda[1], locale())}</RNText><RNText style={[base, s.bold, { flexGrow: 1, flexBasis: 140 }]}>{prettyDates(agenda[2], locale())}</RNText></View>;
  return <View style={node.style} {...node.a11y}>{markdown ? md(t, base) : <Clamped text={(def.estimated === true ? "≈ " : "") + tidy(prettyDates(t, locale()), tw("Goal"))} lines={typeof def.maxLines === "number" ? def.maxLines : undefined} style={base} />}{age ? <RNText style={s.caption}>{`⏱ ${age}`}</RNText> : null}</View>;
};

const Image: ComponentRenderer = ({ def, node }) => {
  const url = node.string(def.url), ok = useLoadable(), [failed, setFailed] = useState(0), [again, setAgain] = useState(0); // remote images load only from the app's hosts
  if (url && ok(url) && failed > again) // a picture that is missing, still on another device or won't load: say so, with a way to try again, never an empty box
    return <Pressable role="button" onPress={() => setAgain(failed)} accessibilityLabel={tw("Couldn't load this picture. Tap to try again.")} style={[s.image, IMAGE_SIZE[String(def.variant)] ?? IMAGE_SIZE.mediumFeature, { alignItems: "center", justifyContent: "center", padding: theme.space(2) }, node.style]}><RNText style={{ color: c.muted, textAlign: "center" }}>{tw("Couldn't load this picture. Tap to try again.")}</RNText></Pressable>;
  return !url || !ok(url) ? null : (
  <XImage
    key={again}
    onError={() => setFailed((n) => n + 1 + again)}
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

type Def = NonNullable<ReturnType<NodeApi["def"]>>;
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

/** A strip that scrolls sideways says so: its right edge fades into the page (web; a phone shows the cut itself). */
const EdgeFade = () => isWeb() ? <View pointerEvents="none" style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 28, backgroundImage: `linear-gradient(to right, transparent, ${c.bg})` } as object} /> : null;

const def_empty = (node: NodeApi, id: unknown): boolean => emptyFigure(node.string(node.def(id)?.value));

const flex = (direction: "row" | "column"): ComponentRenderer =>
  function Flex({ def, node }) {
    const linky = useContext(LinkButton), cls = useWindowClass(), kids = node.children(def.children), hoist = useContext(Hoist), app = useAppName();
    const head = direction === "row" && hoist && Array.isArray(def.children) ? headRow(node, def.children, app) : null;
    if (head) return <PublishHead primary={head.primary} extra={head.extra} />; // the route draws it in the header bar
    const ids = childIds(def.children);
    const ext = layoutFor(direction === "row" ? "Row" : "Column", node, ids); if (ext) return <ext.render node={node} ids={ids} />; // a layout from packages/kit (the add/edit form)
    const tiles = direction === "row" && ids.length > 1 && ids.every((id) => node.kind(id) === "Stat"); // a row of tiles is a grid: 2 across on a phone, up to 4 on a desktop
    const pair = direction === "column" && ids.length > 1 && ids.length < 4 && ids.every((id) => node.kind(id) === "Text") && ids.slice(1).every((id) => node.def(id)?.variant === "caption"); // a title with its notes under it is one block: close, not a column's usual gap
    const dir = direction === "row" && stacked(cls, def.stackBelow) ? "column" : direction, cols = direction === "row" ? columnsFor(cls, def.columns) : 0; // responsive hints (U040)
    const chips = direction === "row" && ids.length > 2 && ids.every((id) => node.kind(id) === "Button") && ["spaceBetween", "spaceAround", "spaceEvenly"].includes(String(def.justify)); // buttons of a set sit together from the left, not spread across the screen
    const wraps = direction === "row" && def.wrap === true; // `wrap: true`: a row of chips runs onto more lines inside its column
    const buttons = direction === "row" && ids.length > 1 && ids.every((id) => node.kind(id) === "Button" && node.def(id)?.variant !== "borderless"); // buttons that are buttons (Sync now, Check, Copy) wrap onto a second line: none is cut at the screen edge
    if (!kids.length && typeof def.children === "object" && !Array.isArray(def.children)) return null; // an empty list's placeholder takes no gap
    if (tiles && ids.every((id) => def_empty(node, id))) return null; // every tile reads zero: tiles of zeros look broken, the empty state speaks instead
    if (tiles) return <TileGrid kids={kids} style={node.style} a11y={node.a11y} />;
    const box = (
      <View
        style={[
          dir === "row" ? s.row : s.column,
          pair && { gap: theme.space(0.5) },
          def.shape === "pill" && s.pill, // `shape: "pill"`: a rounded, outlined box (a search field's look)
          (cols > 0 || chips || buttons || wraps) && dir === "row" && [s.wrap, cols > 0 && { width: "100%", alignSelf: "stretch" }],
          { justifyContent: chips ? "flex-start" : JUSTIFY[String(def.justify)] ?? "flex-start", alignItems: ALIGN[String(def.align)] ?? (dir === "row" ? "center" : "stretch") },
          node.style,
        ]}
        {...node.a11y}
      >
        {(cols > 0 && dir === "row" ? kids.map((k, i) => <View key={i} style={{ flexBasis: `${100 / cols - 2}%`, flexGrow: 1, minWidth: 0 }}>{k}</View>) : kids)}
      </View>
    );
    const stack = <StackedRow.Provider value={dir !== direction}><InColumn.Provider value={dir === "column"}>{box}</InColumn.Provider></StackedRow.Provider>;
    return linky ? <ButtonTextColor.Provider value={null}><LinkButton.Provider value={false}>{stack}</LinkButton.Provider></ButtonTextColor.Provider> : stack; // a text button holding a layout (a choice row): its texts keep their own colours
  };

/** The app screen's scroller (AppPage): where it's scrolled to and how tall it is, the view its content sits in, and news of either changing (`true`: a layout). */
export type Page = { at(): { y: number; h: number }; content(): HostInstance | null; on(f: (layout: boolean) => void): () => void };
/** Set inside AppPage: a long List there renders only the rows near the screen. */
export const VirtualPage = createContext<Page | null>(null);
const LONG = 60, STEP = 20; // up to LONG rows render all at once, as everywhere else; past it, rows come and go STEP at a time
const List: ComponentRenderer = ({ def, node }) => {
  const cls = useWindowClass(), hoist = useContext(Hoist), horizontal = def.direction === "horizontal", page = useContext(VirtualPage), rows = page && !horizontal ? node.rows(def.children) : null;
  const align = { alignItems: ALIGN[String(def.align)] ?? (horizontal ? "center" : "stretch") };
  const listed = def.item ? node.resolve({ "@path": (def.children as { path?: string } | undefined)?.path ?? "" }) : undefined, none = def.empty !== undefined && !(rows ? rows.length : def.item ? Array.isArray(listed) && listed.length : node.children(def.children).length); // T023: an empty list says why, naming the filters in force (`scope`)
  if (none) return <View style={node.style} role="status" {...node.a11y}><Empty compact icon={node.string(def.emptyIcon) || undefined} note={node.string(def.empty)}>{node.string(def.scope) ? <RNText style={s.caption}>{node.string(def.scope)}</RNText> : null}</Empty></View>; // one empty state everywhere (ui.tsx Empty): one muted line, the section's own small icon (`emptyIcon`) or none
  // A row of buttons is a tab or nav row: on a narrow screen it wraps to a second line, so every tab shows (a row of cards still scrolls sideways)
  const ids: unknown[] = Array.isArray(def.children) ? def.children : [(def.children as { componentId?: unknown } | undefined)?.componentId];
  if (!horizontal && def.item) return <Collection def={def as unknown as CollectionDef} node={node} />; // ADR 0040: one way to show things you own or act on
  if (!horizontal && def.drag) return <Reorder def={def} node={node} />; // drag-reorder (renderer/reorder.tsx)
  if (!horizontal && (def.select !== undefined || def.keys === true)) return <Picked def={def} node={node} />;
  if (horizontal && ids.length > 1 && ids.every((id) => node.kind(id) === "Stat")) return ids.every((id) => def_empty(node, id)) ? null : <TileGrid kids={node.children(def.children)} style={node.style} a11y={node.a11y} />; // tiles in a row are a grid: none is cut off at the edge
  if (horizontal && ids.length && ids.every((id) => node.kind(id) === "Button" && node.def(id)?.width !== undefined)) // a row of cards (buttons with a width): a shelf on a phone, a grid elsewhere
    return <Cards kids={node.children(def.children)} card={Number(node.def(ids[0])?.width)} rows={node.number(def.rows)} shelf={cls === "compact"} style={node.style} a11y={node.a11y} />;
  if (horizontal && ids.length && ids.every((id) => node.kind(id) === "Button" && node.def(id)?.width === undefined)) { // a row of buttons is a tab bar: one segmented control, scrolling on a phone, the screen you are on filled
    const places = hoist && cls !== "medium" && ids.length > 1 && ids.length <= 9 && ids.every((id) => navTo(node, id)) ? ids.map((id) => ({ ...actOf(node, id), on: navTo(node, id) === node.surfaceId }) as Act) : null; // sections of the app: the route draws them (a bottom bar on a phone, a column when expanded), not this scroller
    if (places && places.every((p) => p.label)) return <PublishTabs tabs={places} />;
    if (!ids.every((id) => node.def(id)?.variant === "borderless" && node.kind(node.def(id)?.child) !== "Glyph")) return <View style={[node.style, s.row, s.wrap, { gap: theme.space(2) }]} {...node.a11y}>{node.children(def.children)}</View>; // buttons that are buttons (Open file, Paste link) or swatches wrap as they are: a bordered strip round bordered chips is a border in a border, and a scroller cuts the last one at the edge
    const bar = <NavRow.Provider value><View style={s.navBar}>{node.children(def.children)}</View></NavRow.Provider>;
    return cls === "compact" ? <View style={[node.style, { flexGrow: 0 }]}><ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} {...node.a11y}>{bar}</ScrollView><EdgeFade /></View> : <View style={[node.style, { alignItems: "flex-start" }]} {...node.a11y}>{bar}</View>;
  }
  if (horizontal && !node.children(def.children).length) return null; // an empty strip (the faces of nobody) takes no room
  const pill = ids.length === 1 && node.kind(ids[0]) === "Row" && (node.def(ids[0])?.children as unknown[] | undefined)?.every?.((k) => node.kind(k) === "Column"); // a choice made of one button per option (Small, Default, Large): it wraps like chips, so the last is never cut at the edge
  if (horizontal && pill) return <View style={[node.style, s.row, s.wrap, { gap: theme.space(2) }]} {...node.a11y}>{node.children(def.children)}</View>;
  const deep = node.resolve(def.depth) === true; // `depth: true`: every row tips toward the pointer or the phone's tilt
  if (page && rows && rows.length > LONG) return <Rows page={page} rows={rows} style={[s.column, align, node.style]} a11y={node.a11y} deep={deep} />;
  if (!horizontal && ids.length && ids.every((id) => node.kind(id) === "Text")) // lines of text are rows of one panel, each with its own line under it
    return <View style={[s.panel, node.style]} {...node.a11y}>{node.children(def.children).map((k, i) => <View key={i} style={[s.line, i > 0 && { borderTopWidth: 1, borderTopColor: c.border }]}>{k}</View>)}</View>;
  return (
    <ScrollView horizontal={horizontal} showsHorizontalScrollIndicator={false} style={[node.style, horizontal && { flexGrow: 0 }]} contentContainerStyle={[horizontal ? s.row : s.column, align]} {...node.a11y}>
      {deep ? node.children(def.children).map((k, i) => <Depth key={i}>{k}</Depth>) : node.children(def.children)}
    </ScrollView>
  );
};

/**
 * A vertical List with `select` (a bound list of row ids) or `keys: true`. Web: Shift-click takes the rows from the last one clicked, Cmd/Ctrl-click toggles one, Esc clears;
 * a plain click acts as it always did. `keys`: ArrowDown/ArrowUp move between the rows (from a text field too, which ArrowUp returns to), Enter takes the row.
 */
function Picked({ def, node }: { def: Parameters<ComponentRenderer>[0]["def"]; node: NodeApi }) {
  const box = useRef<HostInstance>(null), anchor = useRef(0), typing = useRef<HTMLElement | null>(null), kids = node.children(def.children);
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
function Cards({ kids, card, rows, shelf, style, a11y }: { kids: ReactNode[]; card: number; rows?: number; shelf: boolean; style: StyleProp<ViewStyle>; a11y: Record<string, unknown> }) {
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
  return (node.resolve(def.depth) ?? theme.depth) === true ? <Depth>{card}</Depth> : card;
};

const Divider: ComponentRenderer = ({ def, node }) => (
  <View style={[def.axis === "vertical" ? s.dividerV : s.dividerH, node.style]} {...node.a11y} />
);

/** The tabs of an app (ADR 0053): a strip along the top that scrolls on a phone, and a column of places beside the content where the window is expanded, like a sidebar. Where they are never changes what they say. */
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
        : cls === "compact" && tabs.length > 3 ? <View><ScrollView horizontal showsHorizontalScrollIndicator={false} style={[s.tabBar, { flexGrow: 0 }]} contentContainerStyle={s.row} role="tablist">{items}</ScrollView><EdgeFade /></View>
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
    const h = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", h, true); // capture: a text field inside does not swallow it
    return () => document.removeEventListener("keydown", h, true);
  });
  const lift = useContext(Hoist) && def.trigger !== undefined && !def.side && ["Icon", "Glyph"].includes(String(node.kind(node.def(def.trigger)?.child))) ? actOf(node, def.trigger) : null; // an icon-only "…" trigger on an app page moves into the shell's ⋯ menu
  if (def.side) return open ? <View role="dialog" style={[{ position: "absolute", top: 0, right: 0, bottom: 0, zIndex: 20, padding: theme.space(3), backgroundColor: theme.paper.surface, borderLeftWidth: 1, borderLeftColor: theme.paper.border }, node.bool(def.wide) ? { left: 0 } : { width: 440 }]} {...node.a11y}>{node.child(def.content)}</View> : null; // `side`: a panel over the right of the page (a peek), `wide` fills it
  return (
    <View style={node.style} {...node.a11y}>
      {lift && <PublishMenu act={{ ...lift, run: () => setOpen(true) }} />}
      {def.trigger !== undefined && !lift && <ModalTrigger.Provider value={() => setOpen(true)}>
        <Pressable role="button" onPress={() => setOpen(true)}>{node.child(def.trigger)}</Pressable>
      </ModalTrigger.Provider>}
      <RNModal visible={open} transparent animationType={still ? "none" : "fade"} onRequestClose={() => setOpen(false)}>
        <View style={s.backdrop}>
          <Pressable role="button" aria-label={tw("Close")} onPress={() => setOpen(false)} style={StyleSheet.absoluteFill} />{/* tap outside closes */}
          <View style={[s.card, s.modal, { maxHeight: tall * 0.86 }]}>
            <Pressable style={s.modalX} onPress={() => setOpen(false)} role="button" aria-label={tw("Close")}><RNText style={{ color: c.muted, fontSize: theme.size.lg }} aria-hidden>✕</RNText></Pressable>
            {/* over the page, scrolling inside the sheet when taller than the screen: its lists render every row */}
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: theme.space(3), paddingRight: theme.space(1) }} keyboardShouldPersistTaps="handled">
              <VirtualPage.Provider value={null}>{node.child(def.content)}</VirtualPage.Provider>
            </ScrollView>
          </View>
        </View>
      </RNModal>
    </View>
  );
};

const Button: ComponentRenderer = ({ def, node }) => {
  const openModal = useContext(ModalTrigger);
  const disabled = node.failures().length > 0;
  const nav = useContext(NavRow) && node.string(def.variant) === "borderless", listed = useContext(InColumn) && node.string(def.variant) === "borderless" && !nav;
  const to = nav ? node.string((def.action as { event?: { context?: { to?: unknown } } } | undefined)?.event?.context?.to) : "", here = nav && !!to && to === node.surfaceId; // this tab is the screen shown
  const variant = node.string(def.variant) || "default", composite = ["Row", "Column"].includes(node.kind(def.child) ?? "") && def.width === undefined; // may be bound, e.g. primary when chosen
  const { accent, accentText } = useAccent(), cls = useWindowClass(), still = useReduceMotion(), cell = useContext(Cell), ink = useContext(Ink), fit = useFieldStyle();
  return (
    <Pressable
      role="button"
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
    >
      <InButton.Provider value><ButtonTextColor.Provider value={variant === "primary" ? accentText : variant === "borderless" ? (nav ? (here ? accentText : ink?.text ?? c.text) : accent) : variant === "danger" ? c.danger : c.text}>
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
const SEARCH = () => new RegExp(`^(${["search", "find", "filter", tw("Search"), tw("Find")].map((x) => x.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "")).filter(Boolean).join("|")})\\b`, "iu");
const TextField: ComponentRenderer = ({ def, node }) => {
  const fit = useFieldStyle();
  const variant = String(def.variant ?? "shortText"), labelText = node.string(def.label), place = node.string(def.placeholder);
  const search = variant === "shortText" && def.multiline !== true && (SEARCH().test(labelText.trim()) || SEARCH().test(place.trim())), quiet = search || asks(labelText, place); // a search box is a pill with its icon; no label over it
  const value = node.string(def.value);
  const [touched, setTouched] = useState(false); // don't scold before the user has typed
  const composingNow = useRef(false);
  const invalid = (touched || value !== "") && node.failures().length > 0;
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
    <View style={[s.field, !search && fit, node.style]}>
      {quiet ? null : <Label text={labelText} />}
      <View style={[s.row, { alignItems: "stretch" }]}>
      {search ? <View pointerEvents="none" style={{ position: "absolute", left: theme.space(3.5), top: 0, bottom: 0, justifyContent: "center", zIndex: 1 }}>{glyph("magnify", 18, c.muted)}</View> : null}
      <TextInput
        ref={box as never}
        value={variant === "number" && node.resolve(def.value) === 0 && place ? "" : value} // a stored 0 reads as the placeholder (0.00), not as typed
        onChange={(e) => { composingNow.current = composing(e); }} // before onChangeText: an IME candidate is provisional
        onChangeText={(t) => (setTouched(true), node.write(def.value, variant === "pin" ? t.replace(/\D/g, "") : t), def.action && gate.change(composingNow.current, () => node.dispatch(def.action, undefined, { value: t })))} // action: after each change, once a composed word is done; `$event.value` is the new text
        onBlur={() => (setTouched(true), gate.flush(), sg.blur())}
        onFocus={(e) => (sg.focus(), def.quickAdd && warmQuick(), (e.target as unknown as { scrollIntoView?: (o: object) => void }).scrollIntoView?.({ block: "nearest" }))} // web: keep the field above the soft keyboard (native: the page adjusts its insets)
        {...(web && { dir: "auto" })} // a Telugu or Arabic value in a Latin app (or the reverse) takes its own direction
        placeholder={node.string(def.placeholder)}
        placeholderTextColor={c.muted}
        multiline={variant === "longText"}
        secureTextEntry={variant === "obscured"}
        selectTextOnFocus={def.selectOnFocus === true} // a tap selects all, so typing replaces it
        autoFocus={def.autoFocus === true}
        onSubmitEditing={def.onSubmit || def.quickAdd ? () => (def.quickAdd && node.write(def.quickAdd, quickAdd(value, node.resolve(def.quickFields), new Date(), locale())), def.onSubmit && node.dispatch(def.onSubmit)) : undefined} // Enter writes the line as fields to `quickAdd` (limited to `quickFields`), then runs `onSubmit`
        keyboardType={variant === "number" ? "decimal-pad" : "default"}
        {...(Object.hasOwn(FIELD_PROPS, variant) ? FIELD_PROPS[variant] : {})}
        {...sg.input}
        aria-label={node.string(def.label)}
        aria-required={isRequired(def) || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId(node) : undefined}
        style={[s.input, { flex: 1 }, search && { borderRadius: theme.round.pill, paddingLeft: theme.space(10), backgroundColor: c.surface }, variant === "longText" && { minHeight: 96, textAlignVertical: "top" }]}
        {...node.a11y}
      />
      {variant === "number" ? (
        <>
          {(["−", "+"] as const).map((sign) => (
            <Pressable key={sign} role="button" aria-label={`${sign === "+" ? "Increase" : "Decrease"} ${node.string(def.label)}`} onPress={() => (setTouched(true), node.write(def.value, String(Math.round(((Number(value) || 0) + (sign === "+" ? 1 : -1)) * 1000) / 1000)))} style={s.step}>
              <RNText style={[body(), { fontSize: theme.size.xl }]}>{sign}</RNText>
            </Pressable>
          ))}
        </>
      ) : null}
      </View>
      {sg.list}
      <Errors node={node} show={touched || value !== ""} />
    </View>
  );
};

const SWITCH_MIN = 24; // WCAG 2.5.8: a switch is at least 24 CSS px tall (the web switch is 20 by default)
/** With an `action` the box runs it instead of writing `value` (a read-only value, like a system app's); `variant: "switch"` draws a switch. */
const CheckBox: ComponentRenderer = ({ def, node }) => {
  const { accent, accentText } = useAccent(), checked = node.bool(def.value), flip = () => (def.action ? node.dispatch(def.action) : node.write(def.value, !checked));
  if (def.variant === "switch")
    return (
      <View style={[s.row, node.style]}>
        {def.label ? <RNText style={[body(), { flex: 1 }]}>{node.string(def.label)}</RNText> : null}
        <RNSwitch value={checked} disabled={node.failures().length > 0} onValueChange={flip} trackColor={{ true: accent, false: c.border }} thumbColor={c.white} aria-label={node.string(def.label) || undefined} style={web ? { height: SWITCH_MIN } : undefined} hitSlop={SWITCH_MIN / 2} {...node.a11y} />
        <Errors node={node} />
      </View>
    );
  return (
    <View style={node.style}>
      <Pressable role="checkbox" aria-checked={checked} onPress={flip} style={[s.row, { minHeight: theme.minTarget }]} {...node.a11y}>
        <View style={[s.box, checked && { backgroundColor: accent, borderColor: accent }]}>{checked ? <RNText style={[s.check, { color: accentText }]}>✓</RNText> : null}</View>
        <Lead icons text={node.string(def.label)} style={body()} />
      </Pressable>
      <Errors node={node} />
    </View>
  );
};

const ChoicePicker: ComponentRenderer = ({ def, node }) => {
  const [filter, setFilter] = useState(""), [open, setOpen] = useState(false), { accent, accentText } = useAccent();
  const multiple = def.variant === "multipleSelection", menu = def.displayStyle === "menu"; // menu: one row showing the pick; the options open under it (long lists)
  const raw = node.resolve(def.value);
  const selected = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? [raw] : [];
  const bound = node.resolve(def.options); // options may also come from data: {"@path": "/somewhere"} → [{label, value}]
  const options = (Array.isArray(def.options) ? def.options : Array.isArray(bound) ? bound : []) as { label?: unknown; value?: unknown }[];
  const visible = options.filter((o) => !filter || node.string(o.label).toLowerCase().includes(filter.toLowerCase()));
  const toggle = (v: string) =>
    (node.write(def.value, multiple ? (selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]) : [v]), !multiple && setOpen(false));
  const chips = visible.map((o) => {
    const v = String(o.value);
    const on = selected.includes(v);
    return (
      <Pressable key={v} role={multiple ? "checkbox" : "radio"} aria-checked={on} onPress={() => toggle(v)} style={({ pressed }) => [s.chip, web && s.glide, on && { backgroundColor: accent, borderColor: accent }, pressed && { opacity: 0.8 }]}>
        <Lead icons text={node.string(o.label)} style={[body(), on && { color: accentText }]} />
      </Pressable>
    );
  });
  const root = useRef<HostInstance>(null);
  useEffect(() => { // menu popup closes on Escape or a press outside it
    if (!web || !menu || !open) return;
    const away = (e: Event) => { const el = root.current as unknown as HTMLElement | null; if (el && e.target instanceof Node && !el.contains(e.target)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [menu, open]);
  const rows = visible.map((o) => {
    const v = String(o.value), on = selected.includes(v);
    return (
      <Pressable key={v} role="option" aria-selected={on} onPress={() => toggle(v)} style={({ pressed }) => [s.row, { alignSelf: "stretch", minHeight: theme.minTarget, paddingHorizontal: theme.space(3), alignItems: "center", gap: theme.space(2) }, on && { backgroundColor: accent }, pressed && { opacity: 0.8 }]}>
        <RNText style={[body(), { width: 16 }, on && { color: accentText }]}>{on ? "✓" : ""}</RNText>
        <Lead icons text={node.string(o.label)} style={[body(), on && { color: accentText }]} />
      </Pressable>
    );
  });
  return (
    <View ref={root} style={[s.field, node.style, menu && open && { zIndex: 50 }]} role={multiple ? "group" : "radiogroup"} {...node.a11y}>
      <Label text={node.string(def.label)} />
      {def.filterable === true ? (
        <TextInput value={filter} onChangeText={setFilter} placeholder={tw("Filter…")} placeholderTextColor={c.muted} style={s.input} />
      ) : null}
      {menu ? <Pressable role="button" aria-expanded={open} onPress={() => setOpen(!open)} style={[s.input, s.row, { justifyContent: "space-between", minHeight: theme.minTarget }]}><RNText style={body()}>{options.filter((o) => selected.includes(String(o.value))).map((o) => node.string(o.label)).join(", ") || tw("Choose…")}</RNText><RNText style={body()}>{open ? "▴" : "▾"}</RNText></Pressable> : null}
      {menu && open ? <View role="list" style={[s.input, { position: "absolute", top: "100%", left: 0, right: 0, minWidth: 220, maxHeight: web ? ("min(360px, 60vh)" as unknown as number) : 360, padding: 0, zIndex: 50, elevation: 8, boxShadow: "0 8px 24px rgba(0,0,0,0.25)", backgroundColor: c.bg } as object]}><ScrollView keyboardShouldPersistTaps="handled">{rows.length ? rows : <RNText style={s.caption}>{tw("None")}</RNText>}</ScrollView></View> : null}
      {!menu ? <View style={[s.row, s.wrap]}>{chips.length ? chips : <RNText style={s.caption}>{tw("None")}</RNText>}</View> : null}{/* every choice shows, wrapping: nothing scrolls sideways (owner's rule) */}
      <Errors node={node} />
    </View>
  );
};

/** A form field stops at the theme's input width on a wide screen (a stretched text box is hard to read across). */
const useFieldStyle = () => (useWindowDimensions().width >= 1024 && !useContext(InForm) ? { maxWidth: theme.page.input } : null);
const Slider: ComponentRenderer = ({ def, node }) => {
  const fit = useFieldStyle(), thick = node.string(def.size) === "large";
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
      <RNSlider style={thick ? { height: theme.minTarget * 1.5, transform: [{ scaleY: 1.4 }] } : undefined} minimumValue={min} maximumValue={max} step={steps ? (max - min) / steps : 0} value={value} accessibilityLabel={label} {...node.a11y}
        onValueChange={(v: number) => node.write(def.value, Math.round(v * 1000) / 1000)} minimumTrackTintColor={accent} maximumTrackTintColor={c.border} thumbTintColor={c.text} />
      <Errors node={node} />
    </View>
  );
};

// Native date picker is loaded only on phones (web uses the browser's own input).
const Picker = Platform.OS === "web" ? null : (require("@react-native-community/datetimepicker").default as React.ComponentType<Record<string, unknown>>);
const ymd = (d: Date) => d.toLocaleDateString("en-CA");
const hm = (d: Date) => d.toTimeString().slice(0, 5);
const DateTimeInput: ComponentRenderer = ({ def, node }) => {
  const fit = useFieldStyle();
  const { accent, accentText } = useAccent(), date = def.enableDate !== false, time = def.enableTime === true;
  const type = date && time ? "datetime-local" : time ? "time" : "date";
  const v = node.string(def.value);
  const [open, setOpen] = useState(false);
  const [half, setHalf] = useState<Date | null>(null); // Android date-and-time: the picked date, waiting for its time
  const d = !v ? null : new Date(time && !date ? `2000-01-01T${v}` : date && !time ? `${v}T12:00` : v);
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
            const t = new Date(Date.now() + days * 864e5);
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
    Row: flex("row"),
    Column: flex("column"),
    List,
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
const s = StyleSheet.create({
  caption: { color: c.muted, fontSize: theme.font.caption },
  bold: { fontWeight: theme.look.type.weight.strong },
  error: { color: c.danger, fontSize: theme.font.caption },
  icon: { color: c.text, fontSize: theme.size.xl },
  row: { flexDirection: "row", gap: theme.space(2) },
  column: { flexDirection: "column", gap: theme.space(3) },
  wrap: { flexWrap: "wrap" },
  panel: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius, overflow: "hidden" },
  line: { paddingVertical: theme.space(3), paddingHorizontal: theme.space(4) },
  image: { borderRadius: theme.radius, backgroundColor: c.raised },
  pill: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: theme.round.pill, paddingHorizontal: theme.space(3) },
  card: { ...panelStyle("card"), padding: theme.space(4) },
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
  navChip: { backgroundColor: "transparent", borderRadius: theme.round.pill, paddingHorizontal: theme.space(3.5), paddingVertical: theme.space(1), minHeight: Math.max(36, theme.minTarget - 8) },
  buttonDanger: { backgroundColor: c.raised, borderColor: c.danger, borderWidth: 1 },
  buttonTextBorderless: { color: c.accent, fontWeight: "700" },
  field: { gap: theme.space(1.5) },
  step: { minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.radius - 4, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border },
  input: { color: c.text, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius - 4, paddingHorizontal: theme.space(3), paddingVertical: theme.space(2.5), minHeight: theme.minTarget, fontSize: theme.font.body },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: c.muted, alignItems: "center", justifyContent: "center" },
  check: { color: c.accentText, fontWeight: "900", fontSize: theme.size.md },
  chip: { minHeight: theme.minTarget, justifyContent: "center", borderRadius: theme.round.pill, borderWidth: 1, borderColor: c.border, paddingVertical: theme.space(1.5), paddingHorizontal: theme.space(3), backgroundColor: c.raised },
});
