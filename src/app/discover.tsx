import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Btn, Field, Icon, Muted, page, useToast } from "../renderer/ui";
import { catalog as builtin } from "../utopia/bundled";
import { fromLink, library, pickPackage, receive, type Listing } from "../utopia/device";
import { rev } from "../utopia/sign";

const c = theme.color;

/** Every app you can get: the built-in catalog plus your app sources. A source's newer copy of an installed app is an update. */
export default function Discover() {
  const [q, setQ] = useState(String(useLocalSearchParams<{ q?: string }>().q ?? ""));
  const [shipped, setShipped] = useState<Listing[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [toast, say] = useToast();
  useEffect(() => void builtin().then(setShipped), []);
  const all = useMemo(() => [...new Map([...shipped, ...library.repo()].map((p) => [p.utopia.id, p])).values()], [shipped]);
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all.filter((p) => !s || `${p.name} ${p.description}`.toLowerCase().includes(s));
  }, [q, all]);
  const label = (p: Listing) => { const mine = library.get(p.utopia.id); return !mine ? "Get" : rev(mine) === rev(p) ? "Open" : "Update"; };
  const go = (id: string) => router.push({ pathname: "/app/[id]", params: { id } });
  const open = async (p: Listing) => {
    try {
      if (label(p) !== "Open") library.install(await library.fetchApp(p));
      go(p.utopia.id);
    } catch (e) {
      say((e as Error).message.split("\n")[0]);
    }
  };
  const file = async () => {
    try {
      const p = await pickPackage();
      if (p) await open(p);
    } catch (e) {
      say((e as Error).message.split("\n")[0]);
    }
  };
  const paste = () => {
    try {
      go(receive(fromLink(link ?? "")));
    } catch {
      say("That link isn't a Utopia app");
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: `Discover · ${all.length}` }} />
      <FlatList
        data={found}
        keyExtractor={(p) => p.utopia.id}
        contentContainerStyle={[page, { paddingBottom: 60 }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Field value={q} onChangeText={setQ} placeholder="Search apps" autoFocus={!!q} />
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Btn icon="folder-open" label="Open file" kind="ghost" onPress={file} />
              <Btn icon="link" label="Paste link" kind="ghost" onPress={() => setLink(link === null ? "" : null)} />
              <Btn icon="qr-code-scanner" label="Scan" kind="ghost" onPress={() => router.push("/scan")} />
            </View>
            {link !== null && (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Field style={{ flex: 1 }} value={link} onChangeText={setLink} autoFocus placeholder="https://…/open#…" onSubmitEditing={paste} />
                <Btn label="Open" kind="primary" onPress={paste} />
              </View>
            )}
          </View>
        }
        ListEmptyComponent={<Muted>{shipped.length ? "No apps match." : "Loading…"}</Muted>}
        renderItem={({ item: p }) => (
          <Pressable onPress={() => open(p)} style={{ flexDirection: "row", gap: 12, alignItems: "center" }} accessibilityLabel={`${p.name}: ${label(p)}`}>
            <Icon icon={p.utopia.icon} color={p.utopia.color} size={44} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: "600" }}>{p.name}</Text>
              <Muted>{p.description}</Muted>
            </View>
            <Text style={{ color: label(p) === "Open" ? c.muted : c.accent, fontWeight: "600" }}>{label(p)}</Text>
          </Pressable>
        )}
      />
      {toast}
    </>
  );
}
