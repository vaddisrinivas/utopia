import { Stack, useFocusEffect } from "expo-router";
import { Image } from "expo-image";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppPage } from "../renderer/AppView";
import { SysApp } from "../shell/sys";
import { w } from "../shell/strings/localize";
import { library } from "../../packages/device/device";
import { homeBackground, onHome } from "../../packages/device/home";
import { onMode } from "../../packages/device/modes";
import { onSolo } from "../../packages/device/solo";
import { afterHome } from "../../packages/runtime/lazyLib";

let first = true;
/** The first time: after Home has drawn and the device is idle, so the network never holds up the first paint (ADR 0063); later visits to Home go at once. */
const later = (go: () => void) => (first ? ((first = false), afterHome(go)) : go());
/** Home, a system app (apps/system/start.utopia.json) on the app screen's scroller. The route adds the wallpaper behind it (the one thing a page of the spec can't paint) and re-reads when the library, a pin, a folder, a mode or the one-app switch changes. */
export default function Home() {
  const { width } = useWindowDimensions(), [k, setK] = useState(0), bump = useCallback(() => setK((x) => x + 1), []), bg = homeBackground();
  useEffect(() => { const off = [onHome(bump), onMode(bump), onSolo(bump)]; return () => off.forEach((f) => f()); }, [bump]);
  useFocusEffect(useCallback(() => {
    bump();
    const go = () => { void library.refresh(); void library.sync().then((ok) => ok && bump()).catch(() => undefined); };
    later(go);
  }, [bump]));
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
      {bg?.image ? <Image source={{ uri: bg.image }} accessibilityIgnoresInvertColors style={StyleSheet.absoluteFill} contentFit="cover" />
        : bg?.color ? <View style={[StyleSheet.absoluteFill, { backgroundColor: bg.color }]} /> : null}
      <Stack.Screen options={{ headerShown: false, title: w("Utopia") }} />
      <AppPage contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled"><SysApp id="start" refresh={k + width} /></AppPage>
    </SafeAreaView>
  );
}
