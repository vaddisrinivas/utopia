import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";
import { page } from "../renderer/ui";
import { OneBox } from "../shell/OneBox";

import { w } from "../shell/strings/localize";
/** The one box, full screen: apps, apps to get, what is inside your apps, Ask Utopia and Create. The route stays for links, voice and Shortcuts (`/find?q=`) and for ⌘K. */
export default function Find() {
  const [q, setQ] = useState(useLocalSearchParams<{ q?: string }>().q ?? "");
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: w("Search your apps") }} />
      <OneBox q={q} setQ={setQ} autoFocus />
    </ScrollView>
  );
}
