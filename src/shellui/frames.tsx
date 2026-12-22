// The frames the shell's JSON screens sit in (ADR 0076, ADR 0070): the safe area, the sidebar and tab bar slot, the Intro sheet, Settings' wide column, the floating banners.
// What they SHOW is JSON (apps/system/*.utopia.json); nothing here has words of its own.
import { router, usePathname } from "expo-router";
import { useEffect, useReducer, useState, useSyncExternalStore, type ReactNode } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { w } from "@utopia/core/host";
import { layoutOf } from "../shell/bootstrap";
import { listen } from "@utopia/util/changes";
import { onHome } from "@utopia/device/home";
import { onSolo } from "@utopia/device/solo";
import { allowed, heldApp, onHeld } from "../shell/sys/navbar";
import { settingsGroups } from "../shell/sys/sections";
import { onBanner } from "../shell/sys/banner";
import { SideTabs, TabBar, type useChrome } from "@utopia/core/chrome";
import { Ink } from "@utopia/core/look";
import { Content, useShellClass, useWindowClass, type WindowClass } from "@utopia/core/layout";
import { glyph } from "@utopia/ui/glyph";
import { Panel } from "@utopia/ui/panel";
import { SysApp } from "./sysHost";
import { theme } from "@utopia/theme/theme";
import { Menu, Row, SideNav } from "@utopia/core/ui";

/** The banners (apps/system/banner.utopia.json: a save that failed, offline) and the Safari note (keepnote.utopia.json) float over the screens. */
export function SaveBanner() {
  const top = useSafeAreaInsets().top, [n, redraw] = useReducer((k: number) => k + 1, 0);
  useEffect(() => onBanner(redraw), []);
  return <View pointerEvents="box-none" style={{ position: "absolute", top: top + 6, left: 12, right: 12, alignItems: "center" }}><SysApp id="banner" refresh={n} /></View>;
}
export const KeepNote = () => <View pointerEvents="box-none" style={{ position: "absolute", bottom: 16, left: 12, right: 12, alignItems: "center" }}><SysApp id="keepnote" /></View>;

const ORDER: WindowClass[] = ["compact", "medium", "expanded"];
const LAYOUT = layoutOf() as { side: { from: WindowClass } | null; bottom: { to: WindowClass } | null }; // the device class's bootstrap says (ADR 0076)
const at = (c: WindowClass) => ORDER.indexOf(c);
/** Whether the sidebar shows for this route in this window (the Stack's home button and pages ask too). */
export const useRail = (path: string) => { const cls = useShellClass(); return allowed(path).side && !!LAYOUT.side && at(cls) >= at(LAYOUT.side.from); };
/** Whether the bottom tab bar shows: a tab root then needs no Home button of its own. */
export const useTabs = (path: string) => { const cls = useShellClass(); return allowed(path).bottom && !!LAYOUT.bottom && at(cls) <= at(LAYOUT.bottom.to); };

/** The screens in `children`, with the sidebar beside them or the tab bar under them, by window class (what they hold is the `navbar` system app). */
const RAIL = 232;
export function NavSlot({ path, children }: { path: string; children: ReactNode }) {
  const top = useSafeAreaInsets(), [n, redraw] = useReducer((k: number) => k + 1, 0), held = useSyncExternalStore(onHeld, heldApp);
  useEffect(() => listen(redraw), []); // the sidebar lists apps: a remove or an Undo changes them
  useEffect(() => onHome(redraw), []); // and puts pinned ones first
  useEffect(() => onSolo(redraw), []);
  const side = useRail(path), win = useWindowDimensions().width, bottom = useTabs(path), c = theme.color, s = theme.space, look = theme.look, tabRadius = look.nav.tab.radius === "pill" ? theme.round.pill : theme.round[look.nav.tab.radius as "sm"];
  return (
    <SideNav.Provider value={side}>
      <View style={{ flex: 1, flexDirection: "row" }}>
        {side && (
          <Panel role="navigation" variant="glass" radius={look.nav.inset ? theme.round[look.nav.radius] : 0} style={[{ width: RAIL, overflow: "hidden", paddingTop: top.top + s(3), paddingHorizontal: s(2), paddingBottom: s(2) }, look.nav.inset ? { margin: look.nav.inset, marginTop: top.top + look.nav.inset, marginBottom: look.nav.inset } : { borderWidth: 0, borderRightWidth: 1, backgroundColor: c.bg }]}>
            <SysApp id="navbar" params={{ part: "side", path }} refresh={n} />
            {!!held.id && <SysApp key={held.n} id="appframe" params={{ id: held.id, part: "menu", open: "1" }} />}
          </Panel>
        )}
        <Content.Provider value={side ? win - RAIL : null}><View style={{ flex: 1 }}>{children}</View></Content.Provider>
      </View>
      {bottom && (
        <Panel role="tablist" variant="glass" radius={look.nav.tab.inset ? tabRadius : 0} style={[{ minHeight: look.nav.tab.height + top.bottom, paddingBottom: top.bottom }, look.nav.tab.inset ? { marginHorizontal: look.nav.tab.inset, marginBottom: look.nav.tab.inset + top.bottom, paddingBottom: 0, minHeight: look.nav.tab.height, backgroundColor: c[look.nav.tab.fill as "bg"] } : { borderWidth: 0, borderTopWidth: 1, backgroundColor: c.bg }]}>
          <Ink.Provider value={look.nav.tab.inset ? { text: c.barInk, muted: c.barInk, accent: c.barOn } : null}><SysApp id="navbar" params={{ part: "bottom", path }} refresh={n} /></Ink.Provider>
        </Panel>
      )}
    </SideNav.Provider>
  );
}

/** An app's sections (what its screens hand up, renderer/chrome.ts) around its content: a bottom bar on a phone, a column beside it once the window is expanded, a strip between. */
export function Tabbed({ tabs, accent, show, children }: { tabs: ReturnType<typeof useChrome>["tabs"]; accent: string; show: boolean; children: ReactNode }) {
  const cls = useWindowClass(), bottom = useSafeAreaInsets().bottom, [more, setMore] = useState(false);
  const shown = show && tabs.length > 1 ? (cls === "compact" ? "bar" : cls === "expanded" ? "side" : "strip") : "";
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      {shown === "side" ? <SideTabs tabs={tabs} accent={accent} /> : null}
      <View style={{ flex: 1 }}>
        {children}
        {shown === "bar" ? <TabBar tabs={tabs} accent={accent} bottom={bottom} more={() => setMore(true)} /> : null}
      </View>
      <Menu open={more} onClose={() => setMore(false)} items={tabs.slice(4).map((t) => ({ label: t.label, icon: t.icon, onPress: t.run }))} title={w("More")} />
    </View>
  );
}

const SPLIT = 1000; // the sidebar of Utopia (232) takes its share first: the column needs the rest of the window to leave the page a phone-sized width
export const useSplit = () => useWindowDimensions().width >= SPLIT;
/** Settings on a wide window: the groups in a column on the left, the open group or section on the right. A phone draws no column. `group` is the group to light up. */
export function SettingsFrame({ group, children }: { group: string; children: ReactNode }) {
  const split = useSplit(), c = theme.color, s = theme.space, here = usePathname();
  if (!split) return <>{children}</>;
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <ScrollView role="navigation" style={{ flexGrow: 0, width: 260, borderRightWidth: 1, borderColor: c.border }} contentContainerStyle={{ padding: s(2), gap: s(0.5) }}>
        {settingsGroups().map((g) => (
          <Row key={g.id} on={g.id === group} onPress={() => g.to !== here && router.push(g.to as never)} accessibilityLabel={g.title} left={glyph(g.icon, theme.icon.lg, g.id === group ? c.text : c.muted)} title={g.title} />
        ))}
      </ScrollView>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}
