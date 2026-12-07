import { Stack, router } from "expo-router";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Btn, Field, Muted, page } from "../renderer/ui";
import { chat, client } from "../utopia/ai";
import { library, native } from "../utopia/device";

const c = theme.color;
type Msg = { role: "user" | "assistant"; content: string };

/** What the assistant knows: every installed app and its data, newest first, capped to stay cheap. */
const context = () => {
  const apps = library.all().map((a) => `## ${a.name} (${a.description})\n${JSON.stringify(library.data(a.utopia.id) ?? {}).slice(0, 6000)}`);
  return `You are Utopia's assistant. The person keeps their life in small apps on this device. Their apps and data (JSON) are below. Answer questions across apps: totals, trends, what's due, connections between apps. Be brief and concrete; use numbers from the data; say when the data doesn't have the answer. Today is ${new Date().toDateString()}.\n\n${apps.join("\n\n").slice(0, 60000)}`;
};

export default function Chat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const scroll = useRef<{ scrollToEnd(): void } | null>(null);
  const key = library.key();

  const send = async (said = text) => {
    const q = said.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next);
    setText("");
    setBusy(true);
    try {
      const a = await chat(client(key, library.model()), next, context());
      setMsgs([...next, { role: "assistant", content: a.trim() }]);
    } catch (e) {
      setMsgs([...next, { role: "assistant", content: `⚠️ ${(e as Error).message.split("\n")[0]}` }]);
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
          <View style={{ gap: 10 }}>
            <Muted>Add an AI key to ask questions across your apps.</Muted>
            <Btn label="Open Settings" kind="primary" onPress={() => router.push("/settings")} />
          </View>
        ) : !msgs.length ? (
          <View style={{ gap: 8 }}>
            <Muted>Ask about anything in your apps. Tap a reply to hear it.</Muted>
            {["What did I eat today?", "Which habits am I keeping up?", "Summarize my week across apps"].map((s) => (
              <Btn key={s} label={s} kind="ghost" onPress={() => void send(s)} />
            ))}
          </View>
        ) : null}
        {msgs.map((m, i) => (
          <Pressable key={i} onPress={() => m.role === "assistant" && void native("speak", m.content)} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", backgroundColor: m.role === "user" ? c.accent : c.surface, borderRadius: 18, padding: 12 }}>
            <Text style={{ color: m.role === "user" ? c.accentText : c.text, fontSize: 16, lineHeight: 22 }}>{m.content}</Text>
          </Pressable>
        ))}
        {busy ? <Muted>Thinking…</Muted> : null}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8, padding: 12, borderTopWidth: 1, borderColor: c.border }}>
        <Btn icon="mic" onPress={() => void dictate()} disabled={!key || busy} />
        <Field style={{ flex: 1, paddingVertical: 10 }} value={text} onChangeText={setText} placeholder="Ask across your apps…" onSubmitEditing={() => void send()} editable={!!key} accessibilityLabel="Message" />
        <Btn label="Send" kind="primary" onPress={() => void send()} disabled={!key || busy || !text.trim()} />
      </View>
    </KeyboardAvoidingView>
  );
}
