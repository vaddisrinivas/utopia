import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { Btn, Empty, H, Muted, Row, page } from "../renderer/ui";
import { theme } from "../renderer/theme";
import { tvKey } from "../shell/tvKeys";
import { w } from "../shell/strings/localize";
import { asKey, canHost, hostRoom, type Room } from "../utopia/tvRoom";

const { color: c, size: t, round: r, space: s } = theme;

/** Live play on the TV (docs/decisions/0032-play-together-live.md, 0034-tv.md): the room's QR and code, who is in, and phones that act as the remote. */
export default function Live() {
  const [room, setRoom] = useState<Room | null>(null), [err, setErr] = useState(""), [, bump] = useState(0);
  useEffect(() => {
    if (!canHost()) return;
    let on: (() => void)[] = [], mine: Room | null = null, gone = false;
    hostRoom().then((r) => {
      if (gone) return r.close();
      mine = r;
      setRoom(r);
      on = [r.on("join", () => bump((n) => n + 1)), r.on("leave", () => bump((n) => n + 1)), r.on("input", (e) => { const k = asKey(e.input); if (k) tvKey(k); })]; // a phone's d-pad is the remote
    }, (e) => setErr(String((e as Error).message ?? e)));
    return () => { gone = true; on.forEach((f) => f()); mine?.close(); };
  }, []);
  const code = room?.code.replace(/(.{4})(?=.)/g, "$1-");
  return (
    <ScrollView contentContainerStyle={[page, { alignItems: "center" }]}>
      <Stack.Screen options={{ title: w("Live play") }} />
      {!canHost() ? <Empty icon="qr-code-2" title={w("Live play isn't on this build yet")} note={w("When it is, the TV shows a code here and phones join with it. They can play, or act as the remote.")} />
        : err ? <Empty icon="error-outline" title={w("Couldn't start the room")} note={err}><Btn label={w("Try again")} kind="primary" onPress={() => globalThis.location?.reload()} /></Empty>
        : !room ? <Muted>{w("Starting the room…")}</Muted>
        : (
          <View style={{ alignItems: "center", gap: s(4) }}>
            <H>{w("Scan with your phone to join")}</H>
            <View style={{ backgroundColor: c.white, padding: s(4), borderRadius: r.lg }}><QRCode value={room.link} size={280} ecl="M" /></View>
            <Text selectable style={{ color: c.text, fontSize: t.xl, fontWeight: "700", letterSpacing: 2 }}>{code}</Text>
            <Muted>{w("Or type the code in the box on your phone. Its arrows then work as this TV's remote.")}</Muted>
            {room.players().map((p) => <Row key={p.id} title={p.name} />)}
          </View>
        )}
    </ScrollView>
  );
}
