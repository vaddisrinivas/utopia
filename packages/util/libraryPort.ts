import { tell } from "./changes";
import { w } from "./say";

// The app library as a port (ADR 0097): packages below the device layer reach the library through here, so they need not import packages/device (which sits on top of
// them). device.ts registers the real one as it loads; its members are typed by the merge below, not by an import.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface LibraryPort {}

let impl: LibraryPort | null = null;
/** device.ts hands over the real library at load. */
export const setLibrary = (l: LibraryPort): void => { impl = l; };

const real = (): LibraryPort => { if (!impl) throw new Error("library used before packages/device/device.ts loaded: import it first (the shell and test/setup do)"); return impl; };
/** The same object device.ts exports as `library`, reached without importing the device package. */
export const library: LibraryPort = new Proxy({} as LibraryPort, {
  get: (_t, k) => Reflect.get(real(), k),
  has: (_t, k) => Reflect.has(real(), k),
  ownKeys: () => Reflect.ownKeys(real()),
  getOwnPropertyDescriptor: (_t, k) => { const d = Reflect.getOwnPropertyDescriptor(real(), k); return d && { ...d, configurable: true }; },
});

/** The ids of Utopia's own screens: each adds itself as it registers (src/shell/capabilities.ts), but for these, which register late or never. No app may take one. */
export const screens = new Set(["held", "genui", "home", "nav", "debug", "design", "eval", ...["car", "desktop", "phone", "tablet", "tv", "watch"].map((d) => `bootstrap-${d}`)].map((id) => `sys-${id}`));
/** Is this Utopia's own, with its rights? An app a person kept from 2.8.7 may have such an id too: what is in the library is an app like any other. */
export const isOurs = (id: string): boolean => id.startsWith("sys-") && (screens.has(id) || !impl?.get(id));

/** What an app older than its data says, on its screen and wherever a write is refused. */
export const onlyRead = (name: string) => w("{name} can only be read here, because its data comes from a newer version: update Utopia to make changes", { name });
/** The same for one whose newer copy was refused for who signed it: no update of Utopia helps there. */
export const refusedCopy = (name: string) => w("{name} can only be read here, because a newer copy from your other device was refused: the inbox says why", { name });
/** An app and data of two forms that came, or would end up, on one id. */
export const noFit = (name: string) => w("{name} and this data don't fit together: one of them is from a newer version. Nothing was changed", { name });

/** What the write door answers: stored (or nothing to change), or refused with the words to say. */
export type Written = { ok: true } | { ok: false; text: string };
type Store<D> = { data: (id: string) => D | undefined; save: (id: string, data: D) => boolean | void; get: (id: string) => { name: string } | null };
/**
 * The one write door (`library.change`). `edit` gets the data as it is now (`start()` when nothing is saved yet) and answers only the
 * fields it changes, or nothing: a field it doesn't name stays. Screens are told once, after it is stored.
 */
export function changeIn<D extends object>(lib: Store<D>, id: string, edit: (now: D) => Partial<D> | void, start?: () => D): Written {
  const was = lib.data(id), name = lib.get(id)?.name ?? id, locked = !!was && "$locked" in was;
  if (locked) return { ok: false, text: w("{name} is locked", { name }) };
  const now = was ?? start?.() ?? ({} as D), patch = edit(now);
  if (!patch) return { ok: true };
  const next = { ...now, ...patch } as D, text = JSON.stringify(next);
  if (text === JSON.stringify(was)) return { ok: true };
  const full = { ok: false as const, text: w("Nothing was saved in {name}: what you had is kept", { name }) };
  try {
    if (lib.save(id, next) === false) return full;
  } catch (e) {
    if (JSON.stringify(lib.data(id)) === text) throw e; // stored: what failed came after
    return { ok: false, text: (e as Error).message };
  }
  tell();
  return { ok: true };
}
