import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { AppView } from "../renderer/AppView";
import { theme } from "../renderer/theme";
import { Banner, Btn, Empty, Field, H, Muted, page, Row } from "../renderer/ui";
import { WHY, review } from "../utopia/aiedit";
import { changes } from "../utopia/about";
import { generate, Talk } from "../utopia/ai";
import { Chatbot } from "../shell/create/Chatbot";
import { Templates } from "../shell/create/Templates";
import { take } from "../shell/incoming";
import { library } from "../utopia/device";
import type { UtopiaPackage } from "../utopia/package";
import { AppRuntime } from "../utopia/runtime";

import { w } from "../shell/strings/localize";
const { color: c, size: t, round: r } = theme;
const ideas = () => [w("A habit tracker with streaks and a heatmap"), w("Split trip costs with friends"), w("A recipe box with photos and a shopping list"), w("Plant watering reminders"), w("A reading log with a yearly goal ring")];

/** Make an app by talking: every message builds or refines the draft, shown live; install when it's right. `?base=id` remixes an installed app. */
export default function Create() {
  const params = useLocalSearchParams<{ d?: string; base?: string; fix?: string }>();
  const [draft, setDraft] = useState<UtopiaPackage | undefined>(() => (params.base ? library.get(params.base) ?? undefined : undefined));
  const [said, setSaid] = useState<string[]>([]);
  const [text, setText] = useState(params.d ?? (params.fix ? `Fix these problems, changing as little as possible:\n${params.fix}` : ""));
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [talk, setTalk] = useState<Talk | null>(null); // the model asked or offered something instead of building: the next message answers it
  const [diff, setDiff] = useState<string[]>([]); // what the last edit removed or added, in words
  const [chat, setChat] = useState(false); // the no-key path: any chatbot
  const [blank, setBlank] = useState(!!(params.d || params.base || params.fix)); // else the first thing offered is a template
  const preview = useMemo(() => draft && new AppRuntime(draft, undefined, { save: () => undefined, toast: setError }), [draft]);

  const was = useMemo(() => (params.base ? library.get(params.base) ?? undefined : undefined), [params.base]); // the working app an edit would replace
  const before = useMemo(() => was && new AppRuntime(was, library.data(was.utopia.id), { save: () => undefined, toast: () => undefined }), [was]); // live, beside the new one, never saving
  const look = useMemo(() => (draft ? review(draft, was) : undefined), [draft, was]); // problems, changes, new asks
  const install = (pkg = draft!) => {
    if (was) library.keep(was.utopia.id, WHY); // the working version is kept before anything replaces it, even when its rev didn't move
    take({ pkg, why: params.base ? WHY : undefined }, "replace", "push"); // an id you already have asks first; Cancel comes back to the draft
  };
  const ai = library.ai(); // an on-device model builds the guided way (a simple list, log, checklist or counter)
  if (!blank) return <ScrollView contentContainerStyle={[page, { paddingBottom: 60 }]}><Stack.Screen options={{ title: w("Create") }} /><Templates onBlank={() => setBlank(true)} /></ScrollView>;
  if (!ai || chat)
    return (
      <ScrollView contentContainerStyle={[page, { paddingBottom: 60 }, !chat && { flex: 1, justifyContent: "center" }]}>
        <Stack.Screen options={{ title: w("Create") }} />
        {chat ? (
          <>
            <Chatbot base={draft} onInstall={install} />
            {ai ? <Btn label={w("Back to your key")} kind="ghost" onPress={() => setChat(false)} /> : <Btn icon="key" label={w("Add a key instead")} kind="ghost" onPress={() => router.push("/settings/ai" as never)} />}
          </>
        ) : (
          <Empty icon="auto-awesome" title={w("Create an app")} note={w("Use your own AI (a Claude, Gemini, OpenAI or OpenRouter key, or a server like LiteLLM or Ollama; set in Settings), or any chatbot you already use: copy the prompt, paste its reply here.")}>
            <Btn icon="key" label={w("Add a key")} kind="primary" onPress={() => router.push("/settings/ai" as never)} />
            <Btn icon="chat-bubble-outline" label={w("Use any chatbot")} onPress={() => setChat(true)} />
          </Empty>
        )}
      </ScrollView>
    );

  const send = async (msg = text.trim()) => {
    if (!msg || status) return;
    setText("");
    setError("");
    setSaid((s) => [...s, msg]);
    try {
      const asked = talk ? `${said.join("\n")}\n${[talk.say, ...talk.ask].join(" ")}\nAnswer: ${msg}` : msg; // an answer carries the question it answers
      setTalk(null);
      const next = await generate(ai, asked, draft, setStatus);
      setDiff(draft ? changes(draft, next) : []);
      setDraft(next);
    } catch (e) {
      if (e instanceof Talk) setTalk(e);
      else setError((e as Error).message);
    } finally {
      setStatus("");
    }
  };
  return (
    <ScrollView contentContainerStyle={[page, { paddingBottom: 60 }]}>
      <Stack.Screen options={{ title: draft ? w("Making {name}", { name: draft.name }) : w("Create") }} />
      {!said.length && (
        <>
          <H>{draft ? w("What should change in {name}?", { name: draft.name }) : w("What should it do?")}</H>
          <Muted>{w("Describe it, then keep talking to change it. Using {name}.", { name: ai.name })}{ai.small ? " " + w("Simple apps only (a list, log, checklist or counter).") : ""}</Muted>
          {!draft && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(2) }}>{ideas().map((i) => <Btn key={i} label={i} kind="ghost" onPress={() => void send(i)} />)}</View>}
        </>
      )}
      {said.map((m, i) => (
        <Text key={i} style={{ alignSelf: "flex-end", maxWidth: "85%", backgroundColor: c.accent, color: c.accentText, fontSize: t.md, padding: theme.space(3), borderRadius: r.md, overflow: "hidden" }}>{m}</Text>
      ))}
      {status ? <Row><ActivityIndicator color={c.accent} /><Muted>{status}</Muted></Row> : null}
      {error ? <Banner>{error}</Banner> : null}
      {talk && (
        <View style={{ gap: theme.space(2) }}>
          <Text style={{ color: c.text, fontSize: t.md }}>{talk.say}</Text>
          {talk.ask.map((q) => <Text key={q} style={{ color: c.text, fontSize: t.md }}>• {q}</Text>)}
          {talk.options.map((o) => <Btn key={o.name} label={`${o.name}: ${o.tradeoff}`} onPress={() => void send(o.name)} />)}
          {talk.notAFit && <Muted>{w("A plain list or a reminder may be enough.")}</Muted>}
          <Btn label={w("Just build it")} kind="ghost" onPress={() => void send(w("Just build it, with your best guesses."))} />
        </View>
      )}
      {diff.length ? <View accessibilityLabel={w("What changed")}>{diff.map((d) => <Muted key={d}>{d}</Muted>)}</View> : null}
      {look?.asks.length ? <Banner>{w("It now asks for: {list}", { list: look.asks.join(", ") })}</Banner> : null}
      {look?.problems.length ? <Banner>{look.problems[0]}</Banner> : null}
      {preview && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(2) }}>
          {before && <View style={{ flex: 1, minWidth: 280 }}><Muted>{w("Now")}</Muted><View style={{ borderWidth: 1, borderColor: c.border, borderRadius: r.lg, overflow: "hidden", height: 520 }}><AppView key={`was-${was!.utopia.id}`} runtime={before} /></View></View>}
          <View style={{ flex: 1, minWidth: 280 }}>
            {before && <Muted>{w("With your change")}</Muted>}
            <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: r.lg, overflow: "hidden", height: 520 }}>
              <AppView key={draft!.utopia.id + said.length} runtime={preview} />
            </View>
          </View>
        </View>
      )}
      <View style={{ flexDirection: "row", gap: theme.space(2), alignItems: "flex-end" }}>
        <Field style={{ flex: 1, minHeight: 48 }} value={text} onChangeText={setText} multiline placeholder={draft ? w("“add a weekly chart”, “make it green”…") : w("Describe the app")} onSubmitEditing={() => void send()} />
        <Btn icon="arrow-upward" a11y={w("Send")} kind="primary" disabled={!text.trim() || !!status} onPress={() => void send()} />
      </View>
      {draft && !status && <Btn icon="download-done" label={was ? w("Approve these changes to {name}", { name: draft.name }) : w("Install {name}", { name: draft.name })} kind="primary" disabled={!!look?.problems.length} onPress={() => install()} />}
      {!status && <Btn label={w("Use any chatbot instead")} kind="ghost" onPress={() => setChat(true)} />}
    </ScrollView>
  );
}
