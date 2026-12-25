import { secretId } from "@utopia/util/id";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes } from "@noble/curves/utils.js";
import { keyOf } from "./sign";
import { canon } from "@utopia/util/json";
import { ls } from "@utopia/util/store";

// ADR 0047 part 1: capability tokens (auth.token). A UCAN-style token says "`aud` may run these capabilities, for this long", signed by `iss`'s device key.
// Root tokens are signed by a key the verifier trusts (the owner's devices); a delegated token names its parent in `prf` and may only narrow it.
// A token is a bearer pass until it expires or is revoked: whoever holds the text can use it. It does not hide data, and it is no stronger than the
// device key behind the root. Revocation travels in the synced snapshot (`revoked`): a nonce stays listed long after its token has ended (`kept`).
export type Token = { v: 1; iss: string; aud: string; att: { with: string; can: "run"; nb?: { app?: string; session?: string } }[]; exp: number; nbf: number; nnc: string; prf?: string[]; sig: string };
export const DAY = 864e5, MAX_TTL = 7 * DAY, MAX_DEPTH = 4;
export type Scope = { app?: string; session?: string };
export type Verified = { ok: true; att: Token["att"]; iss: string; aud: string; root: string; exp: number } | { ok: false; text: string };

/** Whose keys start a chain of passes on this device: set once by the library to this person's devices (and the shares they own), so a call that names no roots still has some. Empty until then: every pass is refused. */
export const trust = { roots: (): readonly string[] => [] };

const body = (t: Omit<Token, "sig">) => new TextEncoder().encode(canon(t));
const nonce = () => secretId(12);
const bad = (text: string) => ({ ok: false as const, text });
const REVOKED = "utopia:revoked";

/** The 2000 whose passes end last. The clock has no say: after a wrong one a withdrawn pass would work again. */
const kept = (all: Record<string, number>) => Object.fromEntries(Object.entries(all).filter(([, e]) => typeof e === "number").sort((a, b) => b[1] - a[1]).slice(0, 2000));
/** Revoked token nonces, each with the time its token ends. Grow-only: a sync merge unions it. */
export const revoked = {
  /** True when the stored list can't be read: every pass is refused (verify) and the raw value is kept, until a sync brings a good one. */
  broken: (): boolean => { const r = ls().getItem(REVOKED); if (r === null) return false; try { const v = JSON.parse(r); return !v || typeof v !== "object" || Array.isArray(v); } catch { return true; } },
  list: (): Record<string, number> => { try { return Object.fromEntries(Object.entries(JSON.parse(ls().getItem(REVOKED) ?? "{}") as Record<string, number>).filter(([, e]) => typeof e === "number")); } catch { return {}; } },
  take: (more: Record<string, number> | undefined) => { if (revoked.broken() || !more || typeof more !== "object") return; ls().setItem(REVOKED, JSON.stringify(kept({ ...more, ...revoked.list() }))); },
};
/** Refuse this token (and, through it, everything delegated from it) from now on, on every device after the next sync. */
export const revoke = (token: string) => { const t = parse(token); if (t) revoked.take({ [t.nnc]: t.exp }); };

const parse = (s: string): Token | null => { try { const t = JSON.parse(s) as Token; return t && t.v === 1 && typeof t.sig === "string" && Array.isArray(t.att) && t.att.length > 0 && typeof t.exp === "number" && typeof t.nbf === "number" && typeof t.nnc === "string" && t.iss && t.aud ? t : null; } catch { return null; } };

/** Does grant pattern `have` ("app.action", "app.*" or "*") cover capability `want`? */
const covers = (have: string, want: string) => have === want || have === "*" || (have.endsWith(".*") && want.startsWith(have.slice(0, -1)));

/**
 * Sign a token for `to`. `secret` is the issuing device's key; `caps` are capability names ("notes.add", "notes.*"); `scope` adds an app and/or session limit;
 * `ttl` is milliseconds (default one day, at most seven). With `parent`, the issuer is the parent's audience and may only narrow: caps, scope and end time are
 * checked when the token is verified, and a minted token that widens is rejected there.
 */
export function mint(o: { secret: string; to: string; caps: string[]; scope?: Scope; ttl?: number; parent?: string; now?: number }): string {
  const now = o.now ?? Date.now(), ttl = Math.min(o.ttl ?? DAY, MAX_TTL);
  if (!(ttl > 0) || !o.caps.length) throw new Error("a token needs at least one capability and a time above zero");
  const nb = o.scope && (o.scope.app || o.scope.session) ? { ...(o.scope.app && { app: o.scope.app }), ...(o.scope.session && { session: o.scope.session }) } : undefined;
  const t = { v: 1 as const, iss: keyOf(o.secret), aud: o.to, att: o.caps.map((c) => ({ with: c, can: "run" as const, ...(nb && { nb }) })), exp: now + ttl, nbf: now, nnc: nonce(), ...(o.parent && { prf: [o.parent] }) };
  return JSON.stringify({ ...t, sig: bytesToHex(ed25519.sign(body(t), hexToBytes(o.secret))) });
}

const sigOk = (t: Token) => { try { const { sig, ...rest } = t; return ed25519.verify(hexToBytes(sig), body(rest), hexToBytes(t.iss)); } catch { return false; } };
const within = (c: Token, p: Token) => c.exp <= p.exp && c.nbf >= p.nbf && c.att.every((a) => p.att.some((b) => covers(b.with, a.with) && (!b.nb?.app || b.nb.app === a.nb?.app) && (!b.nb?.session || b.nb.session === a.nb?.session)));

/**
 * Is this token good now? `roots`: the keys that may start a chain (the owner's devices). Checks, for the token and every proof behind it: the signature, the
 * time window and the seven-day limit, revocation, that each child was issued by its parent's audience, and that no child widens its parent. `aud`, if given,
 * must be who the token names. Refusals are plain words, one per cause.
 */
export function verify(token: string, o: { roots: readonly string[]; aud?: string; now?: number; revoked?: Record<string, number> }): Verified {
  const now = o.now ?? Date.now(), gone = o.revoked ?? revoked.list();
  if (!o.revoked && revoked.broken()) return bad("The list of revoked passes can't be read, so no pass is trusted until it syncs again");
  const walk = (s: string, depth: number): { t: Token; root: string } | string => {
    const t = parse(s);
    if (!t || depth > MAX_DEPTH || (t.prf?.length ?? 0) > 1) return "This pass isn't one Utopia can read.";
    if (!sigOk(t)) return "This pass was changed or signed by someone else.";
    if (t.exp - t.nbf > MAX_TTL) return "This pass lasts longer than a week, which isn't allowed.";
    if (now >= t.exp) return "This pass has expired: ask for a new one.";
    if (now < t.nbf) return "This pass isn't valid yet.";
    if (t.nnc in gone) return "This pass was withdrawn.";
    if (!t.prf?.length) return o.roots.includes(t.iss) ? { t, root: t.iss } : "This pass wasn't issued by one of your devices.";
    const p = walk(t.prf[0], depth + 1);
    if (typeof p === "string") return p;
    return p.t.aud !== t.iss || !within(t, p.t) ? "This pass tries to allow more than the one it came from." : { t, root: p.root };
  };
  const r = walk(token, 0);
  if (typeof r === "string") return bad(r);
  if (o.aud && r.t.aud !== o.aud) return bad("This pass was made for someone else.");
  return { ok: true, att: r.t.att, iss: r.t.iss, aud: r.t.aud, root: r.root, exp: r.t.exp };
}

/** May this verified token run `cap` ("app.action"), in `session` if it names one? Each grant is judged with its own limits. */
export const allows = (v: Extract<Verified, { ok: true }>, cap: string, session?: string): string | null => {
  const here = v.att.filter((a) => covers(a.with, cap));
  if (!here.length) return `This pass doesn't allow ${cap}.`;
  if (here.some((a) => (!a.nb?.app || a.nb.app === cap.slice(0, cap.indexOf("."))) && (!a.nb?.session || a.nb.session === session))) return null;
  return here.some((a) => a.nb?.app && a.nb.app !== cap.slice(0, cap.indexOf("."))) ? "This pass is for a different app." : "This pass is for a different session.";
};
