import { log } from "@utopia/net/log";
import { UserError } from "@utopia/util/say";

const failed = new Set<(e: unknown) => void>();
let missed: unknown; // a failure before the banner was listening
/** A full browser quota or disk: the one failure a person can fix (free space), so it becomes a UserError. The old value is still stored (setItem threw before changing it); the new one stays in memory for this visit. */
const isFull = (e: unknown) => (e as Error)?.name === "QuotaExceededError" || (e as { code?: number })?.code === 22 || /quota|no space/i.test(String((e as Error)?.message)); // error-ok: a detector (decides which sentence), says nothing itself
/** The error to show for a failed write: a full device is said as that, any other stays as it is. */
export const asFull = (raw: unknown) => (isFull(raw) && !(raw instanceof UserError) ? new UserError("Storage is full: free some space and try again") : raw);
/** Every failed save, on any platform (a full disk, a full browser quota): the banner says so. */
export const saveFailed = (raw: unknown) => {
  const e = asFull(raw);
  log("", "save", "a save failed");
  if (failed.size) failed.forEach((f) => f(e));
  else missed = e;
};
export const onSaveFailed = (f: (e: unknown) => void) => {
  failed.add(f);
  if (missed !== undefined) f(missed), (missed = undefined);
  return () => void failed.delete(f);
};
