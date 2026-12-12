import { useChat } from "@ai-sdk/react";
import { DirectChatTransport, getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, type ChatTransport, type UIMessage } from "ai";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { lh } from "./strings";
import { Banner, Btn, Empty, Field, Muted, Sheet, page } from "../renderer/ui";
import { assistant, asking, lastBrain, reversible, type Changed } from "../utopia/agent";
import { addSpend, spendOf, spendText } from "../utopia/spend";
import { cloudAlways, cloudSet, probeDevice } from "../utopia/brain";
import { meter, meterText, type Meter } from "../utopia/freehand";
import { SaveTo, createRoute } from "./saveAnswer";
import { howToFix } from "./failure";
import { library, native } from "../utopia/device";

import { w } from "./strings/localize";
export { assistant }; // voice.ts asks through here, so the AI SDK has one lazy home (this screen's chunk) instead of a shared chunk that loads at start-up
const { color: c, size: t, round: r, space: s } = theme;
/** A fresh assistant per message, so apps installed mid-chat bring their actions; its words pick its tools and its brain. Each answer carries its meter: tokens, cost, time. */
let cloudNow = false; // the Cloud switch: this request goes to your cloud key
let t0 = 0;
const metered = { messageMetadata: ({ part }: { part: { type: string; totalUsage?: object } }) => part.type === "start" ? ((t0 = Date.now()), undefined) : part.type === "finish" ? { meter: meter(part.totalUsage ?? {}, lastBrain?.where === "cloud" ? library.model() || lastBrain.ai.name : "", Date.now() - t0) } : undefined };
const transport: ChatTransport<UIMessage> = { sendMessages: (o) => new DirectChatTransport({ agent: assistant({ messages: o.messages, cloud: cloudNow })!, ...(metered as object) }).sendMessages(o as never), reconnectToStream: async () => null };
const brains = new Map<string, string>(); // answer id → which brain gave it
/** How many of an answer's steps wait for a tap: reviewed together, allowed together. */
const pending = (m: UIMessage) => m.parts.filter((p) => isToolUIPart(p) && p.state === "approval-requested").length;
const said = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();

export default function Chat() {
  const [text, setText] = useState("");
  const scroll = useRef<{ scrollToEnd(): void } | null>(null);
  const [saving, setSaving] = useState(-1); // index of the answer being saved as a note
  const [cloud, setCloud] = useState(cloudNow), [, probed] = useState(false);
  useEffect(() => void probeDevice().then(() => probed(true)), []);
  const key = !!assistant();
  const { messages: msgs, sendMessage, addToolApprovalResponse, status, error } = useChat({ transport, sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: ({ message }) => { const m = (message.metadata as { meter?: Meter } | undefined)?.meter; if (m) addSpend(m); if (lastBrain) brains.set(message.id, lastBrain.label); setTimeout(() => scroll.current?.scrollToEnd(), 50); } });
  const busy = status === "submitted" || status === "streaming";
  const { q } = useLocalSearchParams<{ q?: string }>(), asked = useRef(false); // typed on Home: send it straight away, once
  useEffect(() => { if (q && key && !asked.current) { asked.current = true; void sendMessage({ text: q }); } }, [q, key, sendMessage]);

  const send = async (q = text) => {
    if (!q.trim() || busy) return;
    setText("");
    await sendMessage({ text: q.trim() });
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
      <Stack.Screen options={{ title: w("Ask Utopia"), presentation: "modal" }} /* a sheet over the screen you were on: its form and place stay where they are */ />
      <ScrollView ref={scroll as never} contentContainerStyle={[page, { paddingBottom: 24 }]} keyboardShouldPersistTaps="handled">
        {!key ? (
          <Empty icon="key" note={w("Add an AI key or server to run your apps by chat.")}>
            <Btn label={w("Open Settings")} kind="primary" onPress={() => router.push("/settings/ai" as never)} />
          </Empty>
        ) : !msgs.length ? (
          <View style={{ gap: s(2) }}>
            <Muted>{w("Ask, add, change, install or open anything. Changes can be undone; removals ask first.")}</Muted>
            {[w("What did I eat today?"), w("Add oat milk to my shopping list"), w("Install a habit tracker")].map((x) => (
              <Btn key={x} label={x} kind="ghost" onPress={() => void send(x)} />
            ))}
          </View>
        ) : null}
        {msgs.map((m, i) => (
          <View key={m.id} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", gap: s(1) }}>
            {m.parts.map((p, j) => {
              if (!isToolUIPart(p)) return null;
              const name = getToolName(p).replace(/_/g, " "), out = p.state === "output-available" ? (p.output as Changed | string) : null;
              if (p.state === "approval-requested") return (
                <View key={j} style={{ backgroundColor: c.surface, borderRadius: r.lg, padding: s(3), gap: s(2) }}>
                  <Text style={{ color: c.text, fontSize: t.md }}>{asking(getToolName(p), p.input)}</Text>
                  <Muted>{{ undo: w("You can undo this."), away: w("This can't be undone here."), outside: w("This changes an outside service: undoing it means making a change there.") }[reversible(getToolName(p))]}</Muted>
                  <View style={{ flexDirection: "row", gap: s(2) }}>
                    <Btn small kind="primary" label={w("Allow")} onPress={() => void addToolApprovalResponse({ id: p.approval.id, approved: true })} />
                    <Btn small kind="ghost" label={w("Don't")} onPress={() => void addToolApprovalResponse({ id: p.approval.id, approved: false })} />
                    {pending(m) > 1 ? <Btn small kind="ghost" label={w("Allow all {n}", { n: pending(m) })} onPress={() => m.parts.forEach((x) => isToolUIPart(x) && x.state === "approval-requested" && void addToolApprovalResponse({ id: x.approval.id, approved: true }))} /> : null}
                  </View>
                </View>
              );
              return (
                <View key={j} style={{ flexDirection: "row", alignItems: "center", gap: s(2) }}>
                  <Muted>{p.state === "output-error" ? w("{name} failed", { name }) : p.state === "output-denied" ? w("{name} skipped", { name }) : typeof out === "object" && out ? out.text : w("Used {name}", { name })}</Muted>
                  {typeof out === "object" && out?.undo ? <Btn small kind="ghost" icon="undo" label={w("Undo")} onPress={() => [out.undo ?? []].flat().forEach((u) => library.restore(u.app, u.at))} /> : null}
                </View>
              );
            })}
            {said(m) ? (
              <Pressable onPress={() => m.role === "assistant" && void native("speak", said(m))} style={{ backgroundColor: m.role === "user" ? c.accent : c.surface, borderRadius: r.lg, padding: s(3) }}>
                <Text style={{ color: m.role === "user" ? c.accentText : c.text, fontSize: t.lg, lineHeight: lh(22) }}>{said(m)}</Text>
              </Pressable>
            ) : null}
            {m.role === "assistant" && brains.get(m.id) ? <Muted>{brains.get(m.id)}</Muted> : null}
            {(m.metadata as { meter?: Meter } | undefined)?.meter ? <Muted>{meterText((m.metadata as { meter: Meter }).meter)}</Muted> : null}
            {m.role === "assistant" && said(m) ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
                <Btn small kind="ghost" icon="auto-awesome" label={w("Make this an app")} onPress={() => router.push(createRoute(said(msgs[i - 1]), said(m)))} />
                <Btn small kind="ghost" icon="note-add" label={w("Save as a note")} onPress={() => setSaving(i)} />
              </View>
            ) : null}
          </View>
        ))}
        {busy ? <Muted>{w("Thinking…")}</Muted> : null}
        {msgs.length && spendOf().requests ? <Muted>{w("This month on your key: {text}", { text: spendText(spendOf()) })}</Muted> : null}
        {error ? <Banner>{howToFix(error, true)}</Banner> : null}
      </ScrollView>
      <Sheet open={saving >= 0} onClose={() => setSaving(-1)} panel>
        <SaveTo text={msgs[saving] ? said(msgs[saving]) : ""} onDone={() => setSaving(-1)} />
      </Sheet>
      <View style={{ borderTopWidth: 1, borderColor: c.border }}><View style={{ flexDirection: "row", gap: s(2), padding: s(3), maxWidth: page.maxWidth, width: "100%", alignSelf: "center" }}>{/* lined up with the messages on a wide screen */}
        <Btn icon="mic" a11y={w("Dictate")} onPress={() => void dictate()} disabled={!key || busy} />
        {cloudSet() && !cloudAlways() ? <Btn icon="cloud" a11y={cloud ? "Use this device's AI" : "Use your cloud AI for this"} kind={cloud ? "primary" : "ghost"} onPress={() => setCloud((cloudNow = !cloud))} /> : null}
        <Field style={{ flex: 1 }} value={text} onChangeText={setText} placeholder={w("Ask or tell Utopia…")} autoFocus={!q} onSubmitEditing={() => void send()} editable={!!key} accessibilityLabel={w("Message")} />
        <Btn label={w("Send")} kind="primary" onPress={() => void send()} disabled={!key || busy || !text.trim()} />
      </View></View>
    </KeyboardAvoidingView>
  );
}
