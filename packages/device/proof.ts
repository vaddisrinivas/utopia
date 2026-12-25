import { canCheck, check } from "@utopia/sync/applock";
import { UserError, w } from "@utopia/util/say";

/** "ask": this device's own unlock. "recoveryKey": the person types the valid recovery key instead. "notHere": only on a device that has an unlock. */
export type Need = "ask" | "recoveryKey" | "notHere";
/**
 * What only the person themselves may do (ADR 0172), and what it takes where there is NO unlock: a browser without a passkey, a phone without a screen lock. With one it is always "ask".
 * "recovery": making a recovery key or typing one in to keep; "handCode": giving the sync code to a device nearby; "whichList": saying which of two device lists is right.
 * This table is the whole rule.
 */
export const WITHOUT = {
  approve: "recoveryKey", remove: "recoveryKey", recovery: "recoveryKey", keysOff: "recoveryKey", changeCode: "recoveryKey", handCode: "recoveryKey", whichList: "recoveryKey",
  lock: "notHere", unlock: "notHere", erase: "notHere",
} as const satisfies Record<string, Need>;
export type Act = keyof typeof WITHOUT;
export const needs = (act: Act, unlock: boolean): Need => (unlock ? "ask" : WITHOUT[act]);

export const NOT_HERE = () => w("This device or browser has no unlock of its own. Do it on your phone or Mac, or set a screen lock first.");
/** What it takes here, without a prompt: for the screen, before it offers a button. */
export const needsHere = async (act: Act): Promise<Need> => needs(act, await canCheck());
/**
 * Asks, each time anew: Face ID, fingerprint, passcode, the Mac's Touch ID or password, or an own passkey. It comes back only when the step may go on; "recoveryKey" means
 * the caller still has to ask for that one and check it. Otherwise it throws a sentence for the person.
 */
export async function prove(act: Act, why: string): Promise<"yes" | "recoveryKey"> {
  const n = await needsHere(act);
  if (n === "notHere") throw new UserError(NOT_HERE());
  if (n === "ask" && !(await check(why))) throw new UserError("It didn't open: try again.");
  return n === "ask" ? "yes" : n;
}
/** For what nobody may be shut in by (leaving, the exit from one app): a device without any check says yes. */
export const isMe = async (why: string) => !(await canCheck()) || check(why);
