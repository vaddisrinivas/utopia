// Calendar conventions a person sets once (U017): the first weekday. Saved on the device like the other look choices.
export const WEEK_START_KEY = "utopia:weekStart"; // 0 Sunday … 6 Saturday
const saved = (k: string): string | null => { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } };
const day = (v: string | null, d: number) => (v !== null && /^[0-6]$/.test(v) ? +v : d);
/** The first day of the week, 0 Sunday to 6 Saturday (Sunday unless chosen). */
export const weekStart = (): number => day(saved(WEEK_START_KEY), 0);
/** Days since the week began for `date`, given the first weekday. */
export const sinceWeekStart = (date: Date, first = weekStart()): number => (date.getDay() - first + 7) % 7;
