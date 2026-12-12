import { CameraView, useCameraPermissions } from "expo-camera";
import { Stack, router } from "expo-router";
import { useRef, useState } from "react";
import { Linking, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Btn, Muted, page, useToast } from "../renderer/ui";
import { take } from "../shell/incoming";
import { fromLink, library } from "../utopia/device";
import { qrCollector } from "../utopia/qr";

import { w } from "../shell/strings/localize";
/** One scanner for everything Utopia puts in a QR: an app, an app with its data (many codes in a loop), a sync pairing, or a shared app to join. */
export default function Scan() {
  const [perm, ask] = useCameraPermissions();
  const [note, setNote] = useState("Point at a Utopia code: an app, shared data, or a sync pairing.");
  const [toast, say] = useToast();
  const collect = useRef(qrCollector()).current, busy = useRef(false);

  const onScan = ({ data }: { data: string }) => {
    if (busy.current) return;
    const r = collect(data);
    if (!r.done) return setNote(w("Got {have} of {of} codes. Keep it in view…", { have: r.have, of: r.of }));
    busy.current = true;
    try {
      if (r.done.startsWith("utopia-sync:")) {
        library.setSync(JSON.parse(r.done.slice(12)));
        void library.sync().catch(() => undefined);
        return router.replace("/settings/storage" as never);
      }
      if (r.done.startsWith("utopia-share:")) {
        void library.join(r.done).then((c) => router.replace({ pathname: "/app/[id]", params: { id: c.app } })).catch((e: Error) => (say(e.message), (busy.current = false)));
        return;
      }
      if (r.done.includes("/open#")) return take(fromLink(r.done), "replace");
      if (/^https?:\/\//.test(r.done)) return void Linking.openURL(r.done).then(() => router.back());
      setNote(r.done.slice(0, 400));
    } catch (e) {
      say((e as Error).message.split("\n")[0]);
    }
    busy.current = false;
  };

  if (!perm) return null;
  if (!perm.granted)
    return (
      <View style={[page, { flex: 1, justifyContent: "center" }]}>
        <Stack.Screen options={{ title: w("Scan") }} />
        <Muted>{w("Scanning needs the camera. Nothing leaves this device.")}</Muted>
        <Btn icon="photo-camera" label={w("Allow camera")} kind="primary" onPress={() => void ask()} />
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: theme.color.bg }}>
      <Stack.Screen options={{ title: w("Scan") }} />
      <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={onScan} />
      <Text style={{ position: "absolute", bottom: 40, left: 20, right: 20, color: theme.color.white, fontSize: theme.size.md, textAlign: "center", backgroundColor: theme.color.scrim, padding: 12, borderRadius: theme.round.md, overflow: "hidden" }}>{note}</Text>
      {toast}
    </View>
  );
}
