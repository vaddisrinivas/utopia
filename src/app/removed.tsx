import { Stack } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "@utopia/core/ui";
import { SysApp } from "../shell/sys";
import { w } from "../shell/strings/localize";

/** `/removed`: apps removed lately, to bring back (system app `removed`). */
export default function Removed() {
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: w("Recently removed") }} /><SysApp id="removed" /></ScrollView>;
}
