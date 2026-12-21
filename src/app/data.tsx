import { Stack } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "@utopia/core/ui";
import { SysApp } from "../shell/sys";

import { w } from "../shell/strings/localize";
/** Where your data flows, and your workflows' rules, schedules and runs (system app `flows`). */
export default function Data() {
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: w("Your data") }} /><SysApp id="flows" /></ScrollView>;
}
