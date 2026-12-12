import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "../renderer/ui";
import { library } from "../utopia/device";
import { SysApp } from "../shell/sys";

import { w } from "../shell/strings/localize";
/** `/history?id=…`: an app's kept versions (system app `history`). */
export default function History() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: w("{p1} history", { p1: library.get(id)?.name ?? id }) }} /><SysApp id="history" params={{ id }} /></ScrollView>;
}
