import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";
import { Banner, Btn, Card, Empty, Muted, page, Row } from "../renderer/ui";
import { counts, library } from "../utopia/device";
import { rev } from "../utopia/sign";

/** `/history?id=…`: the last 5 versions of an app and its data, kept before something replaced them. A restore keeps what it replaces, so it can be undone here too. */
export default function History() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [error, setError] = useState("");
  const pkg = library.get(id), kept = library.history(id), name = pkg?.name ?? id;
  const restore = (at: number, app: boolean) => {
    try {
      library.restore(id, at, app);
      router.back();
      router.replace({ pathname: "/app/[id]", params: { id } }); // a fresh app screen: the one under this still holds the old app and data
    } catch (e) {
      setError((e as Error).message.split("\n")[0]); // another publisher's file: the pin refuses it
    }
  };
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: `${name} history` }} />
      <Muted>Before an update, a replace, a remix, Reset data, an import or a sync changes {name}, the app and its data are kept here: the last 5, on this device only.</Muted>
      {error ? <Banner>{error}</Banner> : null}
      {!kept.length && <Empty icon="history" note="Nothing kept yet." />}
      {kept.map((k) => {
        const other = !!pkg && rev(k.pkg) !== rev(pkg), lists = counts(k.data).map(([l, n]) => `${l}: ${n}`).join(" · ");
        return (
          <Card key={k.at}>
            <Row title={k.why} sub={`${new Date(k.at).toLocaleString()} · ${k.data ? lists || "data" : "no data"}${other ? ` · ${k.pkg.name} as it was then` : ""}`} />
            <Row>
              <Btn small label="Restore data" kind="primary" onPress={() => restore(k.at, false)} />
              {other && <Btn small label="Restore app and data" onPress={() => restore(k.at, true)} />}
            </Row>
          </Card>
        );
      })}
    </ScrollView>
  );
}
