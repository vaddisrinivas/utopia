// `Widget` (ADR 0060): app X's widget inside any screen. It runs in its own runtime and surface, so the embedding app sees none of X's data and X's data
// sees none of the embedder's; nothing it does is saved. A tap on a widget action runs X's action through the action engine; any other tap opens X.
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { ActionMessage } from "../a2ui";
import { library } from "../../packages/device/device";
import { custom, dataFor, findWidget, forSize, mayShow, widgetPackage, type WidgetDef, type WidgetSize } from "../../packages/device/widgets";
import { run } from "../../packages/runtime/capabilities";
import { AppRuntime } from "../../packages/runtime/runtime";
import { link } from "../brand";
import { w as tw } from "../shell/strings/localize";
import { A2uiSurface, type ComponentRenderer, type RendererCatalog } from "./Surface";
import { InWidget, AppLookProvider } from "./look";
import { glyph } from "./glyph";
import { IconTile, Panel } from "./panel";
import { alpha, appColor, readable, theme } from "./theme";
import { LinearGradient } from "expo-linear-gradient";

/** Which app is drawing: set by AppView, so a widget knows who embeds it. Home is a system app (`sys-…`). */
export const WidgetHost = createContext("");
/** Set by a block page: the box the widget fills (it draws itself at its size otherwise). */
export const WidgetBox = createContext<{ w: number; h: number } | null>(null);
/** The cell a size is a multiple of (points): s 1x1, m 2x1, l 2x2, xl 4x2. */
const CELL = 96;
const SPAN: Record<WidgetSize, { cols: number; rows: number }> = { s: { cols: 1, rows: 1 }, m: { cols: 2, rows: 1 }, l: { cols: 2, rows: 2 }, xl: { cols: 4, rows: 2 } };

const c = theme.color;
const note = (text: string, onPress?: () => void, label?: string) => (
  <Pressable disabled={!onPress} onPress={onPress} role={onPress ? "button" : undefined} aria-label={label ?? text} style={{ flex: 1, justifyContent: "center", padding: theme.space(3), minHeight: theme.minTarget }}>
    <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{text}</Text>
  </Pressable>
);

/** The widget, drawn. `catalogs` is the renderer's own (passed in, since this file is part of it). */
/** `app` "yours" names a custom widget (a user document); `def` shows a draft that is not saved yet (a preview). */
export function WidgetView({ app, widget, size = "m", host, catalogs, def: draft }: { app: string; widget?: string; size?: WidgetSize; host: string; catalogs: RendererCatalog[]; def?: WidgetDef }): ReactNode {
  const mine = app === "yours" || !!draft, pkg = mine ? undefined : library.get(app), def = draft ?? (mine ? custom.list().find((x) => x.id === widget) : pkg ? findWidget(pkg, widget) : undefined), box = useContext(WidgetBox), span = SPAN[size];
  const dim = box ?? { w: span.cols * CELL + (span.cols - 1) * 8, h: span.rows * CELL + (span.rows - 1) * 8 };
  const ok = (!!pkg || mine) && !!def && (mine || mayShow(def, host)), data = ok ? dataFor(def!, pkg ?? undefined, def!.id) : undefined, key = JSON.stringify(data ?? null); // read again each time Home redraws; the runtime restarts only when it changed
  const rt = useMemo(() => (ok && data ? new AppRuntime(widgetPackage(forSize(def!, size), pkg ?? undefined, def!.sources?.length ? undefined : data), data, { save: () => undefined, toast: () => undefined }) : null), [pkg, def, ok, key, size]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` stands for `data`; saves are dropped: read-only
  const subscribe = useMemo(() => (l: () => void) => rt?.processor.subscribe(l) ?? (() => undefined), [rt]);
  const current = useSyncExternalStore(subscribe, () => rt?.current ?? "", () => rt?.current ?? "");
  const open = () => (pkg ? void Linking.openURL(link(`app/${encodeURIComponent(app)}`)) : undefined);
  const frame = { width: dim.w, height: dim.h, overflow: "hidden" as const, padding: theme.space(3) }, tone = pkg?.utopia.color;
  if (!pkg && !mine) return <Panel variant="card" style={frame}>{note(tw("Install {app} to see this widget", { app }), () => void Linking.openURL(link("discover")), tw("Install {app} to see this widget", { app }))}</Panel>;
  if (!def || !rt) return <Panel variant="card" style={frame}>{note(tw("{app} doesn't share this widget", { app: pkg?.name ?? app }))}</Panel>;
  const names = new Set(def.actions ?? []);
  const onAction = (m: ActionMessage) => { // taps go to the real app, through the one action engine, and only the actions the widget names
    const name = m.action.name;
    if (!pkg || !names.has(name) || !pkg.utopia.actions?.[name]) return void open();
    void run({ cap: `${app}.${name}`, args: m.action.context ?? {}, caller: { kind: "app", id: host || "widget" }, declared: true });
  };
  const glow = tone ? appColor(tone) : null, name = pkg?.name ?? def.title;
  return (
    <Panel variant="card" tone={tone} style={frame} aria-label={def.title} role="group">
      {glow ? <LinearGradient pointerEvents="none" colors={[alpha(glow, theme.mode === "dark" ? 0.2 : 0.12), alpha(glow, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.3, y: 0.7 }} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }} /> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), marginBottom: theme.space(2) }}>
        {pkg ? <IconTile color={tone} size={dim.h < 120 ? 20 : 26}>{glyph(pkg.utopia.icon || "shape-outline", (dim.h < 120 ? 20 : 26) * 0.5, tone ? readable(c.white, appColor(tone), 3) : c.text)}</IconTile> : null}
        <Text numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: theme.size.sm, fontWeight: theme.look.type.weight.label, fontFamily: theme.look.type.label }}>{name}</Text>
      </View>
      <View style={{ flex: 1, minHeight: 0 }}>
        <InWidget.Provider value={{ w: dim.w - theme.space(6), h: dim.h - theme.space(6) - 28 }}>
          <AppLookProvider name={name} color={tone}>
            <A2uiSurface processor={rt.processor} surfaceId={current} catalogs={catalogs} onAction={onAction} host={{ openUrl: () => undefined }} locale="en" />
          </AppLookProvider>
        </InWidget.Provider>
      </View>
      <Pressable role="button" aria-label={`${tw("Open")} ${pkg?.name ?? def.title}`} onPress={open} style={{ position: "absolute", right: 0, top: 0, width: theme.minTarget, height: theme.minTarget }} />
    </Panel>
  );
}

/** The `Widget` component: `app`, `widget`, `size`. */
export const widgetRenderer = (catalogs: () => RendererCatalog[]): ComponentRenderer => ({ def, node }) => {
  const host = useContext(WidgetHost), size = node.string(def.size) as WidgetSize;
  return <View style={node.style} {...node.a11y}><WidgetView app={node.string(def.app)} widget={node.string(def.widget) || undefined} size={SPAN[size] ? size : "m"} host={host} catalogs={catalogs()} /></View>;
};
