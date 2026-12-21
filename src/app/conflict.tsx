import { Stack, useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "@utopia/core/ui";
import { SysApp } from "../shell/sys";
import { w } from "../shell/strings/localize";

/** `/conflict?id=…`: two versions of one record, compared (system app `conflict`). */
export default function Conflict() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: w("Compare versions") }} /><SysApp id="conflict" params={{ id }} /></ScrollView>;
}
