// App chrome the screens hand up (ADR 0053, "App chrome"): an app draws its header row (title, a primary button, some icon buttons) and its section buttons
// inside its content, so they scroll away and sit in different places per app. The renderer instead publishes them here and the app route draws them once:
// the primary action and the ⋯ menu in the one header bar, the sections as a bottom bar (phone), a column (expanded) or the segmented strip in place (tablet).
// An app names meaning (a Button); where it goes is decided here, by the window.
import { createContext, useEffect, useSyncExternalStore } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { Panel } from "@utopia/ui/panel";
import { glyph } from "@utopia/ui/glyph";
import { theme } from "@utopia/theme/theme";
import { w } from "./host";
import { useWindowClass } from "./layout"; import { useAccent } from "./look";

export type Act = { key: string; label: string; icon?: string; on?: boolean; /** the screen it opens: no language changes it */ to?: string; run: () => void; /** the accent of the app that handed it up */ tone?: { accent: string; accentText: string } };
export type Chrome = { primary?: Act; extra: Act[]; tabs: Act[] };
const EMPTY: Chrome = { extra: [], tabs: [] };
let now: Chrome = EMPTY;
const hosts = new Set<() => void>(), run = new Map<string, () => void>();
const sig = (c: Chrome) => JSON.stringify([c.primary && [c.primary.key, c.primary.label, c.primary.tone], c.extra.map((a) => [a.key, a.label, a.icon]), c.tabs.map((a) => [a.key, a.label, a.icon, a.on, a.tone])]);
const patch = (p: Partial<Chrome>) => {
  for (const a of [p.primary, ...(p.extra ?? []), ...(p.tabs ?? [])]) if (a) run.set(a.key, a.run); // a press always runs this render's handler; only what is handed up now: what is already here looks itself up
  const next = { ...now, ...p };
  const live = (a: Act) => ({ ...a, run: () => run.get(a.key)?.() }); // the drawn button outlives the handler it was drawn with (ADR 0139)
  if (sig(next) !== sig(now)) (now = { primary: next.primary && live(next.primary), extra: next.extra.map(live), tabs: next.tabs.map(live) }, hosts.forEach((f) => f()));
};
/** Set by the app route around the app it mounts: only there is something to draw what a screen hands up, so only there does a screen hand it up. */
export const Hoist = createContext(false);
const lifted = new Map<string, Act>();
let help: Act | null = null, merged: Chrome = EMPTY, from: Chrome | null = null, fromHelp: Act | null = null, lifts = 0, fromLifts = 0;
const seen = (): Chrome => {
  if (now !== from || help !== fromHelp || lifts !== fromLifts) { from = now; fromHelp = help; fromLifts = lifts; merged = help || lifted.size ? { ...now, extra: [...now.extra, ...lifted.values(), ...(help ? [help] : [])] } : now; }
  return merged;
}; // the ⋯ menu's extras, and last the app's "Keyboard shortcuts"
/** The app's key list, as the last entry of the ⋯ menu (renderer/appKeys.tsx); null takes it away. */
export const setHelp = (a: Act | null) => ((help = a), a && run.set(a.key, a.run), hosts.forEach((f) => f()));
/** What the open screen published; the app route reads it. */
export const useChrome = (): Chrome => useSyncExternalStore((f) => (hosts.add(f), () => void hosts.delete(f)), seen);
/** Runs a published action by key (the app frame's ⋯ menu lists the extras). */
export const runChrome = (key: string) => run.get(key)?.();

/** A screen publishes its header actions (a primary one, and the rest for the ⋯ menu); they go when it unmounts. Draws nothing. */
export function PublishHead({ primary, extra }: { primary?: Act; extra: Act[] }) {
  const tone = useAccent(); useEffect(() => patch({ primary: primary && { ...primary, tone }, extra })); // every render: a press runs the latest handler
  useEffect(() => () => patch({ primary: undefined, extra: [] }), []);
  return null;
}
/** A page's own "…" menu joins the shell's ⋯ menu as one entry (so a page never stacks a second "…" under the shell's). Draws nothing. */
export function PublishMenu({ act }: { act: Act }) {
  useEffect(() => { lifted.set(act.key, act); run.set(act.key, act.run); lifts++; hosts.forEach((f) => f()); }, [act.key, act.label]);
  useEffect(() => () => { lifted.delete(act.key); lifts++; hosts.forEach((f) => f()); }, [act.key]);
  return null;
}
/** A screen publishes its sections; they go when it unmounts. Draws nothing. */
export function PublishTabs({ tabs }: { tabs: Act[] }) {
  const tone = useAccent(); useEffect(() => patch({ tabs: tabs.map((t) => ({ ...t, tone })) }));
  useEffect(() => () => patch({ tabs: [] }), []);
  return null;
}

/** A section's icon when the app names none: by what its words say (English words; in another language by its screen's id, else a dot). The app names meaning; the shell picks the mark. */
export const SECTION_ICONS: [RegExp, string][] = [
  [/^home$/, "home-outline"], [/overview|summary|dashboard/, "view-dashboard-outline"], [/today|^day$/, "calendar-today"], [/week/, "calendar-week"], [/month|calendar|plan|schedule|agenda/, "calendar-month-outline"],
  [/spend|expense|transaction|payment/, "credit-card-outline"], [/budget|bucket|goal|target/, "target"], [/bill|invoice|due/, "receipt-text-outline"], [/book|library|read/, "book-open-page-variant-outline"],
  [/trash|\bbin\b|deleted/, "trash-can-outline"], [/note|journal|write|memo/, "note-text-outline"], [/task|todo|list|check/, "check-circle-outline"], [/stat|chart|report|insight|trend|analytic|record|progress/, "chart-line"],
  [/history|\blog\b|activity|recent/, "history"], [/people|contact|friend|member|team|family/, "account-group-outline"], [/search|find|explore|browse/, "magnify"], [/setting|pref|option/, "cog-outline"],
  [/^more$/, "dots-horizontal"], [/^(add|new|create)/, "plus-circle-outline"], [/food|meal|recipe|eat/, "silverware-fork-knife"], [/workout|train|exercise|fitness/, "dumbbell"], [/map|place|trip|travel/, "map-marker-outline"],
  [/shop|cart|store/, "cart-outline"], [/inbox|message|chat/, "message-outline"], [/photo|gallery|media/, "image-outline"], [/tool|build/, "hammer-wrench"],
];
const markFor = (a: Act) => a.icon ?? [a.label, a.to ?? ""].flatMap((x) => SECTION_ICONS.find(([re]) => re.test(x.toLowerCase()))?.[1] ?? [])[0] ?? "circle-medium";

const c = theme.color, s = theme.space;
/** The header's one primary action, in the app's accent. The iPhone's own bar shows 36 points of what stands in it and cuts the rest, so there it is that high and reaches further; a bar doesn't grow with the text size, so the label grows a little and no more. */
export function HeadPrimary({ accent, text }: { accent: string; text: string }) {
  const p = useChrome().primary, narrow = useWindowClass() === "compact";
  if (!p) return null;
  const iconOnly = narrow && !!p.icon; // on a phone the pill is its icon alone, so the title keeps its room; a label with no icon is capped instead
  return (
    <Pressable role="button" accessibilityLabel={p.label} onPress={p.run} hitSlop={4} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: s(1), height: Platform.OS === "ios" ? 36 : theme.minTarget, minWidth: theme.minTarget, justifyContent: "center", paddingHorizontal: iconOnly ? s(2.5) : s(3.5), maxWidth: narrow ? 120 : undefined, borderRadius: theme.round.pill, backgroundColor: p.tone?.accent ?? accent, opacity: pressed ? 0.8 : 1 })}>
      {p.icon ? glyph(p.icon, 18, p.tone?.accentText ?? text) : null}
      {iconOnly ? null : <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: p.tone?.accentText ?? text, fontSize: theme.size.md, fontWeight: "700", flexShrink: 1 }}>{p.label}</Text>}
    </Pressable>
  );
}

/** Sections as a bottom bar: up to five places, each an icon (or its first letter) over its words; more than five show four and "More". */
export function TabBar({ tabs, accent, more, bottom = 0 }: { tabs: Act[]; accent: string; more: () => void; bottom?: number }) {
  const shown = tabs.length > 5 ? [...tabs.slice(0, 4), { key: "more", label: w("More"), icon: "dots-horizontal", run: more } as Act] : tabs;
  const bar = theme.look.nav.tab, floating = bar.inset > 0, round = bar.radius === "pill" ? theme.round.pill : theme.round[bar.radius as "sm"];
  return (
    <Panel role="tablist" variant="glass" radius={floating ? round : 0} style={[{ flexDirection: "row", paddingBottom: bottom }, floating ? { marginHorizontal: bar.inset, marginBottom: bar.inset + bottom, paddingBottom: 0, backgroundColor: c[bar.fill as "bg"] } : { borderWidth: 0, borderTopWidth: 1, backgroundColor: c.bg }]}>
      {shown.map((t) => (
        <Pressable key={t.key} role="tab" aria-selected={!!t.on} accessibilityLabel={t.label} onPress={t.run} style={({ pressed }) => ({ flex: 1, minHeight: floating ? bar.height : theme.nav.tab, alignItems: "center", justifyContent: "center", gap: 2, paddingVertical: s(1.5), opacity: pressed ? 0.7 : 1 })}>
          {glyph(markFor(t), 22, t.on ? (floating ? c.barOn : t.tone?.accent ?? accent) : floating ? c.barInk : c.muted)}
          <Text numberOfLines={1} style={{ color: floating ? (t.on ? c.barOn : c.barInk) : t.on ? c.text : c.muted, fontSize: theme.size.xs, fontWeight: t.on ? theme.look.type.weight.strong : "500" }}>{t.label}</Text>
        </Pressable>
      ))}
    </Panel>
  );
}

/** Sections as a column beside the content (an expanded window): like the app's own sidebar. */
export function SideTabs({ tabs, accent }: { tabs: Act[]; accent: string }) {
  return (
    <View role="tablist" style={{ width: 200, paddingVertical: s(3), paddingHorizontal: s(2), gap: s(0.5), borderRightWidth: 1, borderColor: c.border }}>
      {tabs.map((t) => (
        <Pressable key={t.key} role="tab" aria-selected={!!t.on} onPress={t.run} style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({ flexDirection: "row", alignItems: "center", gap: s(2), padding: s(2), borderRadius: theme.round.sm, backgroundColor: t.on ? c.raised : hovered || pressed ? c.surface : "transparent" })}>
          {glyph(markFor(t), 20, t.on ? t.tone?.accent ?? accent : c.muted)}
          <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: theme.size.md, fontWeight: t.on ? "700" : "400" }}>{t.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
