import { APPS, CAPS } from "./apps.gen";
/** A system app's package (apps/system/<id>.utopia.json), fetched on first `load()` (PERF3: each is its own chunk, so only Home, its layout and Navigation are in the first bundle); `get()` throws before that. */
export type SysPkg = { utopia: { capabilities?: string[] } };
export type Lazy = { load(): Promise<void>; get(): SysPkg; ready(): boolean; caps: string[] };
const LOADED = new Map<string, SysPkg>();
const fetchApp = async (id: string) => { if (!LOADED.has(id)) LOADED.set(id, (await APPS[id]()).default as SysPkg); };
export const lazyApp = (id: string): Lazy => ({
  load: () => fetchApp(id),
  get: () => { const p = LOADED.get(id); if (!p) throw new Error(`System app ${id} is not loaded yet`); return p; },
  ready: () => LOADED.has(id), caps: CAPS[id],
});
/** Every system app at once (tests and the build's checks read any of them synchronously). */
export const loadAllSysApps = () => Promise.all(Object.keys(APPS).map(fetchApp)).then(() => undefined);
