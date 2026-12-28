// The web and headsets have no native AR view: WebXR (scene3dEngine.ts) is their AR.
import type { ArSupport, ArViewProps } from "./view";

export type { ArFile, ArImage, ArStatus, ArSupport, ArViewProps } from "./view";
export const arSupport = (): Promise<ArSupport> => Promise.resolve("no");
export const NativeAr = (_: ArViewProps) => null;
export const arSaveWorld = (): Promise<boolean> => Promise.resolve(false);
