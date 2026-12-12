import { Stack } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "../renderer/ui";
import { SysApp } from "../shell/sys";

import { w } from "../shell/strings/localize";
/** One inbox for every app (system app `inbox`). */
export default function Inbox() {
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: w("Inbox") }} /><SysApp id="inbox" /></ScrollView>;
}
