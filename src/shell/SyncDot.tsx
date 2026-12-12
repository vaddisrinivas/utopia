import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { library } from "../utopia/device";
import { w } from "./strings/localize";
import { STATE } from "./sys/sync";

const { color: c, size: ts, space: s } = theme;
/** Where this data is now (utopia/syncStatus.ts): re-read when a sync lands, when sync is on every 15 s, and on a first look. Free of cost when sync is off and nothing changed. */
function useSyncState(id?: string) {
  const [st, set] = useState(() => library.dataState(id));
  useEffect(() => {
    const read = () => set(library.dataState(id));
    read();
    const off = library.onSynced(read), t = setInterval(read, 15_000);
    return () => (off(), clearInterval(t));
  }, [id]);
  return st;
}

/** A small pill: what state this app's data (or all of it) is in, with words as well as the symbol. Tap for the Sync screen; a conflict goes to the Conflicts screen. `quiet` (inside an app) shows it only when something needs you, a conflict; the app's menu always has Sync. */
export function SyncDot({ id, quiet }: { id?: string; quiet?: boolean }) {
  const st = useSyncState(id), tone = st.state === "uploaded" ? c.good : st.state === "device" ? c.muted : st.state === "waiting" ? c.warn : c.danger;
  const label = `${STATE[st.state].label()}${st.pending ? ` · ${st.pending}` : ""}`;
  if (quiet && st.state !== "conflicted") return null;
  return (
    <Pressable role="button" onPress={() => router.push((st.state === "conflicted" ? "/conflicts" : "/settings/sync") as never)} accessibilityLabel={w("Sync: {state}", { state: label })} hitSlop={s(2)} style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: s(1), paddingVertical: s(0.5), minHeight: 24 }}>
      {glyph(STATE[st.state].icon, 16, tone)}
      <Text numberOfLines={1} style={{ color: tone, fontSize: ts.sm }}>{label}</Text>
    </Pressable>
  );
}
