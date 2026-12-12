import { Stack, router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Btn, Card, Empty, Field, H, Muted, page } from "../renderer/ui";
import { theme } from "../renderer/theme";
import { w } from "../shell/strings/localize";
import type { Kind } from "../../games/catalog";
import { filter, isPinned, listed, NO_FILTER, openParams, progressFor, queuePick, togglePin, type Filter, type Listed, type Progress } from "../games/hub";

const { color: c, size, round: r, space: s } = theme;
const KINDS: Kind[] = ["2D", "3D", "AR"];
const PLAYERS = [["1", "1 player"], ["2", "2 players"], ["3+", "3 or more"]] as const;

const Chip = ({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) => (
  <Pressable role="button" aria-pressed={on} onPress={onPress} style={{ paddingVertical: s(1.5), paddingHorizontal: s(3), borderRadius: r.pill, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? c.accent : c.surface }}>
    <Text style={{ color: on ? c.accentText : c.text, fontWeight: "600", fontSize: size.sm }}>{label}</Text>
  </Pressable>
);

const open = async (g: Listed) => {
  await queuePick(g).catch(() => undefined);
  router.push({ pathname: "/game/[id]", params: openParams(g) });
};

/** The Games place: every game from every engine (games/catalog.ts), with search, filters, best scores, Continue for an unfinished game, and a pin for the home screen. */
export default function Games() {
  const all = useMemo(() => listed(), []);
  const [f, setF] = useState<Filter>(NO_FILTER), [prog, setProg] = useState<Map<string, Progress>>(new Map()), [, bump] = useState(0);
  useFocusEffect(useCallback(() => { void progressFor(all).then(setProg); }, [all]));
  const shown = filter(all, f), set = (p: Partial<Filter>) => setF({ ...f, ...p });
  const toggleKind = (k: Kind) => set({ kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] });
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: w("Games") }} />
      <H>{w("Games")}</H>
      <Muted>{w("Every game in one place. Board games run in 2D, 3D and AR, alone, with friends on one screen, or in an online room.")}</Muted>
      <Field value={f.q} onChangeText={(q) => set({ q })} placeholder={w("Search games")} accessibilityLabel={w("Search games")} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
        {KINDS.map((k) => <Chip key={k} label={k} on={f.kinds.includes(k)} onPress={() => toggleKind(k)} />)}
        {PLAYERS.map(([v, l]) => <Chip key={v} label={w(l)} on={f.players === v} onPress={() => set({ players: f.players === v ? "" : v })} />)}
        <Chip label={w("Online")} on={f.online} onPress={() => set({ online: !f.online })} />
      </View>
      {shown.length === 0 && <Empty icon="sports-esports" title={w("No games match")} note={w("Try fewer filters.")} />}
      {shown.map((g) => {
        const p = prog.get(g.key), pinned = isPinned(g.key);
        return (
          <Card key={g.key}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: s(3) }}>
              <View style={{ width: 8, alignSelf: "stretch", borderRadius: theme.round.sm, backgroundColor: g.accent ?? c.accent }} />
              <View style={{ flex: 1, gap: s(1) }}>
                <Text style={{ color: c.text, fontSize: size.lg, fontWeight: "700" }}>{g.name}</Text>
                {!!g.tagline && <Muted>{g.tagline}</Muted>}
                <Muted>{`${g.kinds.join(" · ")} · ${g.players.min === 1 ? "1" : g.players.min}–${g.players.max} ${w("players")}${g.online ? ` · ${w("online")}` : ""} · ${g.engine.name}`}</Muted>
                {!!p?.games && <Muted>{`${w("Played")} ${p.games} · ${w("won")} ${p.wins}${p.best ? ` · ${w("best")} ${p.best}` : ""}`}</Muted>}
              </View>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
              {p?.unfinished && <Btn kind="primary" icon="play-arrow" label={w("Continue")} onPress={() => void open(g)} />}
              <Btn kind={p?.unfinished ? "default" : "primary"} icon="play-arrow" label={w("Play")} onPress={() => void open(g)} />
              <Btn kind="ghost" icon={pinned ? "push-pin" : "add-to-home-screen"} label={pinned ? w("Unpin from home") : w("Pin to home")} onPress={() => (togglePin(g.key), bump((n) => n + 1))} />
            </View>
          </Card>
        );
      })}
    </ScrollView>
  );
}
