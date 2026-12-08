import type { ReactNode, Ref } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { theme } from "../../renderer/theme";
import { Card, Icon } from "../../renderer/ui";
import type { Listing } from "../../utopia/device";
import type { Pack } from "../../utopia/pack";

const { color: c, size: t, round: r, space: s } = theme;

/** A filter chip with its count: one choice of several (a radio), `on` is the one chosen. */
export const Chip = ({ label, count, on, onPress }: { label: string; count: number; on: boolean; onPress: () => void }) => (
  <Pressable role="radio" aria-checked={on} accessibilityLabel={`${label}, ${count} apps`} onPress={onPress}
    style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: s(1), paddingVertical: s(2), paddingHorizontal: s(3), borderRadius: r.pill, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? c.accent : "transparent", opacity: pressed ? 0.7 : count ? 1 : 0.5 })}>
    <Text style={{ color: on ? c.accentText : c.text, fontSize: t.sm, fontWeight: "600" }}>{label}</Text>
    <Text style={{ color: on ? c.accentText : c.muted, fontSize: t.xs }}>{count}</Text>
  </Pressable>
);

/** A row of things that scrolls sideways on a phone and wraps on a wider screen. */
export const Strip = ({ wrap, ref, children }: { wrap: boolean; ref?: Ref<ScrollViewInstance>; children: ReactNode }) =>
  wrap ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>{children}</View>
    : <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: s(2) }}>{children}</ScrollView>;

/** An app on a shelf: icon, name, two lines of what it does, and what a tap does (Get, Open or Update). */
export const AppCard = ({ p, label, width, onPress }: { p: Listing; label: string; width: number; onPress: () => void }) => (
  <Pressable role="button" accessibilityLabel={`${p.name}: ${label}`} onPress={onPress} style={({ pressed }) => ({ width, opacity: pressed ? 0.7 : 1 })}>
    <Card style={{ padding: s(3), gap: s(2), flex: 1 }}>
      <Icon icon={p.utopia.icon} color={p.utopia.color} size={40} />
      <Text numberOfLines={1} style={{ color: c.text, fontSize: t.md, fontWeight: "600" }}>{p.name}</Text>
      <Text numberOfLines={2} style={{ color: c.muted, fontSize: t.sm, lineHeight: 19, minHeight: 38 }}>{p.description}</Text>
      <Text style={{ color: label === "Open" ? c.muted : c.accent, fontSize: t.sm, fontWeight: "600" }}>{label}</Text>
    </Card>
  </Pressable>
);

/** A pack on its shelf: like an app's card, saying how many apps it holds. A tap shows what's in it before anything is got. */
export const PackCard = ({ k, width, onPress }: { k: Pack; width: number; onPress: () => void }) => (
  <Pressable role="button" accessibilityLabel={`${k.name} pack: ${k.apps.length} apps`} onPress={onPress} style={({ pressed }) => ({ width, opacity: pressed ? 0.7 : 1 })}>
    <Card style={{ padding: s(3), gap: s(2), flex: 1 }}>
      <Icon icon={k.icon} size={40} />
      <Text numberOfLines={1} style={{ color: c.text, fontSize: t.md, fontWeight: "600" }}>{k.name}</Text>
      <Text numberOfLines={2} style={{ color: c.muted, fontSize: t.sm, lineHeight: 19, minHeight: 38 }}>{k.description}</Text>
      <Text style={{ color: c.accent, fontSize: t.sm, fontWeight: "600" }}>{`${k.apps.length} apps`}</Text>
    </Card>
  </Pressable>
);
