import { router, Stack, useLocalSearchParams } from "expo-router";
import { useReducer } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { theme } from "../../renderer/theme";
import { Empty, page, useToast } from "../../renderer/ui";
import { HELP } from "../../shell/docs/help";
import { docHref } from "../../shell/docs/links";
import { SECTIONS } from "../../shell/settings";
import { t } from "../../shell/strings";

const { color: c, size: ts } = theme;

/** One Settings section on its own page, with a link to the Help page that explains it. */
export default function SettingsSection() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [toast, say] = useToast(), [, changed] = useReducer((n: number) => n + 1, 0);
  const e = SECTIONS.find((s) => s.id === id);
  if (!e) return <Empty icon="search-off" title={t("settings.none", { q: String(id) })} />;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: e.title }} />
      <ScrollView contentContainerStyle={[page, { paddingBottom: theme.space(20) }]} keyboardShouldPersistTaps="handled">
        <e.Component say={say} changed={changed} />
        {e.id !== "help" && HELP[e.id] ? (
          <Pressable onPress={() => router.push(docHref(HELP[e.id]) as never)} accessibilityRole="link" accessibilityLabel={`Learn more about ${e.title}`} hitSlop={8} style={{ alignSelf: "flex-end" }}>
            <Text style={{ color: c.accent, fontSize: ts.sm }}>Learn more</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      {toast}
    </View>
  );
}
