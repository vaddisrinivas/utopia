// Where navigation goes (ADR 0059): a slot around the router's screens. What it holds is the `navbar` system app (apps/system/nav.utopia.json), drawn by the renderer;
// this only gives it the safe area, the window class (the file's `data.layout` says from which class the sidebar shows and up to which the tab bar) and the app menu a long press opens.
import { useEffect, useReducer, useSyncExternalStore, type ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import nav from "../../apps/system/nav.utopia.json";
import { onHome } from "../../packages/device/home";
import { onSolo } from "../../packages/device/solo";
import { useWindowClass, type WindowClass } from "../renderer/layout";
import { SideNav } from "../renderer/ui";
import { theme } from "../renderer/theme";
import { Panel } from "../renderer/panel";
import { Ink } from "../renderer/look";
import { SysApp } from "./sys";
import { allowed, heldApp, onHeld } from "./sys/navbar";
import { listen } from "./undo";

const ORDER: WindowClass[] = ["compact", "medium", "expanded"];
const LAYOUT = nav.utopia.data.layout as { side: { from: WindowClass }; bottom: { to: WindowClass } };
const at = (c: WindowClass) => ORDER.indexOf(c);

/** Whether the sidebar shows for this route in this window (the Stack's home button and pages ask too). */
export const useRail = (path: string) => { const cls = useWindowClass(); return allowed(path).side && at(cls) >= at(LAYOUT.side.from); };
/** Whether the bottom tab bar shows: a tab root then needs no Home button of its own. */
export const useTabs = (path: string) => { const cls = useWindowClass(); return allowed(path).bottom && at(cls) <= at(LAYOUT.bottom.to); };

/** The screens in `children`, with the sidebar beside them or the tab bar under them, by window class. */
export function NavSlot({ path, children }: { path: string; children: ReactNode }) {
  const cls = useWindowClass(), top = useSafeAreaInsets(), [n, redraw] = useReducer((k: number) => k + 1, 0), held = useSyncExternalStore(onHeld, heldApp);
  useEffect(() => listen(redraw), []); // the sidebar lists apps: a remove or an Undo changes them
  useEffect(() => onHome(redraw), []); // and puts pinned ones first
  useEffect(() => onSolo(redraw), []);
  const side = useRail(path), bottom = useTabs(path), c = theme.color, s = theme.space, look = theme.look, tabRadius = look.nav.tab.radius === "pill" ? theme.round.pill : theme.round[look.nav.tab.radius as "sm"];
  return (
    <SideNav.Provider value={side}>
      <View style={{ flex: 1, flexDirection: "row" }}>
        {side && (
          <Panel role="navigation" variant="glass" radius={look.nav.inset ? theme.round[look.nav.radius] : 0} style={[{ width: 232, paddingTop: top.top + s(3), paddingHorizontal: s(2), paddingBottom: s(2) }, look.nav.inset ? { margin: look.nav.inset, marginTop: top.top + look.nav.inset, marginBottom: look.nav.inset } : { borderWidth: 0, borderRightWidth: 1, backgroundColor: c.bg }]}>
            <SysApp id="navbar" params={{ part: "side", path }} refresh={n} />
            {!!held.id && <SysApp key={held.n} id="appframe" params={{ id: held.id, part: "menu", open: "1" }} />}
          </Panel>
        )}
        <View style={{ flex: 1 }}>{children}</View>
      </View>
      {bottom && (
        <Panel role="tablist" variant="glass" radius={look.nav.tab.inset ? tabRadius : 0} style={[{ minHeight: look.nav.tab.height + top.bottom, paddingBottom: top.bottom }, look.nav.tab.inset ? { marginHorizontal: look.nav.tab.inset, marginBottom: look.nav.tab.inset + top.bottom, paddingBottom: 0, minHeight: look.nav.tab.height, backgroundColor: c[look.nav.tab.fill as "bg"] } : { borderWidth: 0, borderTopWidth: 1, backgroundColor: c.bg }]}>
          <Ink.Provider value={look.nav.tab.inset ? { text: c.barInk, muted: c.barInk, accent: c.barOn } : null}><SysApp id="navbar" params={{ part: "bottom", path }} refresh={n} /></Ink.Provider>
        </Panel>
      )}
    </SideNav.Provider>
  );
}
