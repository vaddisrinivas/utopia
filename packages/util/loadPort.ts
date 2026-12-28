// Code a lower package runs but may not import (the package cycle, ADR 0097): whoever owns it says how to load it, as it loads itself, so it is
// still loaded only when used. Unset is an error: an erase must never pass for "nothing to erase".
type Loads = {
  erase: () => Promise<{ eraseAll: () => Promise<string[]>; goOnErasing: () => Promise<unknown>; eraseWorkspace: (ws: string) => Promise<string[]> }>;
  startOver: () => Promise<{ comeOver: (to: { relay: string; code: string }) => Promise<boolean> }>;
  backup: () => Promise<{ renewSeal: (text: string) => string }>;
  // the AR part (ADR 0208): whether this phone can do it, and its screen (kit/components/scene3dBar.tsx has the type)
  arView: () => Promise<{ arSupport: () => Promise<"ready" | "install" | "no"> }>;
  arScreen: () => Promise<{ default: unknown }>;
};
const loads: Partial<Loads> = {};
export const setLoads = (l: Partial<Loads>): void => void Object.assign(loads, l);
export const load = <K extends keyof Loads>(k: K): ReturnType<Loads[K]> => {
  const f = loads[k];
  if (!f) throw new Error(`${k} used before the file that owns it loaded: import packages/native/device.ts, packages/device/device.ts and src/parts first (the shell and test/setup do)`); // error-ok: a programming fault: an import is missing
  return f() as ReturnType<Loads[K]>;
};
