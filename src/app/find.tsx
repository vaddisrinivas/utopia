import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Field, Icon, Muted, Row, page } from "../renderer/ui";
import { installed } from "../utopia/home";
import { buildIndex, groupByApp, osItems, searchIndex } from "../utopia/search";
import { publishOSIndex } from "../shell/osSearch";

const c = theme.color, t = theme.size;

/** Search inside every app: one index over the list items of apps you allowed, results grouped by app; a tap opens the item. */
export default function Find() {
  const said = useLocalSearchParams<{ q?: string }>().q ?? ""; // Siri's search (plugins/voice) opens find?q=…
  const [q, setQ] = useState(said), [dq, setDq] = useState(said);
  const apps = installed();
  // Built once per visit (and offered to the OS); the index is small and rebuilding on each keystroke isn't worth it.
  const index = useMemo(() => buildIndex(apps), [apps]);
  useFocusEffect(useCallback(() => void publishOSIndex(osItems(index)).catch(() => undefined), [index]));
  useEffect(() => { const id = setTimeout(() => setDq(q), 150); return () => clearTimeout(id); }, [q]); // typing stays smooth
  const groups = useMemo(() => groupByApp(searchIndex(index, dq), apps), [index, dq, apps]);
  const empty = index.length === 0;
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Search your apps" }} />
      <Field value={q} onChangeText={setQ} autoFocus placeholder="Search inside all your apps" returnKeyType="search" />
      {empty && <Muted>Open an app and allow it, then what you add there turns up here.</Muted>}
      {!empty && !dq.trim() && <Muted>Find anything across your apps — tasks, notes, places — in one place.</Muted>}
      {!!dq.trim() && !groups.length && <Muted>Nothing matches “{dq.trim()}”.</Muted>}
      {groups.map(({ app, items }) => (
        <View key={app.utopia.id} style={{ gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16, marginBottom: 2 }}>
            <Icon icon={app.utopia.icon} color={app.utopia.color} size={22} />
            <Text style={{ color: c.muted, fontSize: t.sm, fontWeight: "600", flex: 1 }}>{app.name}</Text>
            <Text style={{ color: c.muted, fontSize: t.xs }}>{items.length}</Text>
          </View>
          {items.map((it) => (
            <Row
              key={`${it.key}/${it.id}`}
              left={glyph("radio-button-unchecked", 16, c.muted)}
              title={it.title}
              sub={it.fields.length ? `${it.typeLabel ? `${it.typeLabel} · ` : ""}${it.fields.slice(0, 3).map((f) => `${f.label}: ${f.value}`).join(" · ")}` : it.typeLabel}
              onPress={() => router.push({ pathname: "/app/[id]", params: { id: it.appId, item: it.id } })}
            />
          ))}
        </View>
      ))}
    </ScrollView>
  );
}
