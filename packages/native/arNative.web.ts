// The web and headsets have no native AR view: WebXR (scene3dEngine.ts) is their AR.
import type { ComponentType } from "react";
import type { ArSupport, ArViewProps } from "./arNative";

export type { ArFile, ArImage, ArStatus, ArSupport, ArViewProps } from "./arNative";
export const arSupport = (): Promise<ArSupport> => Promise.resolve("no");
export const NativeAr: ComponentType<ArViewProps> | null = null;
export const arSaveWorld = (): Promise<boolean> => Promise.resolve(false);
export const arInspect = (): Promise<null> => Promise.resolve(null);
