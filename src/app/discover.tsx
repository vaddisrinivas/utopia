import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { AppPage } from "../renderer/AppView";
import { page } from "../renderer/ui";
import { SysApp } from "../shell/sys";
import { opening, stale } from "../shell/sys/discover";

import { w } from "../shell/strings/localize";
/** Discover, a system app (apps/system/discover.utopia.json) on the app screen's scroller, so its long list renders only what's near. */
export default function Discover() {
  const { q, cat } = useLocalSearchParams<{ q?: string; cat?: string }>();
  opening(String(q ?? ""), String(cat ?? ""));
  const [k, setK] = useState(0);
  useFocusEffect(useCallback(() => void (stale() && setK((x) => x + 1)), [])); // an app got or removed elsewhere: rows say Get, Open or Update afresh; search and category stay
  return (
    <>
      <Stack.Screen options={{ title: w("Discover") }} />
      <AppPage contentContainerStyle={[page, { paddingBottom: 60 }]} keyboardShouldPersistTaps="handled">
        <SysApp id="discover" refresh={k} />
      </AppPage>
    </>
  );
}
