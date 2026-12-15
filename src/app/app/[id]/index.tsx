import { Stack, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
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
  const frame = { id, here: "1", ...a.mode }, own = tinted(a.runtime?.pkg.utopia.color), accent = own?.accent ?? theme.color.accent, ink = own?.accentText ?? theme.color.accentText;
  return (
    <View style={{ flex: 1 }}>
      {a.wears && <StatusBar style={a.ink} />}
      <Stack.Screen options={{ ...a.header, headerRight: () => <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 8 }}><HeadPrimary accent={accent} text={ink} /><SysApp id="appframe" params={{ ...frame, extra: JSON.stringify(chrome.extra.map(({ key, label }) => ({ key, label }))) }} refresh={a.tick} /></View> }} />
      <Tabbed tabs={chrome.tabs} accent={accent} show={!!a.runtime}>
          <AppPage contentContainerStyle={a.runtime ? wide : undefined} keyboardShouldPersistTaps="handled">
            {a.runtime ? <><SysApp id="appframe" params={{ ...frame, part: "bar", ...a.pick }} refresh={a.tick} /><Hoist.Provider value><AppView key={a.gen} runtime={a.runtime} /></Hoist.Provider></>
              : a.shut ? <LockedApp id={id} />
              : a.gate ? <SysApp id="appframe" params={{ id, part: "gate", gate: a.gate }} />
              : <SysApp id="consent" params={{ id }} />}
          </AppPage>
      </Tabbed>
    </View>
  );
}
