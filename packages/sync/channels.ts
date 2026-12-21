import { verify, type Signature } from "@utopia/spec/sign";

// Release channels for things fetched at runtime (tool pack, catalog), H089: a signed pointer file per channel names the version to use.
// {channel, version, at, min?, deny?, signature}. `at` only goes forward, so an old pointer can't be replayed; `deny` lists versions to stop using
// (a kill switch), `min` is the oldest version still allowed. A rollback is a NEW pointer (later `at`) naming the older version.
export type Pointer = { channel: "stable" | "beta"; version: string; at: number; min?: string; deny?: string[]; signature?: Signature };
export type Seen = { version: string; at: number };

const cmp = (a: string, b: string) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };
export const older = (a: string, b: string) => cmp(a, b) < 0;

/** What to use: the pointer's version if it is signed by `key`, for this channel, not older than the last pointer seen, and not denied; `null` plus a reason otherwise (keep what you have). */
export function choose(p: Pointer, key: string, channel: Pointer["channel"], last?: Seen): { use: string; reason?: undefined } | { use: null; reason: string } {
  if (verify(p) !== key) return { use: null, reason: "the pointer isn't signed by the publisher" };
  if (p.channel !== channel) return { use: null, reason: `that pointer is for ${p.channel}` };
  if (last && p.at < last.at) return { use: null, reason: "that pointer is older than the one already seen" };
  if (p.deny?.includes(p.version)) return { use: null, reason: `${p.version} is on its own deny list` };
  return { use: p.version };
}
/** Is a version already in use still allowed by the newest pointer? False means: stop using it (and fall back to the pointer's version). */
export const stillAllowed = (current: string, p: Pointer) => !p.deny?.includes(current) && !(p.min && older(current, p.min));
