/** The shell's words and locale for the runtime and runner, which must not import the shell (the check tool and the headless runner load them without expo). The app sets `hook` once at start (app/_layout.tsx); until then English and the device locale. */
type Vars = Record<string, string | number | undefined>;
export const hook = {
  w: (s: string, v: Vars = {}) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? "")),
  locale: (): string | undefined => undefined,
  nm: (p?: { name?: string } | null, or = "") => p?.name ?? or,
};
export const w = (s: string, v?: Vars) => hook.w(s, v);
export const locale = () => hook.locale();
export const nm = (p?: { name?: string } | null, or = "") => hook.nm(p, or);
