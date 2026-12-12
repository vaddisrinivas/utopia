import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { Btn, Card, H, Muted, page, Row, toast } from "../../renderer/ui";
import { trustKey } from "../../utopia/quick";
import { names, voice, type VoiceAsk, type VoiceDone } from "../../utopia/voice";

import { w } from "../../shell/strings/localize";
/**
 * `utopia://voice/<open|run|add|ask>?app=…&action=…&text=…` (src/utopia/voice.ts): Google Assistant's shortcuts and the iPhone's fallback
 * when Utopia wasn't running. Opening and asking go straight on; a change asks every time, since a link can come from anywhere — unless it
 * carries this device's key (a quick action's link, src/utopia/quick.ts), which runs like a tap (a destructive one still asks).
 */
export default function Voice() {
  const p = useLocalSearchParams<Record<string, string>>();
  const [mine] = useState(() => !!p.key && p.key === trustKey()); // a quick action's own link (launcher shortcut, Routines): runs like a tap
  const [r] = useState<VoiceAsk>(() => {
    const { do: d, app, action, text, key: _k, ...args } = p; // the rest: a shell command's named values (utopia://voice/run?app=shell&action=set_theme&value=dark)
    return { do: (["open", "run", "add", "ask"].includes(d) ? d : "open") as VoiceAsk["do"], app, action, text, args };
  });
  const [first, setFirst] = useState<VoiceDone | null>(null);
  const finish = (d: VoiceDone) => (d.open && !d.open.startsWith("voice") ? router.replace(`/${d.open}` as never) : (toast(d.text), router.replace("/")));
  const go = async () => finish(await voice(r, true, undefined, true)); // a person said yes here
  useEffect(() => {
    void voice(r, mine).then((d) => (d.open?.startsWith("voice") ? setFirst(d) : finish(d)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!first) return <Muted>{w("One moment…")}</Muted>;
  const { app, action: act, destructive } = names(r);
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: w("From your assistant") }} />
      <Card>
        <H>{r.do === "add" ? w("Add “{text}” to {app}?", { text: r.text, app }) : w("Run {act} in {app}?", { act, app })}</H>
        {r.do === "run" && !!r.text && <Muted>{w("With “{text}”.", { text: r.text })}</Muted>}
        {r.do === "run" && Object.keys(r.args ?? {}).length ? <Muted>{Object.entries(r.args!).map(([k, v]) => `${k}: ${v}`).join(", ")}</Muted> : null}
        {destructive ? <Muted>{w("This takes something away; Undo or History may bring it back.")}</Muted> : null}
        <Muted>{w("Your assistant or a link asked for this.")}</Muted>
      </Card>
      <Row>
        <Btn label={r.do === "add" ? w("Add it") : w("Run it")} kind="primary" onPress={go} />
        <Btn label={w("Not now")} kind="ghost" onPress={() => router.replace("/")} />
      </Row>
    </ScrollView>
  );
}
