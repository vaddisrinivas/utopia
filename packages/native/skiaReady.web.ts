import { Asset } from "expo-asset";

/** Web: CanvasKit (Skia's wasm, from the build, not a CDN; the content policy allows 'wasm-unsafe-eval') loads the first time an app draws with Skia. */
export const skiaReady = async (): Promise<void> => {
  const { LoadSkiaWeb } = await import("@shopify/react-native-skia/lib/module/web");
  const wasm = Asset.fromModule(require("canvaskit-wasm/bin/full/canvaskit.wasm")).uri;
  await LoadSkiaWeb({ locateFile: (f: string) => (f.endsWith(".wasm") ? wasm : f) });
};
