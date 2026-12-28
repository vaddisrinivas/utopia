// The phone's home-screen widget on Android (expo-widgets + Jetpack Compose/Glance via @expo/ui).
// It draws the SAME props as iOS (widgetSnapshot + light/dark colours, see widget.ios.tsx); the app writes
// them to the shared store with updateSnapshot and the widget only draws them, so no app code runs there.
import { Button, Column, Image, LazyColumn, LinearProgressIndicator, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, padding, weight } from "@expo/ui/jetpack-compose/modifiers";
import { addUserInteractionListener, createWidget, type WidgetEnvironment } from "expo-widgets";
import { Appearance, AppState, Linking } from "react-native";
import { library } from "@utopia/util/libraryPort";
import { withPictures } from "./widgetPics";
import { onLocks } from "@utopia/sync/applock";
import { onHome, widgetSnapshot, type WidgetSnapshot } from "@utopia/device/home";
import { palettes, theme } from "@utopia/theme/theme";
import { link } from "@utopia/util/brand";
import { requireOptionalNativeModule } from "expo";
import { log } from "@utopia/net/log";
import { onRules } from "@utopia/net/rules";
import { widgetsSnapshot, type WidgetsSnapshot } from "@utopia/device/widgetNodes";
import type { ComponentProps, ComponentType } from "react";
import { NAME, quickKey, startActions, type ActionProps, type Tap } from "./actionWidget";

/** The shell's colours, text sizes and radius: the widget can't read theme.ts, so they ride in its props (iOS passes `look` the same way). */
const look = Object.fromEntries((["light", "dark"] as const).map((k) => [k, { bg: palettes[k].bg, text: palettes[k].text, muted: palettes[k].muted }])) as Record<"light" | "dark", { bg: string; text: string; muted: string }>;
const style = { size: theme.size, round: theme.round.md };
type Props = WidgetSnapshot & { look: typeof look; style: typeof style; home: string };
/** A Button that names its tap's target (expo-widgets keeps a name it is given; @expo/ui's type leaves it out). */
type Named = ComponentType<ComponentProps<typeof Button> & { target?: string }>;
/** A press that opens a link: kept in the props, and opened from the tap itself by modules/utopia-voice (WidgetOpens), so it works with Utopia closed. */
type Opens = { open: { url: string; at: number } };

type App = WidgetSnapshot["apps"][number];

// Turned into a string at build time ('widget') and drawn by Glance: it may use only its props and @expo/ui, nothing from this file.
const Pinned = (p: Props, env: WidgetEnvironment) => {
  "widget";
  const c = p.look[env.colorScheme === "dark" ? "dark" : "light"], fg = c.text, dim = c.muted, sz = p.style.size;
  const apps = (p.apps ?? []).slice(0, 4);
  const shell = [fillMaxSize(), background(c.bg), padding(12, 12, 12, 12)];
  const go = (url: string) => ((): Opens => ({ open: { url, at: Date.now() } })) as unknown as () => void;
  if (!apps.length)
    return <Column modifiers={shell}><Column key="_home" modifiers={[fillMaxSize()]}><Button onClick={go(p.home)} colors={{ containerColor: c.bg, contentColor: dim }} modifiers={[fillMaxSize()]}><Text color={dim} style={{ fontSize: sz.sm }}>Pin an app in Utopia to see its numbers here.</Text></Button></Column></Column>; // a tap on an empty widget opens Utopia, as on iOS
  // Each app is a Button filling its card, so a tap anywhere on it (blank space too) fires a widget interaction; the parent Column carries key={id}
  // so the interaction target encodes the app id (see appUrlForTarget and expo-widgets' target decorator).
  const card = (a: App, rows = 2) => (
    <Column key={a.id} modifiers={[weight(1), fillMaxSize()]}>
      <Button onClick={go(a.url)} colors={{ containerColor: c.bg, contentColor: fg }} contentPadding={{ start: 0, top: 0, end: 0, bottom: 0 }} modifiers={[fillMaxSize(), cornerRadius(p.style.round)]}>
        <Column modifiers={[fillMaxSize(), padding(10, 10, 10, 10)]}>
          <Text color={a.color} maxLines={1} style={{ fontSize: sz.sm, fontWeight: "600" }}>{`${a.icon} ${a.name}`.trim()}</Text>
          {a.stats.slice(0, rows).map((s, i) => (
            <Column key={`s${i}`}>
              {s.image ? <Image source={{ uri: s.image }} contentScale="fit" modifiers={[fillMaxWidth(), height(rows > 2 ? 90 : 60)]} /> : <Text color={fg} maxLines={1} style={{ fontSize: s.value.length > 5 ? sz.lg : sz.xl, fontWeight: "bold" }}>{s.value}</Text>}
              <Text color={dim} maxLines={1} style={{ fontSize: sz.xs }}>{s.label}</Text>
              {typeof s.pct === "number" ? <LinearProgressIndicator progress={s.pct} color={a.color} modifiers={[fillMaxWidth(), height(6), cornerRadius(3)]} /> : null}
            </Column>
          ))}
        </Column>
      </Button>
    </Column>
  );
  const pair = (two: App[], k: string) => (
    <Row key={k} horizontalArrangement={{ spacedBy: 10 }} modifiers={[fillMaxWidth()]}>
      {two.map((a) => card(a))}
      {two.length === 1 ? <Spacer modifiers={[weight(1)]} /> : null}
    </Row>
  );
  if (apps.length === 1) return <Column modifiers={shell}>{card(apps[0], 6)}</Column>; // one app with a richer widget (contributes.widget) gets the room
  const rows: App[][] = apps.length <= 2 ? [apps] : [apps.slice(0, 2), apps.slice(2, 4)];
  return (
    <Column modifiers={shell} verticalArrangement={{ spacedBy: 10 }}>
      {rows.map((r, i) => pair(r, `r${i}`))}
    </Column>
  );
};

// The name matches app.json's expo-widgets entry (shared with iOS).
const widget = createWidget<Props>("UtopiaPinned", Pinned, { v: 1, at: 0, apps: [], look, style, home: link() });

// The Actions widget: one button per quick action; Glance sends the tap to expo-widgets, which runs `onClick` here (keeping the tap in
// the props) and tells the app (actionWidget.ts runs it).
type ActProps = ActionProps & { look: typeof look; style: typeof style; home: string };
const Actions = (p: ActProps, env: WidgetEnvironment) => {
  "widget";
  const c = p.look[env.colorScheme === "dark" ? "dark" : "light"], sz = p.style.size, items = (p.items ?? []).slice(0, 8), Key = Button as Named;
  const shell = [fillMaxSize(), background(c.bg), padding(10, 10, 10, 10)];
  if (!items.length) return <Column modifiers={shell}><Column key="_home" modifiers={[fillMaxSize()]}><Button onClick={(() => ({ open: { url: p.home, at: Date.now() } })) as unknown as () => void} colors={{ containerColor: c.bg, contentColor: c.muted }} modifiers={[fillMaxSize()]}><Text color={c.muted} style={{ fontSize: sz.sm }}>Add quick actions in Utopia: Settings → Quick actions.</Text></Button></Column></Column>;
  const press = (k: string) => () => ({ tapped: [...(p.tapped ?? []).slice(-19), { k, at: Date.now() }], said: "…" });
  return (
    <Column modifiers={shell} verticalArrangement={{ spacedBy: 6 }}>
      {items.map((a) => (
        <Column key={a.key} modifiers={[fillMaxWidth()]}>
          <Key target={a.key} onClick={press(a.key) as () => void} colors={{ containerColor: c.muted, contentColor: c.bg }} modifiers={[fillMaxWidth(), cornerRadius(p.style.round)]}>
            <Text color={c.bg} maxLines={1} style={{ fontSize: sz.sm, fontWeight: "600" }}>{a.label}</Text>
          </Key>
        </Column>
      ))}
      <Text color={c.muted} maxLines={1} style={{ fontSize: sz.xs }}>{p.said}</Text>
    </Column>
  );
};
const actions = createWidget<ActProps>(NAME, Actions, { items: [], tapped: [], said: "", look, style, home: link() });
// The "Utopia" widget (WID1): the page's widgets as nodes in a scrolling list (LazyColumn), buttons that run the app's op (the tap is kept in the props like the Actions widget),
// list rows as plain lines. Android has no per-instance configuration and no Material You colours in expo-widgets 58 (environment has only colorScheme): the first widget fills it, the rest scroll.
type UProps = WidgetsSnapshot & { look: typeof look; style: typeof style; home: string; tapped: Tap[]; armed: string; said: string };
const Utopia = (p: UProps, env: WidgetEnvironment) => {
  "widget";
  const c = p.look[env.colorScheme === "dark" ? "dark" : "light"], sz = p.style.size, shell = [fillMaxSize(), background(c.bg), padding(10, 10, 10, 10)], Key = Button as Named;
  if (!(p.widgets ?? []).length) return <Column modifiers={shell}><Column key="_home" modifiers={[fillMaxSize()]}><Button onClick={(() => ({ open: { url: p.home, at: Date.now() } })) as unknown as () => void} colors={{ containerColor: c.bg, contentColor: c.muted }} modifiers={[fillMaxSize()]}><Text color={c.muted} style={{ fontSize: sz.sm }}>Add widgets to Home in Utopia.</Text></Button></Column></Column>;
  const press = (k: string, confirm?: boolean) => (() => (confirm && p.armed !== k ? { armed: k, said: "Tap again" } : { armed: "", tapped: [...(p.tapped ?? []).slice(-19), { k, at: Date.now() }], said: "…" })) as () => void;
  return (
    <LazyColumn modifiers={shell} verticalArrangement={{ spacedBy: 6 }}>
      {p.widgets.map((w) => (
        <Column key={w.key} modifiers={[fillMaxWidth()]}>
          <Text color={c.muted} maxLines={1} style={{ fontSize: sz.xs, fontWeight: "600" }}>{w.title}</Text>
          {w.nodes.map((x, i) => x.t === "stat" ? <Column key={i}><Text color={c.text} maxLines={1} style={{ fontSize: sz.lg, fontWeight: "700" }}>{x.value}</Text><Text color={c.muted} maxLines={1} style={{ fontSize: sz.xs }}>{x.label}</Text></Column>
            : x.t === "ring" ? <LinearProgressIndicator key={i} progress={x.pct} />
            : x.t === "list" ? <Column key={i}>{x.items.map((it, j) => <Text key={j} color={c.text} maxLines={1} style={{ fontSize: sz.sm }}>{`• ${it}`}</Text>)}</Column>
            : x.t === "chart" ? <Text key={i} color={c.muted} maxLines={1} style={{ fontSize: sz.xs }}>{x.points.join(" · ")}</Text>
            : <Text key={i} color={c.text} maxLines={2} style={{ fontSize: sz.sm }}>{x.text}</Text>)}
          {w.buttons.map((b) => <Key key={b.k} target={b.confirm ? undefined : b.k} onClick={press(b.k, b.confirm) as () => void} colors={{ containerColor: c.muted, contentColor: c.bg }} modifiers={[fillMaxWidth(), cornerRadius(w.look?.radius ?? p.style.round)]}><Text color={c.bg} maxLines={1} style={{ fontSize: sz.sm, fontWeight: "600" }}>{p.armed === b.k ? "Tap again" : b.label}</Text></Key>)}
          {w.aiLeft === undefined ? null : <Text color={c.muted} maxLines={1} style={{ fontSize: sz.xs }}>{`AI: ${w.aiLeft} left today`}</Text>}
        </Column>
      ))}
    </LazyColumn>
  );
};
const utopia = createWidget<UProps>("Utopia", Utopia, { v: 1, at: 0, widgets: [], look, style, home: link(), tapped: [], armed: "", said: "" });
const tapsOnUtopia = async (): Promise<Tap[]> => (JSON.parse(native?.widgetProps("Utopia") ?? "{}") as { tapped?: Tap[] }).tapped ?? [];
let lastW = "";
const pushWidgets = () => { const s = widgetsSnapshot(8, quickKey), key = JSON.stringify(s.widgets); if (key !== lastW) { lastW = key; void tapsOnUtopia().then((tapped) => utopia.updateSnapshot({ ...s, look, style, home: link(), tapped, armed: "", said: "" }), (e) => { lastW = ""; log("", "workflow", `couldn't redraw the widget: ${String(e)}`); }); } };

/** The taps expo-widgets kept in the props (its SharedPreferences), read by modules/utopia-voice: they outlive a sleeping Utopia. */
const native = requireOptionalNativeModule<{ widgetProps(name: string): string | null; widgetOpens?: boolean }>("UtopiaVoice");
const tapsOnAndroid = async (): Promise<Tap[]> => (JSON.parse(native?.widgetProps(NAME) ?? "{}") as Partial<ActionProps>).tapped ?? [];

/** The tapped Button's `target` is `__expo_widgets_target_<index…>_<appId>`; map it back to that app's deep link. */
export function appUrlForTarget(target: string, apps: WidgetSnapshot["apps"]): string {
  const named = target.startsWith("__expo_widgets_target_") ? apps.filter((a) => target.endsWith(`_${a.id}`)) : [];
  return named.sort((a, b) => b.id.length - a.id.length)[0]?.url ?? link(); // the longest: "intake" also ends "water_intake"
}

let last = "", snap: WidgetSnapshot = { v: 1, at: 0, apps: [] }, timer: ReturnType<typeof setTimeout> | undefined;
/** Writes the pinned apps' numbers when they changed (same gate as iOS so the same numbers aren't sent twice). */
const push = () => {
  snap = widgetSnapshot();
  const key = JSON.stringify(snap.apps);
  if (key === last) return;
  last = key;
  void withPictures(snap).then((r) => widget.updateSnapshot({ ...r, look, style, home: link() })); // a picture line is drawn first (widgetPics.ts)
};

/** An erase: each widget keeps what it was last handed, so each is handed nothing. */
export async function emptyWidgets() {
  clearTimeout(timer);
  last = lastW = "";
  snap = { v: 1, at: 0, apps: [] };
  const none = { v: 1 as const, at: Date.now(), look, style, home: link() };
  await Promise.all([
    widget.updateSnapshot({ ...none, apps: [] }),
    utopia.updateSnapshot({ ...none, widgets: [], tapped: [], armed: "", said: "" }),
    actions.updateSnapshot({ items: [], tapped: [], said: "", look, style, home: link() }),
  ]);
}

/** Keeps the widget current and opens the tapped app. Same triggers as iOS, plus a tap listener (Android has no widgetURL). */
export function startWidget() {
  const soon = () => (clearTimeout(timer), (timer = setTimeout(push, 1500)));
  const offSave = library.onSave(() => void (library.pinned().length && soon()));
  const offHome = onHome(soon), now = () => (push(), pushWidgets()), offRules = onRules(now), offLocks = onLocks(now); // an app closed or locked here: its rows go at once
  const away = AppState.addEventListener("change", (s) => void (s === "background" && push()));
  // the widget is drawn with the colour scheme of the moment it is updated, so a system light/dark switch needs one more update
  const scheme = Appearance.addChangeListener(() => ((last = lastW = ""), soon(), pushWidgets())); // the Actions widget redraws on leaving (actionWidget.ts)
  const tap = addUserInteractionListener((e) => void (!native?.widgetOpens && (e.source === "UtopiaPinned" || e.target.endsWith("__home")) && Linking.openURL(appUrlForTarget(e.target, snap.apps))));
  push(); pushWidgets();
  const offActions = startActions((a) => actions.updateSnapshot({ ...a, look, style, home: link() }), tapsOnAndroid);
  const offUtopia = startActions(() => ((lastW = ""), pushWidgets()), tapsOnUtopia, "Utopia");
  let later: ReturnType<typeof setTimeout> | undefined; // one for a burst: typing a note saves many times
  const offSaves = library.onSave(() => (clearTimeout(later), (later = setTimeout(pushWidgets, 1500))));
  return () => (offRules(), offLocks(), offSaves(), offUtopia(), offSave(), offHome(), away.remove(), scheme.remove(), tap.remove(), offActions(), clearTimeout(timer), clearTimeout(later));
}
