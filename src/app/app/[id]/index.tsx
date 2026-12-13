import { Stack, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { AppPage, AppView } from "../../../renderer/AppView";
import { wide } from "../../../renderer/ui";
import { LockedApp } from "../../../shell/LockedApp";
import { SysApp } from "../../../shell/sys";
import { useApp } from "../../../shell/useApp";

/** An app on its own screen: the frame (top bar, ⋯ menu, notes under it) is the `appframe` system app; this mounts the app and the bridge under it (useApp). */
export default function AppScreen() {
  const { id, solo, screen } = useLocalSearchParams<{ id: string; solo?: string; screen?: string }>(); // utopia://app/<id>/<screen> opens that screen of the app
  const a = useApp(id, solo, screen), frame = { id, here: "1", ...a.mode };
  return (
    <View style={{ flex: 1 }}>
      {a.wears && <StatusBar style={a.ink} />}
      <Stack.Screen options={{ ...a.header, headerRight: () => <SysApp id="appframe" params={frame} refresh={a.tick} /> }} />
      <AppPage contentContainerStyle={a.runtime ? wide : undefined} keyboardShouldPersistTaps="handled">
        {a.runtime ? <><SysApp id="appframe" params={{ ...frame, part: "bar", ...a.pick }} refresh={a.tick} /><AppView key={a.gen} runtime={a.runtime} /></>
          : a.shut ? <LockedApp id={id} />
          : a.gate ? <SysApp id="appframe" params={{ id, part: "gate", gate: a.gate }} />
          : <SysApp id="consent" params={{ id }} />}
      </AppPage>
    </View>
  );
}
