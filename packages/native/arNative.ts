// The native AR view (modules/utopia-ar): ARKit and RealityKit on iPhone and iPad, ARCore through SceneView on Android (ADR 0049). The scene's files come from the one 3D engine (sceneExport.ts);
// this only asks whether the device can do it, and builds the view.
import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";

/** "ready": AR can start; "install": it can once Google Play Services for AR is installed (the view offers it); "no": this device can't. */
export type ArSupport = "ready" | "install" | "no";
/** One file per anchor: "plane" (placed where the person taps a surface) or "image:<id>"; `ids[i]` is the id of the node named `n<i>` in the file. */
export type ArFile = { anchor: string; path: string; ids: string[] };
export type ArImage = { id: string; path: string; width: number };
export type ArStatus = { state: "scanning" | "ready" | "placed" | "tracking" | "error"; note?: string };
export type ArViewProps = ViewProps & { files: ArFile[]; images: ArImage[]; planes: "horizontal" | "vertical" | "both"; gestures: boolean; onTap?: (e: { nativeEvent: { id: string } }) => void; onStatus?: (e: { nativeEvent: ArStatus }) => void };

const mod = requireOptionalNativeModule<{ support(): Promise<ArSupport> }>("UtopiaAr");
export const arSupport = (): Promise<ArSupport> => mod?.support().catch(() => "no" as const) ?? Promise.resolve("no" as const);
export const NativeAr: ComponentType<ArViewProps> | null = mod ? requireNativeView<ArViewProps>("UtopiaAr") : null;
