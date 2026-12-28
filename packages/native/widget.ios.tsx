// The phone's home-screen widget (expo-widgets): pinned apps' numbers. The app writes plain props (widgetSnapshot) to the
// App Group; the widget only draws them, so no app code ever runs there. Android (P18) draws the same props.
import { Button, HStack, Image, Link, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { aspectRatio, buttonStyle, containerBackground, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, resizable, tint, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { AppState } from "react-native";
import { library } from "@utopia/util/libraryPort";
import { withPictures } from "./widgetPics";
import { log } from "@utopia/net/log";
import { onRules } from "@utopia/net/rules";
import { widgetsSnapshot, type WidgetsSnapshot } from "@utopia/device/widgetNodes";
import { page } from "@utopia/device/page";
import { onLocks } from "@utopia/sync/applock";
import { onHome, widgetSnapshot, type WidgetSnapshot } from "@utopia/device/home";
import { palettes } from "@utopia/theme/theme";
import { link } from "@utopia/util/brand";
import { NAME, quickKey, startActions, type ActionProps, type Tap } from "./actionWidget";

/** The shell's colours for light and dark: the widget can't read theme.ts, so they go in its props. */
const look = Object.fromEntries((["light", "dark"] as const).map((k) => [k, { bg: palettes[k].bg, text: palettes[k].text, muted: palettes[k].muted }])) as Record<"light" | "dark", { bg: string; text: string; muted: string }>;
type Props = WidgetSnapshot & { look: typeof look; home: string };

// Turned into a string at build time ('widget') and drawn by the widget: it may use only its props and @expo/ui, nothing from this file.
const Pinned = (p: Props, env: WidgetEnvironment) => {
  "widget";
  const c = p.look[env.colorScheme === "dark" ? "dark" : "light"], fg = c.text, dim = c.muted;
  const n = env.widgetFamily === "systemLarge" ? 4 : env.widgetFamily === "systemMedium" ? 2 : 1, apps = (p.apps ?? []).slice(0, n);
  const fill = frame({ maxWidth: 1000, maxHeight: 1000, alignment: "topLeading" });
  const card = (a: WidgetSnapshot["apps"][number], rows: number) => (
    <VStack alignment="leading" spacing={4} modifiers={[fill]}>
      <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle(a.color), lineLimit(1)]}>{`${a.icon} ${a.name}`.trim()}</Text>
      {a.stats.slice(0, rows).map((s, i) => (
        <VStack key={`s${i}`} alignment="leading" spacing={2}>
          {[s.image].filter(Boolean).map((u) => <Image key="img" uiImage={u} modifiers={[resizable(), aspectRatio({ contentMode: "fit" }), frame({ maxWidth: 1000, maxHeight: n === 1 ? 60 : 90, alignment: "leading" })]} />)}
          {s.image ? null : <Text modifiers={[font({ size: n === 1 && i === 0 ? 30 : 20, weight: "bold", design: "rounded" }), foregroundStyle(fg), lineLimit(1), minimumScaleFactor(0.5)]}>{s.value}</Text>}
          <Text modifiers={[font({ size: 11 }), foregroundStyle(dim), lineLimit(1)]}>{s.label}</Text>
          {[s.pct].filter((x) => typeof x === "number").map((x) => <ProgressView key="pct" value={x} modifiers={[tint(a.color)]} />)}
        </VStack>
      ))}
      <Spacer />
    </VStack>
  );
  const bg = containerBackground(c.bg, "widget");
  if (!apps.length)
    return <Text modifiers={[font({ size: 13 }), foregroundStyle(dim), bg, widgetURL(p.home)]}>Pin an app in Utopia to see its numbers here.</Text>;
  if (apps.length === 1 && n > 1) return <VStack modifiers={[fill, bg, widgetURL(apps[0].url)]}>{card(apps[0], n === 4 ? 6 : 4)}</VStack>; // one app with a richer widget (contributes.widget) gets the room
  if (n === 1) return <VStack modifiers={[fill, bg, widgetURL(apps[0].url)]}>{card(apps[0], 3)}</VStack>; // a small widget takes one tap target
  const link = (a: WidgetSnapshot["apps"][number]) => <Link key={a.id} destination={a.url}>{card(a, 2)}</Link>;
  const row = (two: WidgetSnapshot["apps"], k: string) => <HStack key={k} spacing={12} alignment="top">{two.map(link)}</HStack>;
  return (
    <VStack spacing={12} modifiers={[fill, bg]}>
      {n === 2 ? row(apps, "r0") : [row(apps.slice(0, 2), "r0"), row(apps.slice(2, 4), "r1")]}
    </VStack>
  );
};

// The name matches app.json's expo-widgets entry.
const widget = createWidget<Props>("UtopiaPinned", Pinned, { v: 1, at: 0, apps: [], look, home: link() });

// The Actions widget (iOS 17+): one button per quick action, an App Intent each; the tap is kept in the props for the app (actionWidget.ts).
type ActProps = ActionProps & { look: typeof look; home: string };
const Actions = (p: ActProps, env: WidgetEnvironment) => {
  "widget";
  const c = p.look[env.colorScheme === "dark" ? "dark" : "light"], fill = frame({ maxWidth: 1000, maxHeight: 1000, alignment: "topLeading" }), bg = containerBackground(c.bg, "widget");
  const n = env.widgetFamily === "systemLarge" ? 8 : env.widgetFamily === "systemMedium" ? 4 : 2, items = (p.items ?? []).slice(0, n);
  if (!items.length) return <Text modifiers={[font({ size: 13 }), foregroundStyle(c.muted), bg, widgetURL(p.home)]}>Add quick actions in Utopia: Settings → Quick actions.</Text>;
  const press = (k: string) => (() => ({ tapped: [...(p.tapped ?? []).slice(-19), { k, at: Date.now() }], said: "…" })) as () => void;
  const btn = (a: ActProps["items"][number]) => <Button key={a.key} target={a.key} label={a.label} onPress={press(a.key)} modifiers={[buttonStyle("bordered"), frame({ maxWidth: 1000 }), lineLimit(1)]} />;
  const rows = n === 2 ? items.map((a) => [a]) : items.reduce<ActProps["items"][]>((r, a, i) => (i % 2 ? r[r.length - 1].push(a) : r.push([a]), r), []);
  return (
    <VStack spacing={6} modifiers={[fill, bg]}>
      {rows.map((r, i) => <HStack key={`r${i}`} spacing={6}>{r.map(btn)}</HStack>)}
      <Spacer />
      <Text modifiers={[font({ size: 11 }), foregroundStyle(c.muted), lineLimit(1)]}>{p.said}</Text>
    </VStack>
  );
};
const actions = createWidget<ActProps>(NAME, Actions, { items: [], tapped: [], said: "", look, home: link() });
const tapsOnIos = async (): Promise<Tap[]> => ((await actions.getTimeline()).at(-1)?.props.tapped ?? []);


// The "Utopia" widget (ADR 0060): draws the page's widgets as nodes (text, stat, ring, list, chart) in every size, lock screen included. Which one a placed widget shows:
// expo-widgets has no App Intents configuration, so the closest is the order on Home (the first widget fills a small one, more fill larger ones); the person reorders them in Home.
type UProps = WidgetsSnapshot & { look: typeof look; home: string; tapped: Tap[]; armed: string; said: string };
const Utopia = (p: UProps, env: WidgetEnvironment) => {
  "widget";
  const c = p.look[env.colorScheme === "dark" ? "dark" : "light"], fam = env.widgetFamily as string, bg = containerBackground(c.bg, "widget");
  const fill = frame({ maxWidth: 1000, maxHeight: 1000, alignment: "topLeading" });
  // Per placed widget (iOS configuration in app.json): "slot" is "auto" (Home order) or "slot1".."slot8" = the Nth widget on Home. expo-widgets 58.0.32 exports no setConfigurationParameterEnum, so the choices can't be named at runtime.
  const slot = Number(String((env as unknown as { configuration?: { slot?: string } }).configuration?.slot).replace("slot", "")), picked = slot >= 1 ? (p.widgets ?? []).slice(slot - 1, slot) : [];
  const lock = fam.startsWith("accessory"), n = lock || fam === "systemSmall" || picked.length ? 1 : fam === "systemMedium" ? 2 : fam === "systemLarge" ? 3 : 4, ws = (picked.length ? picked : p.widgets ?? []).slice(0, n);
  const tinted = env.widgetRenderingMode === "accented" && ws.some((w) => w.look?.tint === "wallpaper"); // tinted Home Screen: leave the background to the system so it takes the tint
  const press = (k: string, confirm?: boolean) => (() => (confirm && p.armed !== k ? { armed: k, said: "Tap again" } : { armed: "", tapped: [...(p.tapped ?? []).slice(-19), { k, at: Date.now() }], said: "…" })) as () => void;
  if (!ws.length) return <Text modifiers={[font({ size: 13 }), foregroundStyle(c.muted), bg, widgetURL(p.home)]}>Add widgets to Home in Utopia.</Text>;
  const draw = (w: UProps["widgets"][number], rows: number) => (
    <VStack key={w.key} alignment="leading" spacing={3} modifiers={[fill, widgetURL(w.url)]}>
      <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle(c.muted), lineLimit(1)]}>{w.title}</Text>
      {w.nodes.slice(0, rows).map((x, i) => x.t === "stat" ? (
        <VStack key={i} alignment="leading" spacing={1}><Text modifiers={[font({ size: lock ? 16 : 24, weight: "bold", design: "rounded" }), foregroundStyle(c.text), lineLimit(1), minimumScaleFactor(0.5)]}>{x.value}</Text><Text modifiers={[font({ size: 11 }), foregroundStyle(c.muted), lineLimit(1)]}>{x.label}</Text></VStack>
      ) : x.t === "ring" ? <ProgressView key={i} value={x.pct} /> : x.t === "list" ? (
        <VStack key={i} alignment="leading" spacing={2}>{x.items.slice(0, lock ? 2 : 4).map((it, j) => <Text key={j} modifiers={[font({ size: 13 }), foregroundStyle(c.text), lineLimit(1)]}>{`• ${it}`}</Text>)}</VStack>
      ) : x.t === "chart" ? <Text key={i} modifiers={[font({ size: 11 }), foregroundStyle(c.muted), lineLimit(1)]}>{x.points.join(" · ")}</Text>
        : <Text key={i} modifiers={[font({ size: 13 }), foregroundStyle(c.text), lineLimit(2)]}>{x.text}</Text>)}
      {lock ? null : w.buttons.map((b) => <Button key={b.k} target={b.confirm ? undefined : b.k} label={p.armed === b.k ? "Tap again" : b.label} onPress={press(b.k, b.confirm)} modifiers={[buttonStyle("bordered"), frame({ minHeight: 32 })]} />)}
      {[w.aiLeft].filter((x) => x !== undefined && !lock).map((x) => <Text key="ai" modifiers={[font({ size: 10 }), foregroundStyle(c.muted)]}>{`AI: ${x} left today`}</Text>)}
      <Spacer />
    </VStack>
  );
  const rows = lock ? 2 : fam === "systemSmall" ? 3 : 5;
  return <VStack spacing={10} modifiers={tinted ? [fill] : [fill, bg]}>{ws.length > 1 && !lock ? <HStack spacing={10} alignment="top">{ws.slice(0, 2).map((w) => draw(w, rows))}</HStack> : draw(ws[0], rows)}{ws.length > 2 && !lock ? <HStack spacing={10} alignment="top">{ws.slice(2, 4).map((w) => draw(w, rows))}</HStack> : null}</VStack>;
};
const utopia = createWidget<UProps>("Utopia", Utopia, { v: 1, at: 0, widgets: [], look, home: link(), tapped: [], armed: "", said: "" });
let lastW = "";
const pushWidgets = () => { const s = widgetsSnapshot(8, quickKey), key = JSON.stringify(s.widgets); if (key !== lastW) { lastW = key; void tapsOnUtopia().then((tapped) => utopia.updateSnapshot({ ...s, look, home: link(), tapped, armed: "", said: "" }), (e) => { lastW = ""; log("", "workflow", `couldn't redraw the widget: ${String(e)}`); }); } };
const tapsOnUtopia = async (): Promise<Tap[]> => ((await utopia.getTimeline()).at(-1)?.props.tapped ?? []);

let last = "", timer: ReturnType<typeof setTimeout> | undefined;
/** Writes the pinned apps' numbers when they changed (WidgetKit limits reloads, so the same numbers aren't sent twice). */
const push = () => {
  const s = widgetSnapshot(), key = JSON.stringify(s.apps);
  if (key === last) return;
  last = key;
  void withPictures(s).then((r) => widget.updateSnapshot({ ...r, look, home: link() })); // a picture line is drawn first (widgetPics.ts)
};

/** An erase: each widget keeps what it was last handed, so each is handed nothing. */
export async function emptyWidgets() {
  clearTimeout(timer);
  last = lastW = "";
  const none = { v: 1 as const, at: Date.now(), look, home: link() };
  await Promise.all([
    widget.updateSnapshot({ ...none, apps: [] }),
    utopia.updateSnapshot({ ...none, widgets: [], tapped: [], armed: "", said: "" }),
    actions.updateSnapshot({ items: [], tapped: [], said: "", look, home: link() }),
  ]);
}

/** Keeps the widget current: on start, after saves (debounced; a pinned app may read another's data), a pin or unpin, and on leaving Utopia (formulas read today()). */
export function startWidget() {
  const soon = () => (clearTimeout(timer), (timer = setTimeout(() => (push(), pushWidgets()), 1500)));
  const offSave = library.onSave(soon); // Home's widgets draw with no app pinned too
  const offHome = onHome(soon), now = () => (push(), pushWidgets()), offRules = onRules(now), offLocks = onLocks(now); // an app closed or locked here: its rows go at once
  const away = AppState.addEventListener("change", (s) => void (s === "background" && push()));
  push(); pushWidgets();
  const offPage = page.on(() => setTimeout(pushWidgets, 1500));
  const offActions = startActions((a) => actions.updateSnapshot({ ...a, look, home: link() }), tapsOnIos);
  const offUtopia = startActions(() => ((lastW = ""), pushWidgets()), tapsOnUtopia, "Utopia"); // a widget's buttons run through the same tap path, then the widget redraws
  return () => (offRules(), offLocks(), offPage(), offSave(), offHome(), away.remove(), offActions(), offUtopia(), clearTimeout(timer));
}
