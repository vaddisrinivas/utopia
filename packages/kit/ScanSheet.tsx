import type { BarcodeType } from "expo-camera";
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { webScan } from "@utopia/device/device";
import { theme } from "@utopia/theme/theme";
import { onWaiting, waitingNow } from "@utopia/util/waiting";
import { Btn, Muted, Sheet } from "@utopia/core/ui";

const ScanCamera = lazy(() => import("./ScanCamera"));

type Ask = { types: BarcodeType[]; done: (code?: string) => void };

/** `scan` on the web: an in-page camera sheet, once over every screen in the root layout. It answers the first code it reads, or nothing when closed. The same place shows what a native waits for (util/waiting.ts). */
export function ScanSheet() {
  const [ask, setAsk] = useState<Ask | null>(null), waiting = useSyncExternalStore(onWaiting, waitingNow, waitingNow);
  useEffect(() => {
    let now: Ask | null = null;
    webScan.open = (types) =>
      new Promise((resolve) => {
        now?.done();
        // only the first answer counts: the camera keeps reporting the code while the sheet closes
        const a: Ask = { types, done: (code) => now === a && ((now = null), setAsk(null), resolve(code)) };
        setAsk((now = a));
      });
    return () => (now?.done(), void (webScan.open = undefined));
  }, []);
  if (waiting) return <Sheet open onClose={waiting.cancel} panel><Muted>{waiting.text}</Muted><Btn label="Cancel" kind="ghost" onPress={waiting.cancel} /></Sheet>;
  return (
    <Sheet open={!!ask} onClose={() => ask?.done()} panel>
      {ask ? (
        <>
          <View style={{ aspectRatio: 1, borderRadius: theme.round.md, overflow: "hidden", backgroundColor: theme.color.bg }}>
            <Suspense fallback={null}><ScanCamera types={ask.types} onCode={ask.done} /></Suspense>
          </View>
          <Muted>Point the camera at a QR code or barcode.</Muted>
          <Btn label="Cancel" kind="ghost" onPress={() => ask.done()} />
        </>
      ) : null}
    </Sheet>
  );
}
