import { log } from "../../device/log";

const failed = new Set<(e: unknown) => void>();
let missed: unknown; // a failure before the banner was listening
/** Every failed save, on any platform (a full disk, a full browser quota): the banner says so. */
export const saveFailed = (e: unknown) => void (log("", "save", "a save failed"), failed.size ? failed.forEach((f) => f(e)) : (missed = e));
export const onSaveFailed = (f: (e: unknown) => void) => {
  failed.add(f);
  if (missed !== undefined) f(missed), (missed = undefined);
  return () => void failed.delete(f);
};
