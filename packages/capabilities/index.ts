// What the building blocks (packages/capabilities/<name>/manifest.ts) add, as the lists the rest of the shell reads. The pure functions take the manifests, so the generator
// (scripts/language.mts) and the app build the same lists; the constants below are the app's. registry.gen.ts is written by `npx tsx scripts/language.mts`.
import { MANIFESTS } from "./registry.gen";
import { componentsOf, permissionsOf } from "./pure";
import type { Capability, ComponentSpec, Meta } from "./types";

export type { Capability, ComponentSpec } from "./types";

export const CAP_COMPONENTS = componentsOf(MANIFESTS);
/** The permissions the blocks add, in order. */
export const CAP_PERMISSIONS = permissionsOf(MANIFESTS);
/** Component names drawn as art, not chrome. */
export const CANVAS: readonly string[] = CAP_COMPONENTS.filter((c) => c.canvas).map((c) => c.name);
const byName = (name: string): (ComponentSpec & { cap: Capability }) | undefined => CAP_COMPONENTS.find((c) => c.name === name);
/** The block that owns a component, if any. */
export const capOf = (component: string): Capability | undefined => byName(component)?.cap;
/** The checks, path-skips and permission of a component a block added (none for the older kit). */
export const specOf = (component: unknown): ComponentSpec | undefined => (typeof component === "string" ? byName(component) : undefined);
/** The consent screen's name and reason for each permission the blocks add. */
export const CAP_NAME: Record<string, string> = Object.fromEntries(MANIFESTS.flatMap((m) => Object.entries(m.permissions ?? {}).map(([k, v]) => [k, v.name])));
export const CAP_WHY: Record<string, string> = Object.fromEntries(MANIFESTS.flatMap((m) => Object.entries(m.permissions ?? {}).map(([k, v]) => [k, v.why])));
/** The blocks' entries in the build profile's natives. */
export const CAP_BUILD: Record<string, { plugins: string[]; stub?: string[]; perm?: string }> = Object.fromEntries(MANIFESTS.flatMap((m) => (m.build ? [[m.build.key, { plugins: m.build.plugins, stub: m.build.stub, perm: m.build.perm }]] : [])));
/** The blocks' lines for the assistant's prompt, one per component. */
export const CAP_PROMPT = CAP_COMPONENTS.map((c) => `  ${c.prompt}`).join("\n");
/** The gate's extra checks for the blocks' native ops: the first refusal, or null. */
export const capGate = (meta: Meta, kind: string, args: unknown): string | null => {
  for (const m of MANIFESTS) { const r = m.gate?.(meta, kind, args); if (r) return r; }
  return null;
};
