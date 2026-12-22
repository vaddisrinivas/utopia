// Which app Utopia is locked to (device/lock.ts sets it and checks the exit code); runlink only needs to know the app (ADR 0097).
import { tryParse } from "@utopia/util/json";
export const LOCK_KEY = "utopia:lock";
/** The stored lock record (the one read of LOCK_KEY; device/lock.ts types it), or null when absent, unparsable or no storage. */
export const readLock = (): { app?: string; pin?: unknown } | null => {
  return tryParse(globalThis.localStorage?.getItem(LOCK_KEY), null);
};
/** The one app Utopia shows, if any. */
export const lockedApp = (): string | null => readLock()?.app ?? null;
