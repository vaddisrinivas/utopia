// ADR 0069 (1,2,3): version handshake and forward-compatible envelopes. Pure.
import { Envelope, PROTOCOL, type Deprecation, type Hello, type Negotiate, type Welcome } from "../../../spec/v3/sync";

export const ours = (): number[] => Array.from({ length: PROTOCOL.current - PROTOCOL.min + 1 }, (_, i) => PROTOCOL.min + i);
/** Highest version both sides list. */
export const negotiate: Negotiate = (a, b) => a.filter((v) => b.includes(v)).sort((x, y) => y - x)[0];

/** Plain words (ADR 0064): which side is behind. */
export const updateNeeded = (theirs: readonly number[]): string =>
  Math.max(...theirs) < PROTOCOL.min ? "The other device is too old to sync. Update it, then try again." : "The other device is newer than this one. Update this device, then try again.";

/** Our reply to their hello: a welcome with the shared version and features both list, or "update needed". Unknown fields in `hello` are ignored. */
export function answer(hello: Hello, features: readonly string[] = [], mine: readonly number[] = ours()): { ok: true; welcome: Welcome } | { ok: false; message: string } {
  const version = negotiate(mine, hello.versions);
  if (version === undefined) return { ok: false, message: updateNeeded(hello.versions) };
  return { ok: true, welcome: { t: "welcome", version, features: features.filter((f) => hello.features.includes(f)) } };
}

/** A dropped version (past its announced release) is refused like an unshared one. */
export const withoutDropped = (versions: readonly number[], deprecations: readonly Deprecation[], release: string): number[] =>
  versions.filter((v) => !deprecations.some((d) => d.version === v && cmp(release, d.dropAfterRelease) > 0));
const cmp = (a: string, b: string) => { const [x, y] = [a, b].map((s) => s.split(".").map(Number)); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };

/** Parse an incoming frame. Unknown `t` and extra fields are kept (passthrough), never an error; only a non-envelope is dropped (undefined). */
export const readEnvelope = (raw: unknown): Envelope | undefined => { const r = Envelope.safeParse(raw); return r.success ? r.data : undefined; };
/** Re-send an envelope after editing known parts: unknown fields ride along unchanged. */
export const forward = (e: Envelope, patch: Partial<Envelope> = {}): Envelope => ({ ...e, ...patch });
