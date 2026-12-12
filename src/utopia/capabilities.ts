import { z } from "zod";
import { PERMISSIONS } from "../../packages/spec/src/format";
import { permAllowed } from "./policy";

// Plugin capabilities (L1, H063): a plugin (a tool pack, an extension) adds abilities only through typed, permission-checked interfaces: never generated
// or loaded JS acting on its own, never a call the host did not register. The host registers each capability once: its id, the permission it needs and a
// schema for its arguments. A plugin's manifest lists the capability ids it uses; a call is checked against the manifest AND the permission AND the
// admin policy AND the per-plugin switches. A newer manifest that lists more capabilities than the person agreed to stays off until they agree again.
type Perm = (typeof PERMISSIONS)[number];
export type Capability<A extends z.ZodType = z.ZodType> = { id: string; perm: Perm | null; args: A; run: (args: z.infer<A>) => Promise<unknown> | unknown };
export type Manifest = { id: string; version: string; capabilities: string[] };

const registry = new Map<string, Capability>();
/** Host-side: offer a capability. Registering the same id twice is a bug, not an override. */
export function offer<A extends z.ZodType>(c: Capability<A>) {
  if (registry.has(c.id)) throw new Error(`capability ${c.id} is already offered`);
  registry.set(c.id, c as unknown as Capability);
}
export const offered = () => [...registry.keys()].sort();

const ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;
/** Why a manifest can't be used (empty: fine): its shape, and every capability must be one the host offers. */
export function manifestProblems(m: unknown): string[] {
  if (!m || typeof m !== "object") return ["a manifest is an object"];
  const { id, version, capabilities, ...rest } = m as Record<string, unknown>, out: string[] = [];
  if (typeof id !== "string" || !ID.test(id)) out.push("id: lowercase words joined by dots or dashes");
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) out.push("version: x.y.z");
  if (!Array.isArray(capabilities) || !capabilities.every((c) => typeof c === "string")) out.push("capabilities: a list of capability ids");
  else for (const c of capabilities) if (!registry.has(c)) out.push(`capabilities: the host doesn't offer ${c}`);
  for (const k of Object.keys(rest)) out.push(`${k}: not part of a manifest (a plugin carries no code or hosts of its own here)`);
  return out;
}
/** What `next` lists that the person hasn't agreed to (`agreed`): never silently widened. */
export const widens = (agreed: readonly string[], next: Manifest) => next.capabilities.filter((c) => !agreed.includes(c));

/** One call: refused unless the manifest lists it, the permission is held, the admin hasn't turned it off, and the arguments have the declared shape. */
export async function call(m: Manifest, agreed: readonly string[], held: readonly string[], cap: string, args: unknown): Promise<unknown> {
  const c = registry.get(cap);
  if (!c) throw new Error(`no capability ${cap}`);
  if (!m.capabilities.includes(cap)) throw new Error(`${m.id} doesn't list ${cap}`);
  if (!agreed.includes(cap)) throw new Error(`${m.id} needs your OK to use ${cap}`);
  if (c.perm && !held.includes(c.perm)) throw new Error(`${cap} needs the ${c.perm} permission`);
  if (c.perm && !permAllowed(c.perm)) throw new Error(`${cap}: your administrator turned ${c.perm} off`);
  const parsed = c.args.safeParse(args);
  if (!parsed.success) throw new Error(`${cap}: ${parsed.error.issues[0].path.join(".") || "arguments"} ${parsed.error.issues[0].message}`);
  return c.run(parsed.data);
}
export const clear = () => registry.clear();
