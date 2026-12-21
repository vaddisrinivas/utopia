import { CameraView, type BarcodeType } from "expo-camera";
import "@utopia/native/zxing";

/** The camera and its barcode polyfill, loaded only when a scan opens (ScanSheet), so the first load carries neither. */
export default function ScanCamera({ types, onCode }: { types: BarcodeType[]; onCode: (code: string) => void }) {
  return <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: types }} onBarcodeScanned={({ data }) => onCode(data)} />;
}
