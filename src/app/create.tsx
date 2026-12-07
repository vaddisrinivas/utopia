import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { AppView } from "../renderer/AppView";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Btn, Field, H, Muted, page } from "../renderer/ui";
import { client, generate, provider } from "../utopia/ai";
import { library } from "../utopia/device";
import type { UtopiaPackage } from "../utopia/package";
import { AppRuntime } from "../utopia/runtime";

const c = theme.color;
const IDEAS = ["A habit tracker with streaks and a heatmap", "Split trip costs with friends", "A recipe box with photos and a shopping list", "Plant watering reminders", "A reading log with a yearly goal ring"];

/** Make an app by talking: every message builds or refines the draft, shown live; install when it's right. `?base=id` remixes an installed app. */
export default function Create() {
  const params = useLocalSearchParams<{ d?: string; base?: string }>();
  const [draft, setDraft] = useState<UtopiaPackage | undefined>(() => (params.base ? library.get(params.base) ?? undefined : undefined));
  const [said, setSaid] = useState<string[]>([]);
  const [text, setText] = useState(params.d ?? "");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const preview = useMemo(() => draft && new AppRuntime(draft, undefined, { save: () => undefined, toast: setError }), [draft]);

  if (!library.key())
    return (
      <View style={[page, { flex: 1, justifyContent: "center", alignItems: "center" }]}>
        <Stack.Screen options={{ title: "Create" }} />
        {glyph("lock-outline", 48, c.muted)}
        <H>Creating apps is locked</H>
        <Muted>It runs on your own AI key: Claude, Gemini, OpenAI or OpenRouter. The key stays on this device.</Muted>
        <Btn icon="key" label="Add a key" kind="primary" onPress={() => router.push("/settings")} />
      </View>
    );

  const send = async (msg = text.trim()) => {
    if (!msg || status) return;
    setText("");
    setError("");
    setSaid((s) => [...s, msg]);
    try {
      setDraft(await generate(client(library.key(), library.model()), msg, draft, setStatus));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus("");
    }
  };
  const install = () => {
    library.install(draft!);
    router.replace({ pathname: "/app/[id]", params: { id: draft!.utopia.id } });
  };

  return (
    <ScrollView contentContainerStyle={[page, { paddingBottom: 60 }]}>
      <Stack.Screen options={{ title: draft ? `Making ${draft.name}` : "Create" }} />
      {!said.length && (
        <>
          <H>{draft ? `What should change in ${draft.name}?` : "What should it do?"}</H>
          <Muted>Describe it, then keep talking to change it. Using {provider(library.key())}.</Muted>
          {!draft && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{IDEAS.map((i) => <Btn key={i} label={i} kind="ghost" onPress={() => void send(i)} />)}</View>}
        </>
      )}
      {said.map((m, i) => (
        <Text key={i} style={{ alignSelf: "flex-end", maxWidth: "85%", backgroundColor: c.accent, color: c.accentText, padding: 10, borderRadius: 14, overflow: "hidden" }}>{m}</Text>
      ))}
      {status ? <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}><ActivityIndicator color={c.accent} /><Muted>{status}</Muted></View> : null}
      {error ? <Muted>⚠️ {error}</Muted> : null}
      {preview && (
        <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 22, overflow: "hidden", height: 520 }}>
          <AppView key={draft!.utopia.id + said.length} runtime={preview} />
        </View>
      )}
      <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
        <Field style={{ flex: 1, minHeight: 48 }} value={text} onChangeText={setText} multiline placeholder={draft ? "“add a weekly chart”, “make it green”…" : "Describe the app"} onSubmitEditing={() => void send()} />
        <Btn icon="arrow-upward" kind="primary" disabled={!text.trim() || !!status} onPress={() => void send()} />
      </View>
      {draft && !status && <Btn icon="download-done" label={`Install ${draft.name}`} kind="primary" onPress={install} />}
    </ScrollView>
  );
}
