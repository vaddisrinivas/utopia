import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { Btn, Card, H, Muted, page, Row, toast } from "../../renderer/ui";
import { findAction, findApp, voice, type VoiceAsk, type VoiceDone } from "../../utopia/voice";

/**
 * `utopia://voice/<open|run|add|ask>?app=…&action=…&text=…` (src/utopia/voice.ts): Google Assistant's shortcuts and the iPhone's fallback
 * when Utopia wasn't running. Opening and asking go straight on; a change asks every time, since a link can come from anywhere.
 */
export default function Voice() {
  const p = useLocalSearchParams<Record<string, string>>();
  const [r] = useState<VoiceAsk>(() => ({ do: (["open", "run", "add", "ask"].includes(p.do) ? p.do : "open") as VoiceAsk["do"], app: p.app, action: p.action, text: p.text }));
  const [first, setFirst] = useState<VoiceDone | null>(null);
  const finish = (d: VoiceDone) => (d.open && !d.open.startsWith("voice") ? router.replace(`/${d.open}` as never) : (toast(d.text), router.replace("/")));
  const go = async () => finish(await voice(r, true));
  useEffect(() => {
    void voice(r).then((d) => (d.open?.startsWith("voice") ? setFirst(d) : finish(d)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!first) return <Muted>One moment…</Muted>;
  const pkg = findApp(r.app ?? "");
  const app = pkg?.name ?? r.app;
  const act = (pkg && findAction(pkg, r.action ?? "")?.name) ?? r.action;
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "From your assistant" }} />
      <Card>
        <H>{r.do === "add" ? `Add “${r.text}” to ${app}?` : `Run ${act} in ${app}?`}</H>
        {r.do === "run" && !!r.text && <Muted>With “{r.text}”.</Muted>}
        <Muted>Your assistant or a link asked for this.</Muted>
      </Card>
      <Row>
        <Btn label={r.do === "add" ? "Add it" : "Run it"} kind="primary" onPress={go} />
        <Btn label="Not now" kind="ghost" onPress={() => router.replace("/")} />
      </Row>
    </ScrollView>
  );
}
