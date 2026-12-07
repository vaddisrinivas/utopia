import { Image } from "expo-image";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Field, Icon, Muted, page } from "../renderer/ui";
import { library } from "../utopia/device";
import { drop, dropTargets, type Shared } from "../utopia/home";

const c = theme.color;

/** Shared from another app's Share menu (or /share?text=…&url=… on the web): pick which app keeps it. */
export default function Share() {
  const p = useLocalSearchParams<Record<keyof Shared, string>>();
  const s: Shared = { text: p.text || undefined, url: p.url || undefined, file: p.file || undefined, name: p.name || undefined };
  const [q, setQ] = useState("");
  const use = library.usage();
  const targets = useMemo(() => dropTargets(library.all()).sort((a, b) => (use[b.app.utopia.id]?.at ?? 0) - (use[a.app.utopia.id]?.at ?? 0)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = targets.filter((t) => `${t.app.name} ${t.key}`.toLowerCase().includes(q.trim().toLowerCase()));
  const save = (t: (typeof targets)[number]) => {
    drop(t.app, t.key, s);
    library.note({ app: t.app.utopia.id, title: `Saved to ${t.app.name}`, body: s.name || s.text || s.url || "a file" });
    router.replace({ pathname: "/app/[id]", params: { id: t.app.utopia.id } });
  };
  const image = s.file && /\.(png|jpe?g|gif|webp|heic)$/i.test(s.file);

  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Save to…" }} />
      <View style={{ backgroundColor: c.surface, borderRadius: 18, padding: 14, gap: 8, borderWidth: 1, borderColor: c.border }}>
        {image && <Image source={{ uri: s.file }} style={{ width: "100%", height: 180, borderRadius: 12 }} contentFit="cover" />}
        {s.name ? <Text style={{ color: c.text, fontWeight: "700", fontSize: 16 }}>{s.name}</Text> : null}
        {s.text ? <Text numberOfLines={6} style={{ color: c.text }}>{s.text}</Text> : null}
        {s.url && s.url !== s.text ? <Text numberOfLines={1} style={{ color: c.accent }}>{s.url}</Text> : null}
        {s.file && !image ? <Muted>📎 {s.file.split("/").pop()}</Muted> : null}
        {!s.text && !s.url && !s.file ? <Muted>Nothing was shared.</Muted> : null}
      </View>
      <Field value={q} onChangeText={setQ} placeholder="Which app?" />
      {shown.map((t) => (
        <Pressable key={`${t.app.utopia.id}/${t.key}`} onPress={() => save(t)} accessibilityLabel={`Save to ${t.app.name} ${t.key}`} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Icon icon={t.app.utopia.icon} color={t.app.utopia.color} size={42} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontWeight: "600" }}>{t.app.name}</Text>
            <Muted>{t.key} · {t.n} item{t.n === 1 ? "" : "s"}</Muted>
          </View>
          {glyph("add-circle-outline", 24, c.accent)}
        </Pressable>
      ))}
      {!shown.length && <Muted>No app has a list to keep this in yet.</Muted>}
    </ScrollView>
  );
}
