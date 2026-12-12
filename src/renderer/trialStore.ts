// The storage side of a trial, free of theme imports so theme.ts can settle one before it reads its keys.
export type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
export const TRIAL_KEY = "utopia:trial";
export type Trial = { until: number; prev: Record<string, string | null> };
export const readTrial = (s: Store): Trial | null => { try { const t = JSON.parse(s.getItem(TRIAL_KEY) ?? ""); return t && typeof t.until === "number" && t.prev ? t : null; } catch { return null; } };
const put = (s: Store, k: string, v: string | null) => (v === null ? s.removeItem(k) : s.setItem(k, v));
/** Put everything on trial back as it was. */
export function revertTrial(s: Store): boolean { const t = readTrial(s); if (!t) return false; for (const [k, v] of Object.entries(t.prev)) put(s, k, v); s.removeItem(TRIAL_KEY); return true; }
/** At app start: a trial whose time ran out without being kept reverts, so a bad look (unreadable, wrong language) never outlasts its 30 seconds. */
export const settleTrial = (s: Store, now = Date.now()): boolean => { const t = readTrial(s); return !!t && now >= t.until && revertTrial(s); };
