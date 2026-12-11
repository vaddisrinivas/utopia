import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { KEEP_NOTE_KEY, isStandalone, showKeepNote, storageState } from "../../packages/native/persist";
import { introSeen } from "./Intro";

const c = theme.color;

/** Safari tab only, once: the browser may clear Utopia's data after 7 days without a visit. */
export function KeepNote() {
  const [on, setOn] = useState(false), router = useRouter();
  useEffect(() => {
    if (Platform.OS !== "web" || !introSeen()) return; // not over the first-run welcome: next visit
    void storageState().then((s) => setOn(showKeepNote({ web: true, ua: globalThis.navigator?.userAgent ?? "", standalone: isStandalone(), persistent: s.persistent === true, dismissed: !!globalThis.localStorage.getItem(KEEP_NOTE_KEY) })));
  }, []);
  if (!on) return null;
  const done = () => (globalThis.localStorage.setItem(KEEP_NOTE_KEY, "1"), setOn(false));
  return (
    <View style={{ position: "absolute", bottom: 16, left: 12, right: 12, alignItems: "center" }}>
      <View role="alert" accessibilityLabel="Safari may delete your data" style={{ maxWidth: 560, gap: 8, padding: 14, borderRadius: theme.round.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
        <Text style={{ color: c.text, fontWeight: "600" }}>Safari may delete Utopia&apos;s data after 7 days without a visit.</Text>
        <Text style={{ color: c.muted }}>Add Utopia to your Home Screen (Share, then Add to Home Screen), or connect a folder so a copy lives outside the browser.</Text>
        <View style={{ flexDirection: "row", gap: 16 }}>
          <Pressable accessibilityRole="link" accessibilityLabel="Connect a folder" onPress={() => (done(), router.push("/settings" as never))}><Text style={{ color: c.accent, fontWeight: "600" }}>Connect a folder</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={done}><Text style={{ color: c.muted }}>Dismiss</Text></Pressable>
        </View>
      </View>
    </View>
  );
}
