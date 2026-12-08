import { Asset } from "expo-asset";
import { setZXingModuleOverrides } from "barcode-detector/pure";

// Where BarcodeDetector is missing (Windows, Safari, Firefox) expo-camera falls back to this polyfill, which fetches its wasm from a CDN;
// point it at the copy bundled with the build instead, so scanning works offline (the content policy allows 'wasm-unsafe-eval' for it).
const wasm = Asset.fromModule(require("zxing-wasm/reader/zxing_reader.wasm")).uri;
setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasm : prefix + path) });
