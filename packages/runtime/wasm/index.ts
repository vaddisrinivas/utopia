// ADR 0071: createSandbox({permissions, hostFunctions, limits}) -> {eval, call, dispose}. Coded components and plugins call through this only.
import { createEngine } from "./engine";
import { grantedNames, makeDispatcher, type Sandbox, type SandboxOptions } from "./types";

export * from "./types";

/** Names that are not granted are not injected, and are refused if called anyway. */
export const createSandbox = async (o: SandboxOptions): Promise<Sandbox> => createEngine(grantedNames(o), makeDispatcher(o), o.limits);
