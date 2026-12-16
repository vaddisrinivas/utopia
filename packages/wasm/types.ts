// The one sandbox interface (ADR 0071). Web, Node and tests run quickjs-emscripten (in a Worker on web);
// iOS and Android run a quickjs-ng JSI module (modules/utopia-sandbox) behind this same shape.
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** A host function: the only way code in the sandbox reaches the outside. Arguments and results are JSON. */
export type HostFn = (...args: Json[]) => Json | void | Promise<Json | void>;
/** `permission` is a manifest permission (ADR 0068). Left out, the function is open to every sandbox that lists it. */
export type HostEntry = HostFn | { fn: HostFn; permission?: string };

export interface SandboxLimits {
  memoryBytes?: number; // default 16 MiB
  stackBytes?: number; // default 512 KiB
  timeoutMs?: number; // CPU per synchronous slice (an eval, a call, or the code that runs after a host call resolves); default 1000
  wallMs?: number; // whole eval or call, host waits included; default 30000
}

export interface SandboxOptions {
  /** Permissions granted to this plugin (from its manifest, checked by L18). A host function whose permission is not here is never injected and is refused if called. */
  permissions: string[];
  /** The table: name -> function. Inside the sandbox they are `host.<name>(...)`, each returns a Promise. */
  hostFunctions: Record<string, HostEntry>;
  limits?: SandboxLimits;
  /** "worker" needs a browser Worker; "inline" runs on this thread; "native" uses the JSI module; default picks by platform. */
  backend?: "inline" | "worker" | "native";
}

export interface Sandbox {
  /** Run code in the realm; the value of the last expression (awaited if it is a promise) comes back as JSON. */
  eval(code: string): Promise<Json>;
  /** Call a global function the code defined. */
  call(fn: string, ...args: Json[]): Promise<Json>;
  dispose(): void;
}

export class SandboxError extends Error {
  constructor(public kind: "permission" | "timeout" | "memory" | "script" | "disposed", message: string) {
    super(message);
    this.name = "SandboxError";
  }
}

export const DEFAULT_LIMITS: Required<SandboxLimits> = { memoryBytes: 16 << 20, stackBytes: 512 << 10, timeoutMs: 1000, wallMs: 30000 };

export function entryOf(e: HostEntry): { fn: HostFn; permission?: string } {
  return typeof e === "function" ? { fn: e } : e;
}

/** Names this sandbox may call: in the table, and its permission (if any) granted. */
export function grantedNames(o: Pick<SandboxOptions, "permissions" | "hostFunctions">): string[] {
  return Object.keys(o.hostFunctions).filter((n) => { const p = entryOf(o.hostFunctions[n]).permission; return !p || o.permissions.includes(p); });
}

/** Host side of every host call, on every backend: the permission check lives here, so a compromised realm cannot skip it. */
export function makeDispatcher(o: Pick<SandboxOptions, "permissions" | "hostFunctions">): (name: string, args: Json[]) => Promise<Json> {
  const granted = new Set(grantedNames(o));
  return async (name, args) => {
    if (!Object.prototype.hasOwnProperty.call(o.hostFunctions, name)) throw new SandboxError("permission", `no host function ${name}`);
    if (!granted.has(name)) throw new SandboxError("permission", `host function ${name} needs permission ${entryOf(o.hostFunctions[name]).permission}`);
    const r = await entryOf(o.hostFunctions[name]).fn(...args);
    return r === undefined ? null : r;
  };
}
