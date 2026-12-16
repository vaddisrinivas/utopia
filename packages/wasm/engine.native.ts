// Native builds run the sandbox on quickjs-ng over JSI (./native.ts, modules/utopia-sandbox); quickjs-emscripten is web/Node only.
// Its package pulls an emscripten build that imports "node:module", which Metro cannot bundle for iOS/Android, so native gets this stand-in.
import type { Json, Sandbox, SandboxLimits } from "./types";

export async function createEngine(_names: string[], _dispatch: (name: string, args: Json[]) => Promise<Json>, _limits: SandboxLimits = {}): Promise<Sandbox> {
  throw new Error("utopia-sandbox native module not installed");
}
