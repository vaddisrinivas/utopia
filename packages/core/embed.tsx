// `Embed` (ADR 0060, 0070, 0073, 0079): another app, one of its views, or one of its widgets, inside any screen. It runs in its own runtime and surface with its own package, so the host sees none of its
// data and it sees none of the host's; it never saves and never gains a permission the host has. A tap on a widget action runs the app's action through the action engine; any other tap opens the app.
// `app` (+ `view`) draws the app; `widget` + `size` (s, m, l, xl) its widget; `draft` (JSON text) a custom widget not saved yet. An Embed with `url`/`html` is the web frame (kit.tsx).
import { createContext, useContext, useEffect, useId, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { ActionMessage } from "@utopia/a2ui";
import { library } from "@utopia/device/device";
import { useEmbedData } from "@utopia/device/embedAccess";
import { custom, dataFor, findWidget, forSize, mayShow, widgetPackage, type WidgetDef, type WidgetSize } from "@utopia/device/widgets";
import { run } from "@utopia/runtime/capabilities";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { link } from "@utopia/util/brand";
import { locale, w as tw } from "./host";
import { Hoist } from "./chrome";
import { Explainable } from "./ExplainSheet";
import { KitBridge, KitHosts } from "./kit";
import { allowed } from "@utopia/runtime/ran";
import { A2uiSurface, type ComponentRenderer, type RendererCatalog } from "./Surface";
import { InWidget, AppLookProvider } from "./look";
import { glyph } from "@utopia/ui/glyph";
import { IconTile, Panel } from "@utopia/ui/panel";
import { alpha, appColor, readable, theme } from "@utopia/theme/theme";
import { LinearGradient } from "expo-linear-gradient";

/** Which app is drawing: set by AppView, so a widget knows who embeds it. Home is a system app (`sys-…`). */
export const WidgetHost = createContext("");
/** The apps around this one: an app already on the way in is not drawn again, or two that show each other would never end. */
const Around = createContext<{ over: readonly string[]; drawn: Set<string> } | null>(null);
const DEEP = 3, MOST = 40; // each level may show the next many times over: a chain of twelve that did so twice took 19 s
/** What is around this one, and whether it is one too many: too deep, or too many already within the outermost. */
const useAround = () => {
  const at = useContext(Around), id = useId(), own = useMemo(() => new Set<string>(), []), drawn = at?.drawn ?? own, over = at?.over ?? [];
  const full = !!at && (over.length > DEEP || (!drawn.has(id) && drawn.size >= MOST));
  if (at && !full) drawn.add(id); // counted as it is drawn: the others are drawn in the same go
  useEffect(() => { if (at && !full) drawn.add(id); return () => void drawn.delete(id); }, [at, full, drawn, id]);
  return { over, drawn, full };
};
/** Set by a block page: the box the widget fills (it draws itself at its size otherwise). */
export const WidgetBox = createContext<{ w: number; h: number } | null>(null);
/** The cell a size is a multiple of (points): s 1x1, m 2x1, l 2x2, xl 4x2. */
const CELL = () => theme.page.cell;
const SPAN: Record<WidgetSize, { cols: number; rows: number }> = { s: { cols: 1, rows: 1 }, m: { cols: 2, rows: 1 }, l: { cols: 2, rows: 2 }, xl: { cols: 4, rows: 2 } };

const c = theme.color;
/** What is drawn inside another app belongs to its own: its hosts, its page's bridge (a widget has none), its sums. Nothing of the app around it is within reach, and that app's header stays its own. */
const Own = ({ rt, pkg, page, children }: { rt: AppRuntime; pkg?: UtopiaPackage | null; page?: boolean; children: ReactNode }) => {
  const sites = pkg?.utopia.hosts?.length && allowed(pkg) ? library.narrow(pkg).utopia.hosts ?? [] : [];
  return <KitHosts.Provider value={sites}><KitBridge.Provider value={page ? rt : null}><Hoist.Provider value={false}><Explainable runtime={rt}>{children}</Explainable></Hoist.Provider></KitBridge.Provider></KitHosts.Provider>;
};
const note = (text: string, onPress?: () => void, label?: string) => (
  <Pressable disabled={!onPress} onPress={onPress} role={onPress ? "button" : undefined} aria-label={label ?? text} style={{ flex: 1, justifyContent: "center", padding: theme.space(3), minHeight: theme.minTarget }}>
    <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{text}</Text>
  </Pressable>
);

/** `app` "yours" names a custom widget (a user document); `def` shows a draft that is not saved yet (a preview). */
export function WidgetView({ app, widget, size = "m", host, catalogs, def: draft, inert }: { app: string; widget?: string; size?: WidgetSize; host: string; catalogs: RendererCatalog[]; def?: WidgetDef; inert?: boolean }): ReactNode {
  const { over, drawn, full } = useAround(), me = `${app}/${widget}`, again = !draft && over.includes(me); // a widget inside itself, at any depth
  const mine = app === "yours" || !!draft, pkg = mine ? undefined : library.get(app), def = draft ?? (mine ? custom.list().find((x) => x.id === widget) : pkg ? findWidget(pkg, widget) : undefined), box = useContext(WidgetBox), span = SPAN[size];
  const dim = box ?? { w: span.cols * CELL() + (span.cols - 1) * 8, h: span.rows * CELL() + (span.rows - 1) * 8 };
  const ok = !again && !full && (!!pkg || mine) && !!def && (mine ? !def.sources?.length || mayShow({ ...def, shareable: false }, host) : mayShow(def, host)), // your widget that reads other apps: system screens only (ADR 0129)
    data = ok ? dataFor(def!, pkg ?? undefined, def!.id) : undefined, key = JSON.stringify(data ?? null); // read again each time Home redraws; the runtime restarts only when it changed
  const rt = useMemo(() => (ok && data ? new AppRuntime(widgetPackage(forSize(def!, size), pkg ?? undefined, def!.sources?.length ? undefined : data), data, { save: () => undefined, toast: () => undefined }) : null), [pkg, def, ok, key, size]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` stands for `data`; saves are dropped: read-only
  const subscribe = useMemo(() => (l: () => void) => rt?.processor.subscribe(l) ?? (() => undefined), [rt]);
  const current = useSyncExternalStore(subscribe, () => rt?.current ?? "", () => rt?.current ?? "");
  const open = () => (pkg ? void import("expo-router").then((m) => m.router.push(`/app/${encodeURIComponent(app)}` as never)) : undefined); // in the app itself (loaded on the tap: the tests of this file never load the router): the utopia:// address does nothing in a browser
  const frame = { width: dim.w, height: dim.h, overflow: "hidden" as const, padding: theme.space(3) }, tone = pkg?.utopia.color;
  if (!pkg && !mine) return <Panel variant="card" style={frame}>{note(tw("Install {app} to see this widget", { app }), () => void Linking.openURL(link("discover")), tw("Install {app} to see this widget", { app }))}</Panel>;
  if (again || full) return <Panel variant="card" style={frame}>{note(again ? tw("An app can't embed itself") : tw("This widget can't be shown"))}</Panel>;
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
      <Pressable disabled={!pkg || inert} role={pkg && !inert ? "button" : undefined} aria-label={pkg && !inert ? `${tw("Open")} ${name}` : undefined} onPress={open} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), margin: -theme.space(2), marginBottom: 0, padding: theme.space(2) }} // inside the frame's padding, so the focus ring is not clipped
     >
        {pkg ? <IconTile color={tone} size={dim.h < 120 ? 20 : 26}>{glyph(pkg.utopia.icon || "shape-outline", (dim.h < 120 ? 20 : 26) * 0.5, tone ? readable(c.white, appColor(tone), 3) : c.text)}</IconTile> : null}
        <Text numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: theme.size.sm, fontWeight: theme.look.type.weight.label, fontFamily: theme.look.type.label }}>{name}</Text>
      </Pressable>
      <View style={{ flex: 1, minHeight: 0 }}>
        <InWidget.Provider value={{ w: dim.w - theme.space(6), h: dim.h - theme.space(6) - 28, open: pkg ? open : undefined }}>
          <AppLookProvider name={name} color={tone}>
            <Around.Provider value={{ over: [...over, me], drawn }}><Own rt={rt} pkg={pkg}><A2uiSurface processor={rt.processor} surfaceId={current} catalogs={catalogs} onAction={onAction} host={{ openUrl: () => undefined }} locale={locale()} /></Own></Around.Provider>
          </AppLookProvider>
        </InWidget.Provider>
      </View>
    </Panel>
  );
}

type Msg = { createSurface?: { surfaceId: string; components: { id: string; component?: string; children?: unknown }[] } } & Record<string, unknown>;
/** The app with only `view` on its screen: the component `view` becomes the surface's root. Null when the app has no such component. */
export function viewOf(pkg: UtopiaPackage, view: string): UtopiaPackage | null {
  let found = false;
  const messages = (pkg.messages as Msg[]).map((m) => {
    const cs = m.createSurface, hit = cs?.components.some((c) => c.id === view);
    if (!cs || !hit || found) return m;
    found = true;
    return { ...m, createSurface: { ...cs, surfaceId: "main", components: cs.components.map((c) => (c.id === "root" ? { ...c, id: "root__host" } : c.id === view ? { ...c, id: "root" } : c)) } };
  });
  return found ? ({ ...pkg, messages } as UtopiaPackage) : null;
}
/** What an embedded app may do: look and run its own surface. No saving, no toast, no shared data. */
const hosts = { save: () => undefined, toast: () => undefined };

export const embedRenderer = (catalogs: () => RendererCatalog[], frame: ComponentRenderer): ComponentRenderer => (props) => {
  const { def, node } = props, host = useContext(WidgetHost), str = (v: unknown) => (v === undefined ? "" : node.string(v)), app = str(def.app), widget = str(def.widget), draft = str(def.draft), size = str(def.size) as WidgetSize;
  const parsed = useMemo(() => { try { return draft ? (JSON.parse(draft) as WidgetDef) : undefined; } catch { return undefined; } }, [draft]);
  if (draft || widget) return <View style={node.style} {...node.a11y}><WidgetView app={draft ? "yours" : app} widget={widget || undefined} def={parsed} size={SPAN[size] ? size : draft ? parsed?.sizes[0] : "m"} host={host} catalogs={catalogs()} inert={def.inert === true} /></View>;
  return app ? <EmbedApp app={app} view={def.view === undefined ? undefined : node.string(def.view)} style={node.style} a11y={node.a11y} catalogs={catalogs()} /> : frame(props);
};

function EmbedApp({ app, view, style, a11y, catalogs }: { app: string; view?: string; style: unknown; a11y: object; catalogs: RendererCatalog[] }) {
  const host = useContext(WidgetHost), { over, drawn, full } = useAround(), around = [...over, host], again = around.includes(app), pkg = library.get(app) ?? undefined, shown = useMemo(() => (pkg && view ? viewOf(pkg, view) : pkg ?? null), [pkg, view]); // one object per package and view, or every redraw starts a new runtime (ADR 0131)
  const seen = useEmbedData(host, app), may = !!seen && seen !== "locked"; // ADR 0129
  const rt = useMemo(() => (shown && may && !again && !full ? new AppRuntime(shown, JSON.parse(seen), hosts) : null), [shown, again, full, seen, may]);
  const subscribe = useMemo(() => (l: () => void) => rt?.processor.subscribe(l) ?? (() => undefined), [rt]);
  const current = useSyncExternalStore(subscribe, () => rt?.current ?? "", () => rt?.current ?? "");
  if (!pkg) return note(tw("Install {app} to see this", { app }));
  if (again) return note(tw("An app can't embed itself"));
  if (full) return note(tw("This widget can't be shown"));
  if (!may) return seen ? note(tw("{name} is locked", { name: pkg.name })) : note(tw("{app} isn't allowed to show {other}", { app: ((id) => library.get(id)?.name ?? id)(host.replace(/^preview-/, "")), other: pkg.name }), host.startsWith("preview-") ? undefined : () => void import("expo-router").then((m) => m.router.push(`/app/${encodeURIComponent(host)}/settings` as never))); // a preview has no settings
  if (!rt) return note(tw("{app} has no view called {view}", { app: pkg.name, view: view ?? "" }));
  return (
    <View style={[{ minHeight: 120 }, style as object]} role="group" aria-label={pkg.name} {...a11y}>
      <Around.Provider value={{ over: around, drawn }}><WidgetHost.Provider value={pkg.utopia.id}>
        <AppLookProvider name={pkg.name} color={pkg.utopia.color}>
          <Own rt={rt} pkg={pkg} page><A2uiSurface processor={rt.processor} surfaceId={current} catalogs={catalogs} onAction={(m) => void rt.onAction(m)} host={{ openUrl: () => undefined }} locale={locale()} /></Own>
        </AppLookProvider>
      </WidgetHost.Provider></Around.Provider>
      <Pressable role="button" aria-label={`${tw("Open")} ${pkg.name}`} onPress={() => void import("./windows").then((w) => w.openWindow(app)).then(async (ok) => ok || (await import("expo-router")).router.push(`/app/${encodeURIComponent(app)}` as never))} style={{ position: "absolute", right: 0, top: 0, width: theme.minTarget, height: theme.minTarget, alignItems: "center", justifyContent: "center" }}>{glyph("open-in-new", theme.icon.sm, c.muted)}</Pressable>
    </View>
  );
}
