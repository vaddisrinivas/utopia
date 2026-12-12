// Calendar conventions a person sets once (U017): the first weekday, the weekend, and the month a fiscal year starts. Saved on the device like the other look choices.
export const WEEK_START_KEY = "utopia:weekStart"; // 0 Sunday … 6 Saturday
export const WEEKEND_KEY = "utopia:weekend"; // "0,6" (days, comma-separated)
export const FISCAL_KEY = "utopia:fiscalStart"; // 1 January … 12 December
const saved = (k: string): string | null => { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } };
const day = (v: string | null, d: number) => (v !== null && /^[0-6]$/.test(v) ? +v : d);
/** The first day of the week, 0 Sunday to 6 Saturday (Sunday unless chosen). */
export const weekStart = (): number => day(saved(WEEK_START_KEY), 0);
/** Weekend days, as day numbers (Saturday and Sunday unless chosen). */
export const weekend = (): number[] => { const v = saved(WEEKEND_KEY); const d = v ? v.split(",").filter((x) => /^[0-6]$/.test(x)).map(Number) : []; return d.length ? [...new Set(d)].sort() : [0, 6]; };
export const isWeekend = (date: Date): boolean => weekend().includes(date.getDay());
/** Days since the week began for `date`, given the first weekday. */
export const sinceWeekStart = (date: Date, first = weekStart()): number => (date.getDay() - first + 7) % 7;
/** The fiscal year a date falls in, named by the calendar year it ends in (a year starting in April 2026 is FY2027), January start → the calendar year. */
const fiscalStart = (): number => { const m = +(saved(FISCAL_KEY) ?? 1); return m >= 1 && m <= 12 ? m : 1; };
export const fiscalYear = (date: Date, start = fiscalStart()): number => (start > 1 && date.getMonth() + 1 >= start ? date.getFullYear() + 1 : date.getFullYear());
