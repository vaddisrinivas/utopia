import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { onSaveFailed } from "../../packages/sync/storage";

import { w } from "./strings/localize";
const c = theme.color;
const full = (e: unknown) => /quota|full|space/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);

/** A save that failed (a full disk, a full browser quota) says so instead of vanishing. Tap to dismiss. */
export function SaveBanner() {
  const [why, setWhy] = useState(""), top = useSafeAreaInsets().top;
  useEffect(() => onSaveFailed((e) => setWhy(full(e) ? w("storage is full") : String((e as Error)?.message || e))), []);
  if (!why) return <Offline top={top} />;
  return (
    <>
    <Offline top={top} />
    <View style={{ position: "absolute", top: top + 8, left: 12, right: 12, alignItems: "center" }}>
      <Pressable role="alert" accessibilityLabel={w("Couldn't save: {why}. Dismiss", { why })} onPress={() => setWhy("")} style={{ flexDirection: "row", alignItems: "center", gap: 12, maxWidth: 560, paddingHorizontal: 16, paddingVertical: 10, borderRadius: theme.round.md, backgroundColor: c.danger }}>
        <Text style={{ color: c.bg, fontWeight: "600", flexShrink: 1 }}>{w("Couldn't save: {why}", { why })}</Text>
        {glyph("close", 18, c.bg)}
      </Pressable>
    </View>
    </>
  );
}

/** Offline (ADR 0063): a small chip, never a page. Everything keeps working from this device; changes wait here and go when the network is back. */
function Offline({ top }: { top: number }) {
  const [off, setOff] = useState(() => globalThis.navigator?.onLine === false);
  useEffect(() => {
    const on = () => setOff(false), out = () => setOff(true);
    globalThis.addEventListener?.("online", on);
    globalThis.addEventListener?.("offline", out);
    return () => (globalThis.removeEventListener?.("online", on), globalThis.removeEventListener?.("offline", out));
  }, []);
  if (!off) return null;
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: top + 6, left: 0, right: 0, alignItems: "center" }}>
      <View role="status" aria-label={w("Offline: your changes are saved here and sync when you are back online")} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: theme.round.pill, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border }}>
        {glyph("cloud-off-outline", 14, c.muted)}
        <Text style={{ color: c.muted, fontSize: theme.font.caption, fontWeight: "600" }}>{w("Offline")}</Text>
      </View>
    </View>
  );
}
