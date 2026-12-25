// Which app Utopia is locked to (device/lock.ts sets it and checks the exit code); runlink only needs to know the app (ADR 0097).
import { heldBy, ruledApp } from "@utopia/net/rules";
import { tryParse } from "@utopia/util/json";
export const LOCK_KEY = "utopia:lock";
/** The stored lock record (the one read of LOCK_KEY; device/lock.ts types it), or null when absent, unparsable or no storage. */
export const readLock = (): { app?: string; pin?: unknown } | null => {
  return tryParse(globalThis.localStorage?.getItem(LOCK_KEY), null);
};
/** Shown instead of any app on a device locked as lost (the app frame draws it). */
export const HELD_APP = "sys-held";
/** The one app Utopia shows, if any: locked as lost, then what the manager's rules say (ADR 0172), then the person's own choice. */
export const lockedApp = (): string | null => (heldBy() ? HELD_APP : ruledApp() ?? readLock()?.app ?? null);
