// Native builds run the sandbox on quickjs-ng over JSI (./native.ts, modules/utopia-sandbox); quickjs-emscripten is web/Node only.
// Its package pulls an emscripten build that imports "node:module", which Metro cannot bundle for iOS/Android, so native gets this file, which runs the same interface on the JSI module.
import { requireOptionalNativeModule } from "expo";
import { createNative, nativeBinding } from "./native";
import { SandboxError, type Json, type Sandbox, type SandboxLimits } from "./types";

export async function createEngine(names: string[], dispatch: (name: string, args: Json[]) => Promise<Json>, limits: SandboxLimits = {}): Promise<Sandbox> {
  requireOptionalNativeModule("UtopiaSandbox"); // a module is made when first asked for, and making it is what installs the binding
  const nb = nativeBinding();
  if (!nb) throw new SandboxError("script", "utopia-sandbox native module not installed");
  return createNative(nb, names, dispatch, limits);
}
