import { CameraView, useCameraPermissions } from "expo-camera";
import { Stack, router } from "expo-router";
import { useEffect, useRef } from "react";
import { Linking, View } from "react-native";
import { toast } from "@utopia/core/ui";
import { howToFix } from "@utopia/util/failure";
import { codeKind, openCode } from "../shell/incoming";
import { SysApp } from "../shell/sys";
import { camera, lookAt } from "../shell/sys/scan";
import { w } from "../shell/strings/localize";
import { tell } from "@utopia/util/changes";
import { qrCollector } from "../../packages/blocks/qr";

/** The camera bridge: only the frame and what it reads. The hint line and the ask for the camera are the `scan` system app drawn over it. */
export default function Scan() {
  const [perm, ask] = useCameraPermissions();
  const collect = useRef(qrCollector()).current, busy = useRef(false);
  useEffect(() => { Object.assign(camera, { granted: perm ? perm.granted : null, ask: () => void ask() }); tell(); }, [perm, ask]); // the screen over the frame reads it

  const onScan = ({ data }: { data: string }) => {
    if (busy.current) return;
    const r = collect(data);
    if (!r.done) return lookAt(w("Got {have} of {of} codes. Keep it in view…", { have: r.have, of: r.of }));
    busy.current = true;
    try {
      if (codeKind(r.done)) {
        void openCode(r.done, "replace").catch((e: Error) => (toast(howToFix(e)), (busy.current = false)));
        return;
      }
      if (/^https?:\/\//.test(r.done)) return void Linking.openURL(r.done).then(() => router.back());
      lookAt(r.done.slice(0, 400));
    } catch (e) {
      toast(howToFix(e));
    }
    busy.current = false;
  };

  return (
    <View style={{ flex: 1, justifyContent: "flex-end" }}>
      <Stack.Screen options={{ title: w("Scan") }} />
      {perm?.granted ? <CameraView style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={onScan} /> : null}
      <SysApp id="scan" />
    </View>
  );
}
