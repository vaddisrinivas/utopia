// Settings on a wide window (a tablet's or a desktop's): the groups in a column on the left, like System Settings, and the open group or section on the right.
// A phone draws no column: its group list is the landing page itself. Every Settings page sits in this frame, so the column stays while you go deeper.
import { router } from "expo-router";
import type { ReactNode } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { glyph } from "../../renderer/glyph";
import { theme } from "../../renderer/theme";
import { Row } from "../../renderer/ui";
import { settingsGroups } from "../sys/sections";

const SPLIT = 1000; // the sidebar of Utopia (232) takes its share first: the column needs the rest of the window to leave the page a phone-sized width
export const useSplit = () => useWindowDimensions().width >= SPLIT;

/** `group` is the group to light up (the open page's own). */
export function SettingsFrame({ group, children }: { group: string; children: ReactNode }) {
  const split = useSplit(), c = theme.color, s = theme.space;
  if (!split) return <>{children}</>;
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <ScrollView role="navigation" style={{ flexGrow: 0, width: 260, borderRightWidth: 1, borderColor: c.border }} contentContainerStyle={{ padding: s(2), gap: s(0.5) }}>
        {settingsGroups().map((g) => (
          <Row key={g.id} on={g.id === group} onPress={() => g.id !== group && router.push(g.to as never)} accessibilityLabel={g.title} left={glyph(g.icon, theme.icon.lg, g.id === group ? c.text : c.muted)} title={g.title} />
        ))}
      </ScrollView>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}
