import { CameraView, type BarcodeType } from "expo-camera";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { webScan } from "../../src/utopia/device";
import { theme } from "../../src/renderer/theme";
import { Btn, Muted, Sheet } from "../../src/renderer/ui";
import "./zxing";

type Ask = { types: BarcodeType[]; done: (code?: string) => void };

/** `scan` on the web: an in-page camera sheet, once over every screen in the root layout. It answers the first code it reads, or nothing when closed. */
export function ScanSheet() {
  const [ask, setAsk] = useState<Ask | null>(null);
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
  return (
    <Sheet open={!!ask} onClose={() => ask?.done()} panel>
      {ask ? (
        <>
          <View style={{ aspectRatio: 1, borderRadius: theme.round.md, overflow: "hidden", backgroundColor: theme.color.bg }}>
            <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ask.types }} onBarcodeScanned={({ data }) => ask.done(data)} />
          </View>
          <Muted>Point the camera at a QR code or barcode.</Muted>
          <Btn label="Cancel" kind="ghost" onPress={() => ask.done()} />
        </>
      ) : null}
    </Sheet>
  );
}
