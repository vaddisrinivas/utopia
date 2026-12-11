// The Mac app (desktop/mac) gives its own pages window.utopiaMac (shim.js → bridge.swift); browsers and phones have none.
// P24 and P26 route notifications, print, folders and sign-in through it when it's there; T6 asks it to unlock a locked app (LAContext), once the app has the op.

/** Ops the Mac app knows. Its ping lists the ones that work in that build; the rest answer "not yet". */
export type MacOp = "ping" | "notify" | "print" | "nearby" | "signIn" | "pickFolder" | "folderList" | "folderRead" | "folderWrite" | "folderRemove" | "unlock" | "ocr";
export type Mac = { version: string; ops: string[]; has(op: MacOp): boolean; call<T = unknown>(op: MacOp, args?: object): Promise<T> };
type Shim = { call(op: string, args?: object): Promise<unknown> };

let found: Promise<Mac | null> | undefined;
/** The Mac app's bridge, or null. One ping per launch; a refused ping (not the app's own page) counts as none. */
export const mac = () =>
  (found ??= (async () => {
    const b = (globalThis as { utopiaMac?: Shim }).utopiaMac;
    const p = (await b?.call("ping").catch(() => null)) as { version: string; ops: string[] } | null | undefined;
    return b && Array.isArray(p?.ops) ? { ...p!, has: (op: MacOp) => p!.ops.includes(op), call: <T>(op: MacOp, args?: object) => b.call(op, args) as Promise<T> } : null;
  })());
