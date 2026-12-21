import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "@utopia/core/ui";
import { library } from "../../packages/device/device";
import { SysApp } from "../shell/sys";

import { w } from "../shell/strings/localize";
/** `/history?id=…`: an app's kept versions (system app `history`). */
export default function History() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: id ? w("{p1} history", { p1: library.get(id)?.name ?? id }) : w("History") }} /><SysApp id="history" params={{ id }} /></ScrollView>;
}
