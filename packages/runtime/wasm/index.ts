// ADR 0071: createSandbox({permissions, hostFunctions, limits}) -> {eval, call, dispose}. Coded components and plugins call through this only.
import { createEngine } from "./engine";
import { createNative, nativeBinding } from "./native";
import { spawnWorker } from "./spawn";
import { SandboxError, grantedNames, makeDispatcher, type Sandbox, type SandboxOptions } from "./types";
import { connect } from "./worker";

export * from "./types";

export async function createSandbox(o: SandboxOptions): Promise<Sandbox> {
  const names = grantedNames(o); // not granted -> not injected
  const dispatch = makeDispatcher(o);
  const nb = nativeBinding();
  const backend = o.backend ?? (nb ? "native" : "worker");
  if (backend === "native") {
    if (!nb) throw new SandboxError("script", "utopia-sandbox native module not installed");
    return createNative(nb, names, dispatch, o.limits);
  }
  if (backend === "worker") {
    const w = spawnWorker();
    if (w) return connect(w, o, names);
  }
  return createEngine(names, dispatch, o.limits);
}
