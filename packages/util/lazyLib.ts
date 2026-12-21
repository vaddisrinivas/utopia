// Fast start (ADR 0063): a library one feature needs stays out of the first load. `lazyLib(() => import("x"))` loads it in the background after Home is up
// (not on a saving or slow link), or at first use. `use()` is for sync callers (an app formula): before the library has loaded it starts the load and throws
// `Loading`, which the caller turns into its own "empty" answer once; the next call has the library.

/** Thrown by `use()` while the library is still on its way. */
export class Loading extends Error { constructor() { super("loading"); } }

type Connection = { saveData?: boolean; effectiveType?: string };
/** A saving or 2G/3G link: big optional downloads wait until someone asks for them. */
export const slowLink = (): boolean => {
  const c = (globalThis.navigator as unknown as { connection?: Connection } | undefined)?.connection;
  return !!c && (c.saveData === true || /^(slow-2g|2g|3g)$/.test(c.effectiveType ?? ""));
};

/** Run `job` once the page has loaded, `delay` ms later and the device is idle; `heavy` jobs skip a slow link. Never blocks first paint. */
export function afterHome(job: () => void, { heavy = false, delay = 800 }: { heavy?: boolean; delay?: number } = {}) {
  const run = () => { if (heavy && slowLink()) return; try { job(); } catch { /* an optional download that fails is tried again on use */ } };
  const idle = () => { const ric = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback; if (ric) ric(run, { timeout: 8000 }); else setTimeout(run, delay); };
  const doc = (globalThis as { document?: Document }).document;
  if (doc && doc.readyState !== "complete") globalThis.addEventListener("load", () => setTimeout(idle, delay), { once: true });
  else setTimeout(idle, delay);
}

const all = new Set<{ start: () => Promise<unknown> }>();
/** Load every lazy library now (tests, and a build that wants them all at once). */
export const preloadLibs = () => Promise.all([...all].map((l) => l.start()));

export function lazyLib<T>(load: () => Promise<T>) {
  let mod: T | undefined, p: Promise<T> | undefined;
  const start = () => (p ??= load().then((m) => (mod = m), (e) => { p = undefined; throw e; }));
  const lib = { start, get loaded() { return mod !== undefined; }, use(): T { if (mod === undefined) { void start().catch(() => undefined); throw new Loading(); } return mod; } };
  all.add(lib);
  afterHome(() => void start().catch(() => undefined), { heavy: true });
  return lib;
}
