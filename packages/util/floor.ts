// The form of the data on this device, and the newest form this code reads (ADR 0174). Code older than the data writes nothing and
// says so: after an update falls back to an older copy, or a new install is given an older one.
import { ls } from "./store";

export const FLOOR = "utopia:floor";
/** Read first, write one release later: this goes up one release before anything writes the new form. */
export const READS = 1;
/** Missing is 1. Anything that isn't a whole number counts as too new. */
export const floorOf = (v: string | null | undefined): number => (v == null ? 1 : /^[1-9]\d{0,8}$/.test(v) ? Number(v) : Infinity);
export const tooNew = (floor: string | null | undefined = ls()?.getItem(FLOOR)) => floorOf(floor) > READS;
let waits = (): boolean => false;
/** Phones, the first start after an install: native/firstStart.ts says for how long. */
export const waitsWhile = (f: () => boolean) => void (waits = f);
export const waiting = () => waits();
/** Nothing runs and nothing is written: code older than its data, or the signed version not here yet. */
export const shut = () => tooNew() || waits();
// What a lock or an erase writes passes: a device can always be locked and erased. Removing is never refused.
const PASSES = /^utopia:(held|orders|packet|lockNames|phonefind|wiped|erased|stayOut|tried|erasing(:.*)?)$/;
/** The bolt: the store refuses this write. */
export const bolted = (key: string) => key !== FLOOR && !PASSES.test(key) && shut();
