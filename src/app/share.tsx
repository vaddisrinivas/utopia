import { Image } from "expo-image";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Platform, ScrollView, Text } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Card, Empty, Field, Icon, Muted, page, Row } from "../renderer/ui";
import { take } from "../shell/incoming";
import { library, readPackage } from "../utopia/device";
import { drop, dropTargets, isAppFile, type Shared } from "../utopia/home";

import { w } from "../shell/strings/localize";
const { color: c, size } = theme;

/** Shared from another app's Share menu (or /share?text=…&url=… on the web): pick which app keeps it. An app file goes to install instead. */
export default function Share() {
  const p = useLocalSearchParams<Record<keyof Shared, string>>();
  const s: Shared = { text: p.text || undefined, url: p.url || undefined, file: p.file || undefined, name: p.name || undefined };
  const [q, setQ] = useState("");
  const [bad, setBad] = useState("");
  useEffect(() => {
    if (isAppFile(s)) readPackage(s.file!).then((pkg) => take({ pkg }, "replace"), (e: Error) => setBad(`Not a Utopia app: ${e.message.split("\n")[0]}`));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const use = library.usage();
  const targets = useMemo(() => dropTargets(library.all(), s, (id) => use[id]?.at ?? 0), []); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = targets.filter((t) => `${t.app.name} ${t.key}`.toLowerCase().includes(q.trim().toLowerCase()));
  const save = (t: (typeof targets)[number]) => {
    drop(t.app, t.key, s);
    library.note({ app: t.app.utopia.id, title: w("Saved to {name}", { name: t.app.name }), body: s.name || s.text || s.url || w("a file") });
    router.replace({ pathname: "/app/[id]", params: { id: t.app.utopia.id } });
  };
  const image = s.file && /\.(png|jpe?g|gif|webp|heic)$/i.test(s.file);
  if (isAppFile(s) && !bad) return <Muted>{w("Opening…")}</Muted>;

  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: w("Save to…") }} />
      <Card>
        {image && <Image source={{ uri: s.file }} style={{ width: "100%", height: 180, borderRadius: theme.round.md }} contentFit="cover" />}
        {s.name ? <Text style={{ color: c.text, fontWeight: "700", fontSize: size.lg }}>{s.name}</Text> : null}
        {s.text ? <Text numberOfLines={6} style={{ color: c.text, fontSize: size.md }}>{s.text}</Text> : null}
        {s.url && s.url !== s.text ? <Text numberOfLines={1} style={{ color: c.accent, fontSize: size.md }}>{s.url}</Text> : null}
        {s.file && !image ? <Row>{glyph("attach-file", 16, c.muted)}<Muted>{s.file.split("/").pop()}</Muted></Row> : null}
        {!s.text && !s.url && !s.file ? <Muted>{Platform.OS === "web" ? w("Nothing was shared. Install Utopia from Chrome or Edge to share into it from other apps; Safari can't share into web apps.") : w("Nothing was shared.")}</Muted> : null}
        {bad ? <Muted>{bad}</Muted> : null}
      </Card>
      <Field value={q} onChangeText={setQ} placeholder={w("Which app?")} />
      {shown.map((t) => (
        <Row key={`${t.app.utopia.id}/${t.key}`} onPress={() => save(t)} accessibilityLabel={w("Save to {name} {key}", { name: t.app.name, key: t.key })} left={<Icon icon={t.app.utopia.icon} color={t.app.utopia.color} size={42} />}
          title={t.app.name} sub={`${t.key} · ${w(t.n === 1 ? "1 item" : "{n} items", { n: t.n })}`} right={glyph("add-circle-outline", 24, c.accent)} />
      ))}
      {!shown.length && <Empty note={w("No app has a list to keep this in yet.")} />}
    </ScrollView>
  );
}
