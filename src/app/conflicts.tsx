import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "@utopia/core/ui";
import { SysApp } from "../shell/sys";
import { w } from "../shell/strings/localize";

/** `/conflicts` or `/conflicts?app=…`: what two devices changed at once (system app `conflicts`). */
export default function Conflicts() {
  const { app } = useLocalSearchParams<{ app?: string }>();
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: w("Conflicts") }} /><SysApp id="conflicts" params={app ? { app } : {}} /></ScrollView>;
}
