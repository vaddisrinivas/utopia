/** The device-local calendar day (YYYY-MM-DD) of `ms` (default now), using the zone offset in force at `ms`. */
export const localDay = (ms: number = Date.now()) => new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

/** The UTC calendar day (YYYY-MM-DD) of a time. Quota/ledger keys use this; it rolls over at UTC midnight, unlike localDay. */
export const utcDay = (t: number | Date = Date.now()) => new Date(t).toISOString().slice(0, 10);
/** Two-digit zero pad. */
export const pad2 = (n: number | string) => String(n).padStart(2, "0");
/** The device-local calendar day (YYYY-MM-DD) of a Date, read from its local getters. */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** "HH:MM" from minutes since midnight. */
export const hhmm = (mins: number) => `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;
