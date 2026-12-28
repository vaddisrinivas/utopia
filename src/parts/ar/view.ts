// The native AR view (modules/utopia-ar): ARKit and RealityKit on iPhone and iPad, ARCore through SceneView on Android (ADR 0049). The scene's files come from the one 3D engine (sceneExport.ts);
// this only asks whether the device can do it, and builds the view.
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { createElement, type ComponentType } from "react";
import type { ViewProps } from "react-native";

/** "ready": AR can start; "install": it can once Google Play Services for AR is installed (the view offers it); "no": this device can't. */
export type ArSupport = "ready" | "install" | "no";
/** One file per anchor: "plane" (placed where the person taps a surface) or "image:<id>"; `ids[i]` is the id of the node named `n<i>` in the file. */
export type ArFile = { anchor: string; path: string; ids: string[] };
export type ArImage = { id: string; path: string; width: number };
export type ArStatus = { state: "scanning" | "ready" | "placed" | "tracking" | "error"; note?: string };
export type ArViewProps = ViewProps & { files: ArFile[]; images: ArImage[]; planes: "horizontal" | "vertical" | "both"; gestures: boolean; /** `JSON.stringify(arScene(doc))` (packages/scene/native.ts): sound sources, physics bodies and `persist`; the view plays, simulates and saves what it names. */ scene?: string; onTap?: (e: { nativeEvent: { id: string } }) => void; onStatus?: (e: { nativeEvent: ArStatus }) => void };

type ArModule = { support(): Promise<ArSupport>; inspect(scene: string): Promise<string>; saveWorld(): Promise<boolean>; audioGraph(scene: string): Promise<string>; storeProbe(key: string, scope: string): Promise<string> };
// Looked up when asked, not as this file loads: on a phone an error while a file loads can close the app, one in a call is caught.
const mod = () => requireOptionalNativeModule<ArModule>("UtopiaAr");
export const arSupport = async (): Promise<ArSupport> => (await mod()?.support().catch(() => "no" as const)) ?? "no";
let view: ComponentType<ArViewProps> | null | undefined;
/** The native view; nothing on a device without it. */
export function NativeAr(p: ArViewProps) {
  view ??= mod() ? requireNativeView<ArViewProps>("UtopiaAr") : null;
  return view && createElement(view, p);
}
/** Saves where things are in the room now (ARWorldMap on iPhone; the reference picture and offset on Android) under the scene's `persist` key; the next session restores it. false: nothing to save yet. */
export const arSaveWorld = (): Promise<boolean> => mod()?.saveWorld().catch(() => false) ?? Promise.resolve(false);
