import { Stack, useIsFocused, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useMemo } from "react";
import { Platform, View } from "react-native";
import { endDemo, Replay, trackFor, useDemo } from "../../../shell/demo";
import { AppPage, AppView } from "@utopia/core/AppView";
import { Hoist, HeadPrimary, useChrome } from "@utopia/core/chrome";
import { theme, tinted } from "@utopia/theme/theme";
import { wide } from "@utopia/core/ui";
import { LockCover, LockedApp, UnderLock, useCover } from "../../../shell/LockedApp";
import { AskFirst } from "../../../shell/AskFirst";
import { SysApp } from "../../../shell/sys";
import { useApp } from "../../../shell/useApp";
import { Tabbed, TvBar } from "../../../shell/Tabbed";

/** An app on its own screen: the frame (top bar, ⋯ menu, notes under it) is the `appframe` system app; this mounts the app and the bridge under it (useApp).
 * What the app's screens hand up (renderer/chrome.ts) is drawn here once: the primary action beside the ⋯ in the one bar, its other actions in that ⋯ menu,
 * and its sections around the content (shell/Tabbed; ADR 0063 keeps routes thin). */
export default function AppScreen() {
  const { id, solo, screen, entry } = useLocalSearchParams<{ id: string; solo?: string; screen?: string; entry?: string }>(); // utopia://app/<id>/<screen> opens that screen of the app
  const a = useApp(id, solo, screen, entry), chrome = useChrome();
  const rt = a.runtime, { st, empty } = useDemo(rt), demo = st.playing;
  const frame = { id, here: "1", ...a.mode, ...(empty ? { empty: "1" } : {}) }, own = tinted(a.runtime?.pkg.utopia.color), accent = own?.accent ?? theme.color.accent, ink = own?.accentText ?? theme.color.accentText;
  // Only the focused app hands its tabs and menu up: with one screen per app id the one underneath stays mounted, and two apps publishing took turns forever (PublishTabs, Maximum update depth).
  const on = useIsFocused(); // not the focus and blur events: an app opened and covered in one go never gets a blur
  const sig = JSON.stringify([a.header, a.tick, id, accent, ink, empty, a.mode, chrome.extra.map((x) => [x.key, x.label])]); // header/mode are new objects each render: compare by value
  // Memoised: a fresh headerRight each render made the stack re-set options forever (Maximum update depth) when a second app opened over the first.
  const opts = useMemo(() => ({ ...a.header, headerRight: () => <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 8 }}><HeadPrimary accent={accent} text={ink} /><SysApp id="appframe" params={{ ...frame, extra: JSON.stringify(chrome.extra.map(({ key, label }) => ({ key, label }))) }} refresh={a.tick} /></View> }), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = useCover(id, rt), shut = cover === "auto" || cover === "tap"; // its lock's cover: the app stays mounted, hidden, with what was typed
  return (
    <View style={{ flex: 1 }}>
      {a.wears && <StatusBar style={a.ink} />}
      <Stack.Screen options={Platform.isTV ? { ...opts, headerShown: false } : opts} />
      <Tabbed tabs={chrome.tabs} accent={accent} show={!!a.runtime && !shut} bar={Platform.isTV && !shut ? <TvBar title={a.header.title}>{opts.headerRight()}</TvBar> : null}>
          <AppPage contentContainerStyle={a.runtime ? wide : undefined} keyboardShouldPersistTaps="handled">
            {demo === id && a.runtime && trackFor(id) ? <View style={{ minHeight: 560, flex: 1 }}><Replay pkg={a.runtime.pkg} track={trackFor(id)!} onDone={endDemo} /></View>
              : a.runtime ? <UnderLock cover={cover}><SysApp id="appframe" params={{ ...frame, part: "bar", ...a.pick }} refresh={a.tick + st.n} /><Hoist.Provider value={on && !shut}><AppView key={a.gen} runtime={a.runtime} /></Hoist.Provider>{empty ? <SysApp id="appframe" params={{ ...frame, part: "foot" }} refresh={a.tick + st.n} /> : null}</UnderLock>
              : a.shut ? <LockedApp id={id} />
              : a.gate ? <View style={{ padding: theme.space(5) }}><SysApp id="appframe" params={{ id, part: "gate", gate: a.gate }} /></View>
              : <View style={{ padding: theme.space(5) }}><SysApp id="consent" params={{ id }} /></View>}
          </AppPage>
      </Tabbed>
      <LockCover id={id} cover={on ? cover : ""} />
      <AskFirst id={id} />
    </View>
  );
}
