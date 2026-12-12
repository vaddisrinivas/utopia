import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Btn, Card, H, Muted, page } from "../../renderer/ui";
import { theme } from "../../renderer/theme";
import { bridge } from "../../games/bridge";
import { asks, parseEntry } from "../../games/entry";
import Frame from "../../games/Frame.dom";
import { frameDoc } from "../../games/sandbox";
import { whoAmI } from "../../utopia/device";
import { isWeb } from "../../utopia/platform";
import { w } from "../../shell/strings/localize";
import { addGame, agree, allowFor, backendFor, filesOf, fromCatalog, gameOf, held, liveStun, relay, removeGame } from "../../games/store";

const { color: c, size } = theme;
const line = (e: unknown) => String((e as Error)?.message ?? e).split("\n")[0];

/** The game itself: sealed frame, with the bridge to its own saves, scores and rooms. */
function Player({ id }: { id: string }) {
  const play = useMemo(() => {
    const { entry, files } = filesOf(id); // every file's hash checked again; a change on disk stops it here
    return { doc: frameDoc(entry, files), allow: allowFor(id, entry), be: backendFor(id) };
  }, [id]);
  const call = useMemo(() => bridge(play.be), [play]);
  useEffect(() => () => play.be.flush(), [play]);
  return <Frame doc={play.doc} allow={play.allow} call={call} relay={relay()} name={whoAmI()} stun={liveStun()} colors={c} shell={isWeb() ? `${process.env.EXPO_BASE_URL ?? ""}/game-frame.html` : ""} dom={{ style: { width: "100%", height: "100%" }, scrollEnabled: false, bounces: false }} />;
}

/** /game/<id>: a game's permission screen (what it would like, who made it, "Not reviewed" when a person added it), then the game. `?url=` is a catalog game's entry. */
export default function Game() {
  const { id, url } = useLocalSearchParams<{ id: string; url?: string }>();
  const [from, setFrom] = useState(held.get(id));
  const [bad, setBad] = useState(""), [busy, setBusy] = useState(false), [playing, setPlaying] = useState(false), [, bump] = useState(0);
  useEffect(() => {
    if (gameOf(id) || held.has(id) || !url) return;
    fromCatalog(url).then((got) => { held.set(id, { ...got, reviewed: true }); setFrom(held.get(id)); }, (e) => setBad(line(e)));
  }, [id, url]);
  const have = gameOf(id), entry = have?.entry ?? (from ? parseEntry(from.entry) : null);
  const go = async () => {
    setBad("");
    setBusy(true);
    try {
      if (!have) await addGame(from!.entry, { from: from!.from, reviewed: from!.reviewed });
      agree(id, entry!, entry!.needs);
      held.delete(id);
      setPlaying(true);
    } catch (e) {
      setBad(line(e));
    }
    setBusy(false);
  };
  if (playing) {
    return (
      <View style={{ flex: 1, backgroundColor: "black" }}>
        <Stack.Screen options={{ title: entry?.name ?? w("Game") }} />
        <Player id={id} />
      </View>
    );
  }
  if (!entry) return <Muted>{bad || w("Opening…")}</Muted>;
  const reviewed = have ? have.reviewed : !!from?.reviewed;
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: entry.name }} />
      <Card>
        <H>{entry.name}</H>
        <Text style={{ color: reviewed ? c.accent : c.danger, fontWeight: "700", fontSize: size.sm }}>{reviewed ? w("Reviewed") : w("Not reviewed")}</Text>
        <Muted>{entry.description}</Muted>
        <Muted>{`${entry.category} · ${entry.licence} · ${entry.credit}`}</Muted>
        <Muted>{`${entry.repo} at ${entry.commit.slice(0, 7)}`}</Muted>
      </Card>
      <Card>
        <Text style={{ color: c.text, fontWeight: "700" }}>{w("It would like to")}</Text>
        {asks(entry).map((a) => <Muted key={a}>{`• ${a}`}</Muted>)}
        {!reviewed && <Muted>{w("Nobody at Utopia has looked at this game's code. It runs sealed, away from your apps and data, but only play games you trust.")}</Muted>}
      </Card>
      {bad ? <Text style={{ color: c.danger }}>{bad}</Text> : null}
      <Btn kind="primary" label={busy ? w("Getting it…") : have ? w("Play") : w("Add and play")} disabled={busy} onPress={() => void go()} />
      {have && <Btn kind="danger" label={w("Remove (keeps your saves and scores)")} onPress={() => (removeGame(id), bump((n) => n + 1), router.back())} />}
    </ScrollView>
  );
}
