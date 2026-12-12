import { router, Stack } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Card, Empty, Field, page, Row } from "../../renderer/ui";
import { sections, byCategory, search } from "../../shell/settings";
import { matches } from "../../shell/settings/catalog";
import { AppIcon } from "../../shell/AppIcon";
import { library } from "../../utopia/device";
import { t, track } from "../../shell/strings";
import { nm, w, word } from "../../shell/strings/localize";

const { color: c, size: ts, space: sp } = theme;

/**
 * Settings landing: a search box over short rows, grouped by category. Each row (icon, title, one line of what's inside) opens its
 * section on its own page, /settings/<id> (or its own screen, `href`), so the landing stays one screen long. Section bodies live in src/shell/settings.
 */
export default function Settings() {
  const [q, setQ] = useState("");
  const groups = byCategory(search(sections(), q)), apps = q.trim() ? library.all().filter((a) => matches({ title: nm(a), keywords: a.utopia.id }, q)) : []; // an app by name opens its own settings page (ADR 0029)
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t("settings.title") }} />
      <ScrollView contentContainerStyle={[page, { paddingBottom: theme.space(20) }]} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", alignItems: "center", gap: sp(2) }}>
          <View style={{ flex: 1 }}><Field value={q} onChangeText={setQ} placeholder={t("settings.search")} accessibilityLabel={t("settings.search")} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" /></View>
        </View>
        {groups.length === 0 && apps.length === 0 ? (
          <Empty icon="search-off" title={t("settings.none", { q })} />
        ) : (
          [...groups.map((g) => (
            <View key={g.id} style={{ gap: sp(2) }}>
              <Text accessibilityRole="header" style={{ color: c.muted, fontSize: ts.sm, fontWeight: "700", letterSpacing: track(0.5), textTransform: "uppercase", marginTop: sp(2) }}>{t(g.title)}</Text>
              <Card>
                {g.items.map((e, i) => (
                  <Row
                    key={e.id}
                    line={i < g.items.length - 1}
                    left={glyph(e.icon, 22, c.accent)}
                    title={word(e.title)}
                    sub={word(e.summary)}
                    right={glyph("chevron-right", 20, c.muted)}
                    onPress={() => router.push((e.href ?? `/settings/${e.id}`) as never)}
                  />
                ))}
              </Card>
            </View>
          )), apps.length ? (
            <View key="apps" style={{ gap: sp(2) }}>
              <Text accessibilityRole="header" style={{ color: c.muted, fontSize: ts.sm, fontWeight: "700", letterSpacing: track(0.5), textTransform: "uppercase", marginTop: sp(2) }}>{t("cat.apps")}</Text>
              <Card>
                {apps.map((a, i) => <Row key={a.utopia.id} line={i < apps.length - 1} left={<AppIcon app={a} size={28} />} title={nm(a)} sub={w("App settings")} right={glyph("chevron-right", 20, c.muted)} onPress={() => router.push(`/app/${a.utopia.id}/settings` as never)} />)}
              </Card>
            </View>
          ) : null]
        )}
      </ScrollView>
    </View>
  );
}
