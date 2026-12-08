import { Stack, router } from "expo-router";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Banner, Btn, Empty, Field, Muted, Sheet, page } from "../renderer/ui";
import { chat } from "../utopia/ai";
import { SaveTo, createRoute } from "../shell/saveAnswer";
import { library, native } from "../utopia/device";

const { color: c, size: t, round: r, space: s } = theme;
type Msg = { role: "user" | "assistant"; content: string };

/** What the assistant knows: every installed app and its data, newest first, capped to stay cheap. */
const context = () => {
  const apps = library.all().map((a) => `## ${a.name} (${a.description})\n${JSON.stringify(library.data(a.utopia.id) ?? {}).slice(0, 6000)}`);
  return `You are Utopia's assistant. The person keeps their life in small apps on this device. Their apps and data (JSON) are below. Answer questions across apps: totals, trends, what's due, connections between apps. Be brief and concrete; use numbers from the data; say when the data doesn't have the answer. Today is ${new Date().toDateString()}.\n\n${apps.join("\n\n").slice(0, 60000)}`;
};

export default function Chat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState("");
  const scroll = useRef<{ scrollToEnd(): void } | null>(null);
  const [saving, setSaving] = useState(-1); // index of the answer being saved as a note
  const key = !!library.ai();

  const send = async (said = text) => {
    const q = said.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next);
    setText("");
    setBusy(true);
    setFailed("");
    try {
      const a = await chat(library.ai()!, next, context());
      setMsgs([...next, { role: "assistant", content: a.trim() }]);
    } catch (e) {
      setFailed((e as Error).message.split("\n")[0]);
    }
    setBusy(false);
    setTimeout(() => scroll.current?.scrollToEnd(), 50);
  };
  const dictate = async () => {
    try {
      const heard = String((await native("dictate", undefined)) ?? "");
      if (heard) void send(heard);
    } catch (e) {
      setText((e as Error).message);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={100}>
      <Stack.Screen options={{ title: "Ask Utopia" }} />
      <ScrollView ref={scroll as never} contentContainerStyle={[page, { paddingBottom: 24 }]} keyboardShouldPersistTaps="handled">
        {!key ? (
          <Empty icon="key" note="Add an AI key to ask questions across your apps.">
            <Btn label="Open Settings" kind="primary" onPress={() => router.push("/settings/ai" as never)} />
          </Empty>
        ) : !msgs.length ? (
          <View style={{ gap: s(2) }}>
            <Muted>Ask about anything in your apps. Tap a reply to hear it.</Muted>
            {["What did I eat today?", "Which habits am I keeping up?", "Summarize my week across apps"].map((x) => (
              <Btn key={x} label={x} kind="ghost" onPress={() => void send(x)} />
            ))}
          </View>
        ) : null}
        {msgs.map((m, i) => (
          <View key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", gap: s(1) }}>
            <Pressable onPress={() => m.role === "assistant" && void native("speak", m.content)} style={{ backgroundColor: m.role === "user" ? c.accent : c.surface, borderRadius: r.lg, padding: s(3) }}>
              <Text style={{ color: m.role === "user" ? c.accentText : c.text, fontSize: t.lg, lineHeight: 22 }}>{m.content}</Text>
            </Pressable>
            {m.role === "assistant" ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
                <Btn small kind="ghost" icon="auto-awesome" label="Make this an app" onPress={() => router.push(createRoute(msgs[i - 1]?.content ?? "", m.content))} />
                <Btn small kind="ghost" icon="note-add" label="Save as a note" onPress={() => setSaving(i)} />
              </View>
            ) : null}
          </View>
        ))}
        {busy ? <Muted>Thinking…</Muted> : null}
        {failed ? <Banner>{failed}</Banner> : null}
      </ScrollView>
      <Sheet open={saving >= 0} onClose={() => setSaving(-1)} panel>
        <SaveTo text={msgs[saving]?.content ?? ""} onDone={() => setSaving(-1)} />
      </Sheet>
      <View style={{ flexDirection: "row", gap: s(2), padding: s(3), borderTopWidth: 1, borderColor: c.border }}>
        <Btn icon="mic" a11y="Dictate" onPress={() => void dictate()} disabled={!key || busy} />
        <Field style={{ flex: 1 }} value={text} onChangeText={setText} placeholder="Ask across your apps…" onSubmitEditing={() => void send()} editable={!!key} accessibilityLabel="Message" />
        <Btn label="Send" kind="primary" onPress={() => void send()} disabled={!key || busy || !text.trim()} />
      </View>
    </KeyboardAvoidingView>
  );
}
