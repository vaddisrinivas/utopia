import { Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import Controller from "../../games/Controller.dom";
import { liveStun, relay } from "../../games/store";
import { Muted, page } from "../../renderer/ui";
import { theme } from "../../renderer/theme";
import { w } from "../../shell/strings/localize";
import { whoAmI } from "../../utopia/device";
import { parseLive } from "../../utopia/live";

/** /play/<code>: this device as a controller for someone's live game (ADR 0032). `?relay=` is where the host's code was made (a scanned link carries it); else this device's own relay. */
export default function Play() {
  const { code, relay: from } = useLocalSearchParams<{ code: string; relay?: string }>();
  const l = parseLive(`utopia-live:${code}`), where = /^https?:\/\/\S+$/.test(from ?? "") ? from! : relay();
  if (!l || !where) return <View style={page}><Stack.Screen options={{ title: w("Join the game") }} /><Muted>{l ? w("Playing together needs a relay: set up Sync in Settings first") : w("That isn't a live game code")}</Muted></View>;
  return (
    <View style={{ flex: 1, backgroundColor: theme.color.bg }}>
      <Stack.Screen options={{ title: w("Controller"), headerShown: false }} />
      <Controller code={l.code} relay={where} name={whoAmI()} stun={liveStun()} colors={theme.color} dom={{ style: { width: "100%", height: "100%" }, scrollEnabled: false, bounces: false }} />
    </View>
  );
}
