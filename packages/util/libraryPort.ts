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
