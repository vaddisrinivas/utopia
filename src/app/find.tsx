import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { Field, page } from "../renderer/ui";
import { SysApp } from "../shell/sys";

import { w } from "../shell/strings/localize";
/** Search inside every app (system app `find`). The field stays here: results follow each keystroke, and /$sys is read again only on new params. */
export default function Find() {
  const [q, setQ] = useState(useLocalSearchParams<{ q?: string }>().q ?? ""), [dq, setDq] = useState(q);
  useEffect(() => { const id = setTimeout(() => setDq(q), 150); return () => clearTimeout(id); }, [q]); // typing stays smooth
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: w("Search your apps") }} />
      <Field value={q} onChangeText={setQ} autoFocus placeholder={w("Search inside all your apps")} returnKeyType="search" />
      <SysApp id="find" params={{ q: dq }} />
    </ScrollView>
  );
}
