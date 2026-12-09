// The phone's home-screen widget on Android (expo-widgets + Jetpack Compose/Glance via @expo/ui).
// It draws the SAME props as iOS (widgetSnapshot + light/dark colours, see widget.ios.tsx); the app writes
// them to the shared store with updateSnapshot and the widget only draws them, so no app code runs there.
import { Button, Column, LinearProgressIndicator, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import { background, cornerRadius, fillMaxSize, fillMaxWidth, padding, weight } from "@expo/ui/jetpack-compose/modifiers";
import { addUserInteractionListener, createWidget, type WidgetEnvironment } from "expo-widgets";
import { AppState, Linking } from "react-native";
import { library } from "../utopia/device";
import { onHome, widgetSnapshot, type WidgetSnapshot } from "../utopia/home";
import { palettes, theme } from "../renderer/theme";
import { link } from "../brand";

/** The shell's colours, text sizes and radius: the widget can't read theme.ts, so they ride in its props (iOS passes `look` the same way). */
const look = Object.fromEntries((["light", "dark"] as const).map((k) => [k, { bg: palettes[k].bg, text: palettes[k].text, muted: palettes[k].muted }])) as Record<"light" | "dark", { bg: string; text: string; muted: string }>;
const style = { size: theme.size, round: theme.round.md };
type Props = WidgetSnapshot & { look: typeof look; style: typeof style };

type App = WidgetSnapshot["apps"][number];

// Turned into a string at build time ('widget') and drawn by Glance: it may use only its props and @expo/ui, nothing from this file.
const Pinned = (p: Props, env: WidgetEnvironment) => {
  "widget";
  const c = p.look[env.colorScheme === "dark" ? "dark" : "light"], fg = c.text, dim = c.muted, sz = p.style.size;
  const apps = (p.apps ?? []).slice(0, 4);
  const shell = [fillMaxSize(), background(c.bg), padding(12, 12, 12, 12)];
  if (!apps.length)
    return (
      <Column modifiers={shell}>
        <Text color={dim} style={{ fontSize: sz.sm }}>Pin an app in Utopia to see its numbers here.</Text>
      </Column>
    );
  // Each app is a Button so a tap fires a widget interaction; its parent Column carries key={id} so the
  // interaction target encodes the app id (see appUrlForTarget and expo-widgets' target decorator).
  const card = (a: App) => (
    <Column key={a.id} modifiers={[weight(1)]}>
      <Button colors={{ containerColor: c.bg, contentColor: fg }} contentPadding={{ start: 0, top: 0, end: 0, bottom: 0 }} modifiers={[fillMaxWidth(), cornerRadius(p.style.round)]}>
        <Column modifiers={[fillMaxWidth(), padding(10, 10, 10, 10)]}>
          <Text color={a.color} maxLines={1} style={{ fontSize: sz.sm, fontWeight: "600" }}>{`${a.icon} ${a.name}`.trim()}</Text>
          {a.stats.slice(0, 2).map((s, i) => (
            <Column key={`s${i}`}>
              <Text color={fg} maxLines={1} style={{ fontSize: sz.xl, fontWeight: "bold" }}>{s.value}</Text>
              <Text color={dim} maxLines={1} style={{ fontSize: sz.xs }}>{s.label}</Text>
              {typeof s.pct === "number" ? <LinearProgressIndicator progress={s.pct} color={a.color} modifiers={[fillMaxWidth()]} /> : null}
            </Column>
          ))}
        </Column>
      </Button>
    </Column>
  );
  const pair = (two: App[], k: string) => (
    <Row key={k} horizontalArrangement={{ spacedBy: 10 }} modifiers={[fillMaxWidth()]}>
      {two.map(card)}
      {two.length === 1 ? <Spacer modifiers={[weight(1)]} /> : null}
    </Row>
  );
  const rows: App[][] = apps.length <= 2 ? [apps] : [apps.slice(0, 2), apps.slice(2, 4)];
  return (
    <Column modifiers={shell} verticalArrangement={{ spacedBy: 10 }}>
      {rows.map((r, i) => pair(r, `r${i}`))}
    </Column>
  );
};

// The name matches app.json's expo-widgets entry (shared with iOS).
const widget = createWidget<Props>("UtopiaPinned", Pinned, { v: 1, at: 0, apps: [], look, style });

/** The tapped Button's `target` is `__expo_widgets_target_<index>_<appId>`; map it back to that app's deep link. */
export function appUrlForTarget(target: string, apps: WidgetSnapshot["apps"]): string {
  const id = /^__expo_widgets_target_\d+_(.*)$/.exec(target)?.[1];
  return apps.find((a) => a.id === id)?.url ?? link();
}

let last = "", snap: WidgetSnapshot = { v: 1, at: 0, apps: [] }, timer: ReturnType<typeof setTimeout> | undefined;
/** Writes the pinned apps' numbers when they changed (same gate as iOS so the same numbers aren't sent twice). */
const push = () => {
  snap = widgetSnapshot();
  const key = JSON.stringify(snap.apps);
  if (key === last) return;
  last = key;
  widget.updateSnapshot({ ...snap, look, style });
};

/** Keeps the widget current and opens the tapped app. Same triggers as iOS, plus a tap listener (Android has no widgetURL). */
export function startWidget() {
  const soon = () => (clearTimeout(timer), (timer = setTimeout(push, 1500)));
  const offSave = library.onSave(() => void (library.pinned().length && soon()));
  const offHome = onHome(soon);
  const away = AppState.addEventListener("change", (s) => void (s === "background" && push()));
  const tap = addUserInteractionListener((e) => void (e.source === "UtopiaPinned" && Linking.openURL(appUrlForTarget(e.target, snap.apps))));
  push();
  return () => (offSave(), offHome(), away.remove(), tap.remove(), clearTimeout(timer));
}
