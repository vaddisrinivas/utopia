import { Stack, router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Btn, HeadBtn, Icon, Muted, page } from "../renderer/ui";
import { library } from "../utopia/device";

const c = theme.color;
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };

/** One inbox for every app: reminders they set, and what your workflows did. */
export default function Inbox() {
  const [notes, setNotes] = useState(library.inbox());
  useEffect(() => globalThis.localStorage.setItem("utopia:inboxSeen", String(Date.now())), []);
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "Inbox", headerRight: () => (notes.length ? <HeadBtn icon="clear-all" onPress={() => (library.clearInbox(), setNotes([]))} /> : null) }} />
      {!notes.length && <Muted>Nothing yet. Reminders your apps set and things your workflows do show up here.</Muted>}
      {notes.map((n, i) => {
        const app = library.get(n.app);
        return (
          <Pressable key={i} onPress={() => app && router.push({ pathname: "/app/[id]", params: { id: n.app } })} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <Icon icon={app?.utopia.icon} color={app?.utopia.color} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: "600" }}>{n.title}</Text>
              {n.body ? <Muted>{n.body}</Muted> : null}
            </View>
            <Muted>{ago(n.at)}</Muted>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
