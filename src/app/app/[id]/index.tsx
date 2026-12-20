import { Stack, useLocalSearchParams, useNavigation } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { Replay } from "../../../renderer/Replay";
import { isEmpty } from "../../../../packages/runtime/demoData";
import { demoState, endDemo, onDemo, trackFor } from "../../../shell/demo";
import { AppPage, AppView } from "../../../renderer/AppView";
import { Hoist, HeadPrimary, useChrome } from "../../../renderer/chrome";
import { theme, tinted } from "../../../renderer/theme";
import { wide } from "../../../renderer/ui";
import { LockedApp } from "../../../shell/LockedApp";
import { SysApp } from "../../../shell/sys";
import { useApp } from "../../../shell/useApp";
import { Tabbed } from "../../../shell/Tabbed";

/** An app on its own screen: the frame (top bar, ⋯ menu, notes under it) is the `appframe` system app; this mounts the app and the bridge under it (useApp).
 * What the app's screens hand up (renderer/chrome.ts) is drawn here once: the primary action beside the ⋯ in the one bar, its other actions in that ⋯ menu,
 * and its sections around the content (shell/Tabbed; ADR 0063 keeps routes thin). */
export default function AppScreen() {
  const { id, solo, screen } = useLocalSearchParams<{ id: string; solo?: string; screen?: string }>(); // utopia://app/<id>/<screen> opens that screen of the app
  const a = useApp(id, solo, screen), chrome = useChrome();
  const st = useSyncExternalStore(onDemo, demoState), demo = st.playing, rt = a.runtime;
  const empty = useSyncExternalStore((f) => rt?.processor.subscribe(f) ?? (() => undefined), () => (rt && !/^(add|edit)$/.test(rt.current) ? isEmpty(rt.pkg, rt.data) : false)); // no rows of its own yet: the bar offers a demo (a form shows none: they belong to the empty state and the ⋯ menu)
  const frame = { id, here: "1", ...a.mode, ...(empty ? { empty: "1" } : {}) }, own = tinted(a.runtime?.pkg.utopia.color), accent = own?.accent ?? theme.color.accent, ink = own?.accentText ?? theme.color.accentText;
  // Only the focused app hands its tabs and menu up: with one screen per app id the one underneath stays mounted, and two apps publishing took turns forever (PublishTabs, Maximum update depth).
  const nav = useNavigation(), [on, setOn] = useState(true);
  useEffect(() => { const f = nav.addListener("focus", () => setOn(true)), b = nav.addListener("blur", () => setOn(false)); return () => (f(), b()); }, [nav]);
  const sig = JSON.stringify([a.header, a.tick, id, accent, ink, empty, a.mode, chrome.extra.map((x) => [x.key, x.label])]); // header/mode are new objects each render: compare by value
  // Memoised: a fresh headerRight each render made the stack re-set options forever (Maximum update depth) when a second app opened over the first.
  const opts = useMemo(() => ({ ...a.header, headerRight: () => <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 8 }}><HeadPrimary accent={accent} text={ink} /><SysApp id="appframe" params={{ ...frame, extra: JSON.stringify(chrome.extra.map(({ key, label }) => ({ key, label }))) }} refresh={a.tick} /></View> }), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ flex: 1 }}>
      {a.wears && <StatusBar style={a.ink} />}
      <Stack.Screen options={opts} />
      <Tabbed tabs={chrome.tabs} accent={accent} show={!!a.runtime}>
          <AppPage contentContainerStyle={a.runtime ? wide : undefined} keyboardShouldPersistTaps="handled">
            {demo === id && a.runtime && trackFor(id) ? <View style={{ minHeight: 560, flex: 1 }}><Replay pkg={a.runtime.pkg} track={trackFor(id)!} onDone={endDemo} /></View>
              : a.runtime ? <><SysApp id="appframe" params={{ ...frame, part: "bar", ...a.pick }} refresh={a.tick + st.n} /><Hoist.Provider value={on}><AppView key={a.gen} runtime={a.runtime} /></Hoist.Provider>{empty ? <SysApp id="appframe" params={{ ...frame, part: "foot" }} refresh={a.tick + st.n} /> : null}</>
              : a.shut ? <LockedApp id={id} />
              : a.gate ? <View style={{ padding: theme.space(5) }}><SysApp id="appframe" params={{ id, part: "gate", gate: a.gate }} /></View>
              : <View style={{ padding: theme.space(5) }}><SysApp id="consent" params={{ id }} /></View>}
          </AppPage>
      </Tabbed>
    </View>
  );
}
