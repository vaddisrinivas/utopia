import { router, Stack, useLocalSearchParams } from "expo-router";
import { useReducer } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { theme } from "../../renderer/theme";
import { Empty, page, useToast } from "../../renderer/ui";
import { HELP } from "../../shell/docs/help";
import { docHref } from "../../shell/docs/links";
import { SECTIONS } from "../../shell/settings";
import { SettingsFrame } from "../../shell/settings/Frame";
import { hidden } from "../../../packages/device/bundle";
import { t, type StringKey } from "../../shell/strings";
import { en } from "../../shell/strings/en";
import { word } from "../../shell/strings/localize";

import { w } from "../../shell/strings/localize";
const { color: c, size: ts } = theme;

/** A section's title in the chosen language where it has the same one (`diagnostics` is `diag.title`). */
const title = (id: string, fallback: string) => { const k = `${id === "diagnostics" ? "diag" : id}.title`; return (en as Record<string, unknown>)[k] === fallback ? t(k as StringKey) : word(fallback); };

/** One Settings section on its own page, with a link to the Help page that explains it. */
export default function SettingsSection() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [toast, say] = useToast(), [, changed] = useReducer((n: number) => n + 1, 0);
  const e = SECTIONS.find((s) => s.id === id && !hidden(`settings/${s.id}`));
  if (!e) return <><Stack.Screen options={{ title: w("Settings") }} /><Empty icon="magnify-close" title={t("settings.none", { q: String(id) })} /></>; // not the route's own name, settings/[id]
  return (
    <SettingsFrame group={e.category}>
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: title(e.id, e.title) }} />
      <ScrollView contentContainerStyle={[page, { alignSelf: "flex-start", paddingBottom: theme.space(20) }]} keyboardShouldPersistTaps="handled">
        <e.Component say={say} changed={changed} />
        {e.id !== "help" && HELP[e.id] ? (
          <Pressable onPress={() => router.push(docHref(HELP[e.id]) as never)} accessibilityRole="link" accessibilityLabel={w("Learn more about {title}", { title: title(e.id, e.title) })} hitSlop={8} style={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center" }}>
            <Text style={{ color: c.accent, fontSize: ts.sm }}>{w("Learn more")}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      {toast}
    </View>
    </SettingsFrame>
  );
}
