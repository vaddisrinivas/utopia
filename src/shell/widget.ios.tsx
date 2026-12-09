// The phone's home-screen widget (expo-widgets): pinned apps' numbers. The app writes plain props (widgetSnapshot) to the
// App Group; the widget only draws them, so no app code ever runs there. Android (P18) draws the same props.
import { HStack, Link, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { containerBackground, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, tint, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { AppState } from "react-native";
import { library } from "../utopia/device";
import { onHome, widgetSnapshot, type WidgetSnapshot } from "../utopia/home";
import { palettes } from "../renderer/theme";
import { link } from "../brand";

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
          <Text modifiers={[font({ size: n === 1 && i === 0 ? 30 : 20, weight: "bold", design: "rounded" }), foregroundStyle(fg), lineLimit(1), minimumScaleFactor(0.5)]}>{s.value}</Text>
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

let last = "", timer: ReturnType<typeof setTimeout> | undefined;
/** Writes the pinned apps' numbers when they changed (WidgetKit limits reloads, so the same numbers aren't sent twice). */
const push = () => {
  const s = widgetSnapshot(), key = JSON.stringify(s.apps);
  if (key === last) return;
  last = key;
  widget.updateSnapshot({ ...s, look, home: link() });
};

/** Keeps the widget current: on start, after saves (debounced; a pinned app may read another's data), a pin or unpin, and on leaving Utopia (formulas read today()). */
export function startWidget() {
  const soon = () => (clearTimeout(timer), (timer = setTimeout(push, 1500)));
  const offSave = library.onSave(() => void (library.pinned().length && soon()));
  const offHome = onHome(soon);
  const away = AppState.addEventListener("change", (s) => void (s === "background" && push()));
  push();
  return () => (offSave(), offHome(), away.remove(), clearTimeout(timer));
}
