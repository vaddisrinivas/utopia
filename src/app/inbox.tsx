import { Stack } from "expo-router";
import { ScrollView } from "react-native";
import { page } from "../renderer/ui";
import { SysApp } from "../shell/sys";

/** One inbox for every app (system app `inbox`). */
export default function Inbox() {
  return <ScrollView contentContainerStyle={page}><Stack.Screen options={{ title: "Inbox" }} /><SysApp id="inbox" /></ScrollView>;
}
