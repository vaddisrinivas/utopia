import { Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { AppPage } from "../../renderer/AppView";
import Controller from "../../games/Controller.dom";
import { liveStun } from "../../games/store";
import { theme } from "../../renderer/theme";
import { SysApp } from "../../shell/sys";
import { joining } from "../../shell/sys/play";
import { w } from "../../shell/strings/localize";
import { whoAmI } from "../../../packages/device/device";

/** /play/<code>: this device as a controller for someone's live game (ADR 0032). `?relay=` is where the host's code was made (a scanned link carries it); else this device's own relay. The controller is a frame; why it can't open is a system app. */
export default function Play() {
  const { code, relay } = useLocalSearchParams<{ code: string; relay?: string }>(), j = joining({ code, relay });
  if (typeof j === "string") return <><Stack.Screen options={{ title: w("Join the game") }} /><AppPage><SysApp id="play" params={{ code, relay: relay ?? "" }} /></AppPage></>;
  return (
    <View style={{ flex: 1, backgroundColor: theme.color.bg }}>
      <Stack.Screen options={{ title: w("Controller"), headerShown: false }} />
      <Controller code={j.code} relay={j.relay} name={whoAmI()} stun={liveStun()} colors={theme.color} dom={{ style: { width: "100%", height: "100%" }, scrollEnabled: false, bounces: false }} />
    </View>
  );
}
