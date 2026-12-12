import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { onSaveFailed } from "../utopia/storage";

import { w } from "./strings/localize";
const c = theme.color;
const full = (e: unknown) => /quota|full|space/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);

/** A save that failed (a full disk, a full browser quota) says so instead of vanishing. Tap to dismiss. */
export function SaveBanner() {
  const [why, setWhy] = useState(""), top = useSafeAreaInsets().top;
  useEffect(() => onSaveFailed((e) => setWhy(full(e) ? w("storage is full") : String((e as Error)?.message || e))), []);
  if (!why) return null;
  return (
    <View style={{ position: "absolute", top: top + 8, left: 12, right: 12, alignItems: "center" }}>
      <Pressable role="alert" accessibilityLabel={w("Couldn't save: {why}. Dismiss", { why })} onPress={() => setWhy("")} style={{ flexDirection: "row", alignItems: "center", gap: 12, maxWidth: 560, paddingHorizontal: 16, paddingVertical: 10, borderRadius: theme.round.md, backgroundColor: c.danger }}>
        <Text style={{ color: c.bg, fontWeight: "600", flexShrink: 1 }}>{w("Couldn't save: {why}", { why })}</Text>
        {glyph("close", 18, c.bg)}
      </Pressable>
    </View>
  );
}
