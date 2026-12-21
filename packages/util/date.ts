/** The device-local calendar day (YYYY-MM-DD) of `ms` (default now), using the zone offset in force at `ms`. */
export const localDay = (ms: number = Date.now()) => new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
