// The lists the generator (scripts/language.mts) and the app both build from the manifests. No registry import, so the generator can run before registry.gen.ts exists.
import type { Capability } from "./types";

/** Every component the blocks add, with the block it belongs to. */
export const componentsOf = (ms: readonly Capability[]) => ms.flatMap((cap) => Object.entries(cap.components).map(([name, c]) => ({ name, cap, ...c })));
/** The permissions the blocks add. */
export const permissionsOf = (ms: readonly Capability[]) => ms.flatMap((m) => Object.keys(m.permissions ?? {}));
/** The native ops the blocks add that need the person at the screen. */
export const screenOf = (ms: readonly Capability[]) => ms.flatMap((m) => m.screenNatives ?? []);
