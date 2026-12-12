import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { Muted } from "../renderer/ui";
import { Incoming, heldFor } from "../shell/incoming";
import { fromLink, type Shared } from "../utopia/device";

import { w } from "../shell/strings/localize";
/** `/open#z…`: a shared link carries the whole app (and maybe its data); nothing is fetched from anywhere. `?k=` is one handed over in memory (file, QR, Create). */
export default function Open() {
  const { k } = useLocalSearchParams<{ k?: string }>();
  const [got, setGot] = useState<Shared | undefined>(() => (k ? heldFor(k) : undefined));
  const [error, setError] = useState(k && !got ? "Nothing to open: share it again." : "");
  useEffect(() => {
    if (k) return;
    (async () => {
      const url = Platform.OS === "web" ? globalThis.location.href : (await Linking.getInitialURL()) ?? "";
      try {
        setGot(fromLink(url));
      } catch (e) {
        setError(/^This link/.test((e as Error).message) ? (e as Error).message : w("This link doesn't contain a valid Utopia app."));
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (got) return <Incoming shared={got} />;
  return <Muted>{error || w("Opening…")}</Muted>;
}
