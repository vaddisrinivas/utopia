// The native bridge as a port (ADR 0097): device/chat.ts dictates and speaks through it without importing packages/native; native/device.ts registers the real one as it loads.
type Native = (kind: string, args: unknown, app?: string) => Promise<unknown>;
let impl: Native | null = null;
export const setNative = (f: Native): void => { impl = f; };
export const native: Native = (...a) => { if (!impl) throw new Error("native used before packages/native/device.ts loaded: import it first (the shell and test/setup do)"); return impl(...a); };
