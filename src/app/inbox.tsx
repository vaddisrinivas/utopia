import { Stack, router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { Empty, HeadBtn, Icon, Muted, page, Row } from "../renderer/ui";
import { library } from "../utopia/device";

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };

/** One inbox for every app: reminders they set, and what your workflows did. */
export default function Inbox() {
  const [notes, setNotes] = useState(library.inbox());
  useEffect(() => globalThis.localStorage.setItem("utopia:inboxSeen", String(Date.now())), []);
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "Inbox", headerRight: () => (notes.length ? <HeadBtn icon="clear-all" a11y="Clear the inbox" onPress={() => (library.clearInbox(), setNotes([]))} /> : null) }} />
      {!notes.length && <Empty icon="notifications-none" note="Nothing yet. Reminders your apps set and things your workflows do show up here." />}
      {notes.map((n, i) => {
        const app = library.get(n.app);
        return <Row key={i} onPress={() => app && router.push({ pathname: "/app/[id]", params: { id: n.app } })} left={<Icon icon={app?.utopia.icon} color={app?.utopia.color} size={40} />} title={n.title} sub={n.body ?? ""} right={<Muted>{ago(n.at)}</Muted>} />;
      })}
    </ScrollView>
  );
}
