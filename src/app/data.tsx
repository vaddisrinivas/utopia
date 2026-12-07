import { Stack } from "expo-router";
import { useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Icon, Muted, page } from "../renderer/ui";
import { library } from "../utopia/device";

const c = theme.color;

/** Where your data flows: what each app shares, what it reads from others, and whether workflows may use it. */
export default function Data() {
  const [, redraw] = useState(0);
  const apps = library.all();
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "Your data" }} />
      <Muted>Apps keep their data to themselves. They read another app's data only if that app shares it and you allowed it when opening them. Workflows move new items between apps you switch on here.</Muted>
      {apps.map((a) => {
        const u = a.utopia, on = library.flows(u.id);
        return (
          <View key={u.id} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <Icon icon={u.icon} color={u.color} size={40} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.text, fontWeight: "600" }}>{a.name}</Text>
              {u.shares?.length ? <Muted>Shares: {u.shares.join(", ")}</Muted> : null}
              {u.uses?.length ? <Muted>Reads: {u.uses.map((x) => x.replace("/", " › ")).join(", ")}</Muted> : null}
            </View>
            <Switch value={on} onValueChange={(v) => (library.setFlows(u.id, v), redraw((n) => n + 1))} accessibilityLabel={`Workflows can use ${a.name}`} trackColor={{ true: c.accent, false: c.border }} thumbColor="#fff" />
          </View>
        );
      })}
    </ScrollView>
  );
}
