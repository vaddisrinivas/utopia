import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "../renderer/ui";
import { library } from "../utopia/device";
import { SysApp } from "../shell/sys";

/** `/history?id=…`: an app's kept versions (system app `history`). */
export default function History() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: `${library.get(id)?.name ?? id} history` }} /><SysApp id="history" params={{ id }} /></ScrollView>;
}
