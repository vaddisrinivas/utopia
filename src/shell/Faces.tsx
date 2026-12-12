// A shared app shows only the faces of the people in it, under its title; tapping them opens Settings › People (ADR 0029).
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { library } from "../utopia/device";
import { people } from "../utopia/shared";
import { w } from "./strings/localize";

const { color: c, size: ts, space: sp } = theme;
const HUES = [c.accent, c.good, c.warn, c.danger];

export function Faces({ id }: { id: string }) {
  const p = people(library.sharedBase(id), library.shareOf(id));
  if (!p.on) return null;
  return (
    <Pressable role="button" onPress={() => router.push(`/app/${id}/settings?section=people` as never)} accessibilityLabel={w("Shared with {n} people: see who's in", { n: p.count })} hitSlop={sp(2)} style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-start" }}>
      {p.members.slice(0, 5).map((m, i) => {
        const hue = HUES[[...m.name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % HUES.length];
        return (
          <View key={m.id} style={{ width: 28, height: 28, borderRadius: theme.round.pill, marginLeft: i ? -8 : 0, backgroundColor: hue + "33", borderWidth: 2, borderColor: c.bg, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: hue, fontWeight: "700", fontSize: ts.xs }}>{[...m.name][0]?.toUpperCase()}</Text>
          </View>
        );
      })}
    </Pressable>
  );
}
