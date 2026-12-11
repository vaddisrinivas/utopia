/**
 * Every native op (`{"native": "<kind>"}`) in one table: the permission it needs, what it does, and when it can't run here.
 * Feature modules register themselves with `defineNative`; package.ts derives NATIVE (op → permission) from it and device.ts's `native()` dispatches through it.
 * A second call for the same kind adds to the first (catalog.ts gives the permission, device.ts the run), so this file imports nothing.
 */
export type Call = { kind: string; args: unknown; a: Record<string, unknown>; text: string; web: boolean; app: string };
export type NativeDef = {
  /** the permission an app declares to use it (null: none) */
  permission: string | null;
  run: (c: Call) => unknown;
  /** why it can't run on this device ("Bluetooth isn't available here"), or null when it can */
  available?: () => string | null | Promise<string | null>;
};
export const natives = new Map<string, Partial<NativeDef>>();
/** NATIVE: op → permission, in registration order. */
export const NATIVE: Record<string, string | null> = {};
export function defineNative(kind: string, def: Partial<NativeDef>) {
  natives.set(kind, { ...natives.get(kind), ...def });
  if (def.permission !== undefined) NATIVE[kind] = def.permission;
}
