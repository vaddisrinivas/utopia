import { Stack, router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Share, Text, View } from "react-native";
import { AppIcon } from "../shell/AppIcon";
import { theme } from "../renderer/theme";
import { H, Muted, page } from "../renderer/ui";
import { backendFor, installedGames } from "../games/store";
import { installed } from "../utopia/home";
import { w } from "../shell/strings/localize";

const { color: c, round: r } = theme;
const BIG = { minHeight: 96, borderRadius: r.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, padding: 20, justifyContent: "center" } as const; // thumbs on a back-seat screen

const Big = ({ label, sub, onPress, left, primary }: { label: string; sub?: string; onPress: () => void; left?: React.ReactNode; primary?: boolean }) => (
  <Pressable role="button" accessibilityLabel={label} onPress={onPress} style={[BIG, { flex: 1, minWidth: 220, flexDirection: "row", alignItems: "center", gap: 16 }, primary && { backgroundColor: c.accent, borderColor: c.accent }]}>
    {left}
    <View style={{ flex: 1 }}>
      <Text style={{ color: primary ? c.accentText : c.text, fontSize: theme.size.xl, fontWeight: "700" }}>{label}</Text>
      {sub ? <Text style={{ color: primary ? c.accentText : c.muted, fontSize: theme.size.lg }}>{sub}</Text> : null}
    </View>
  </Pressable>
);

/** Back seat (ADR 0035): games first, hosting a live room for friends, then every app, with big targets. The home of a car's screen and a tablet handed to the back of the car. */
export default function BackSeat() {
  const games = installedGames(), apps = installed().slice(0, 24), [invite, setInvite] = useState<{ game: string; text: string } | null>(null), [bad, setBad] = useState("");
  const host = async (id: string, name: string) => {
    setBad("");
    try { setInvite({ game: name, text: await backendFor(id).room.create() }); } catch (e) { setBad(String((e as Error)?.message ?? e).split("\n")[0]); }
  };
  return (
    <ScrollView contentContainerStyle={[page, { maxWidth: 1100, gap: 20 }]}>
      <Stack.Screen options={{ title: w("Back seat") }} />
      <H>{w("Games")}</H>
      {games.length === 0 && <Big label={w("Find a game")} sub={w("Open source games that play on any screen")} onPress={() => router.push("/discover")} primary />}
      {games.map((g) => (
        <View key={g.id} style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <Big label={String((g.entry as { name?: string }).name ?? g.id)} sub={w("Play")} onPress={() => router.push({ pathname: "/game/[id]", params: { id: g.id } })} primary />
          <Big label={w("Host with friends")} sub={w("Make a room and share its link")} onPress={() => void host(g.id, String((g.entry as { name?: string }).name ?? g.id))} />
        </View>
      ))}
      {invite && <View style={[BIG, { gap: 12 }]}>
        <Muted>{w("Room for {game}: send this to friends, then open the game.", { game: invite.game })}</Muted>
        <Text selectable style={{ color: c.text, fontSize: theme.size.lg }}>{invite.text}</Text>
        <Big label={w("Share the link")} onPress={() => void Share.share({ message: invite.text })} />
      </View>}
      {bad ? <Muted>{bad}</Muted> : null}
      <H>{w("Apps")}</H>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {apps.map((a) => <Big key={a.utopia.id} label={a.name} onPress={() => router.push({ pathname: "/app/[id]", params: { id: a.utopia.id } })} left={<AppIcon app={a} size={48} />} />)}
      </View>
    </ScrollView>
  );
}
