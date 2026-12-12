import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, ScrollView } from "react-native";
import { Btn, Card, H, Muted, page, Row, toast } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { actionName } from "../../../packages/runner/schedule";
import { agree, refuse, runFromLink, runLink } from "../../utopia/runlink";

import { w } from "../../shell/strings/localize";
// the web app framed by another page (an Embed, any site) or opened by one: a link from there never runs anything
const framed = () => Platform.OS === "web" && (globalThis.top !== globalThis.self || !!globalThis.opener);

/** `/run/<app>/<action>?k=v` (and `utopia://run/…`): runs an app's action from Shortcuts, Tasker or an NFC tag, with a toast; asks the first time. */
export default function Run() {
  const { run, ...q } = useLocalSearchParams<{ run: string[] } & Record<string, string>>();
  const [l] = useState(() => runLink(run, q)), [no] = useState(() => (l ? refuse(l, framed()) : "This link doesn't name an app and an action."));
  const go = async () => {
    if (no === "ask") agree(l!.app, l!.action);
    const r = await runFromLink(l!, framed());
    toast(r.ok ? `${library.get(l!.app)?.name} › ${actionName(l!.action)}: ${r.text}` : r.text);
    router.replace("/");
  };
  useEffect(() => {
    if (no === "ask") return;
    if (no) return void (toast(no), router.replace("/"));
    void go();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (no !== "ask") return <Muted>{w("Running…")}</Muted>;
  const name = library.get(l!.app)?.name ?? l!.app, args = Object.entries(l!.event);
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: w("Run from a link") }} />
      <Card>
        <H>{w("Run {name} › {p2}?", { name, p2: actionName(l!.action) })}</H>
        <Muted>{w("A link asked to run this. Say yes once and links run it from now on, without asking. Switch links off for {name} in Settings → Your data.", { name })}</Muted>
        {args.map(([k, v]) => <Row key={k} title={k} sub={<Muted>{v}</Muted>} />)}
      </Card>
      <Row>
        <Btn label={w("Run it")} kind="primary" onPress={go} />
        <Btn label={w("Not now")} kind="ghost" onPress={() => router.replace("/")} />
      </Row>
    </ScrollView>
  );
}
