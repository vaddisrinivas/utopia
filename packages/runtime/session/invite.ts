// One invite for any session (docs/decisions/0044-one-invite.md): signed by the inviter, sealed with a key from its short code, short-lived, and it grants nothing past a knock:
// the owner approves each member. A QR, a link and a nearby advertisement are these same bytes. The old `utopia-share:` links and live codes are read as invites too.
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/curves/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { z } from "zod";
import type { sessionInvite } from "../../../contracts/schemas";
import { keyOf } from "@utopia/spec/sign";
import { canon } from "@utopia/util/json";
import { open, seal } from "@utopia/runtime/session/sync";

export type Invite = z.infer<typeof sessionInvite> & { /** read from an old share link or live code: unsigned, never expires */ legacy?: true };
const PREFIX = "utopia-invite:", te = new TextEncoder(), FOREVER = Number.MAX_SAFE_INTEGER;
export const BAD = "That isn't a Utopia share link or invite code";

// ---- the short code: 60 bits, from an alphabet with no I, L, O or U, shown as ABCD-EFGH-JKMN (ADR 0032)
const ALPHA = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const newLiveCode = () => Array.from(randomBytes(12), (b) => ALPHA[b % 32]).join("");
const tidy = (s: string) => s.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
export const showCode = (code: string) => code.match(/.{4}/g)!.join("-");
/** An old live code: `utopia-live:<relay>#ABCD-EFGH-JKMN` or the bare dashed code (the relay then is the reader's own). Null when it is neither. */
export function parseLive(text: string): { relay: string; code: string } | null {
  const m = /^(utopia-live:)?(?:(https?:\/\/[^\s#]+)#)?([0-9A-Za-z]{4}-?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4})$/.exec(text.trim());
  if (!m || (!m[1] && (m[2] || !m[3].includes("-")))) return null;
  const code = tidy(m[3]);
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(code) ? { relay: m[2] ?? "", code } : null;
}

// ---- the short share code (ABCD-EFGH, ADR 0097): 8 symbols of 32 (no 0, O, 1, I) = 40 bits; sync/shortcode.ts resolves it through the relay
const SHORT = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const newShortCode = () => Array.from(randomBytes(8), (b) => SHORT[b % 32]).join("");
export const showShort = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;
/** What a person typed or scanned, any case, with spaces or dashes: the 8 symbols, or null. */
export const readShort = (s: string) => { const c = s.toUpperCase().replace(/[\s-]/g, ""); return c.length === 8 && [...c].every((ch) => SHORT.includes(ch)) ? c : null; };
/** The https URL a camera opens: the code rides in the fragment, which no server sees. */
export const shortLink = (domain: string, code: string) => `https://${domain}/open#${showShort(code)}`;
/** The code in a link, or in the bare text. */
export const shortOf = (s: string) => readShort(s.trim().replace(/^https?:\/\/[^\s#]+#/i, ""));

export const sign = (secret: string, what: string) => bytesToHex(ed25519.sign(te.encode(what), hexToBytes(secret)));
export const holds = (key: unknown, s: unknown, what: string) => { try { return ed25519.verify(hexToBytes(s as string), te.encode(what), hexToBytes(key as string)); } catch { return false; } };
const sealKey = (code: string) => sha256(te.encode(`utopia-invite/key/${tidy(code)}`));

/** An invite sealed with its code, as a link. */
export const pack = (code: string, invite: Invite) => `${PREFIX}${showCode(code)}~${seal(sealKey(code), invite)}`;
export type Make = Pick<Invite, "session" | "app" | "role" | "transport"> & Partial<Pick<Invite, "relay" | "name">> & { secret: string; code?: string; ttl?: number; now?: number };
/** An invite signed with `secret`, and the link that carries it sealed with its code (default life 15 minutes; once only for an editor or more). */
export function make(o: Make): { code: string; text: string; invite: Invite } {
  const code = o.code ?? newLiveCode(), many = o.role === "viewer" || o.role === "spectator";
  const body = { v: 1 as const, id: bytesToHex(randomBytes(8)), session: o.session, app: o.app, role: o.role, transport: o.transport, ...(o.relay && { relay: o.relay }), from: keyOf(o.secret), ...(o.name && { name: o.name }), exp: (o.now ?? Date.now()) + (o.ttl ?? 15 * 60_000), ...(!many && { uses: 1 }) };
  const invite: Invite = { ...body, sig: sign(o.secret, canon(body)) };
  if (body.uses) keep({ ...made(), [body.id]: { uses: body.uses, exp: body.exp, n: 0 } });
  return { code, text: pack(code, invite), invite };
}

// ---- `uses`: the inviter's device counts who got in on each invite it made (an invite for a viewer or spectator has no limit and is not counted)
const LEDGER = "utopia:invites", ls = () => globalThis.localStorage;
type Made = Record<string, { uses: number; exp: number; n: number }>;
const made = (now = Date.now()): Made => { try { return Object.fromEntries(Object.entries(JSON.parse(ls().getItem(LEDGER) ?? "{}") as Made).filter(([, e]) => e.exp > now)); } catch { return {}; } };
const keep = (m: Made) => { try { ls().setItem(LEDGER, JSON.stringify(m)); } catch { /* no storage here (a test, a worker): uses aren't counted */ } };
/** Counts one person let in on this invite. Throws once its uses are gone or its time is up; an invite this device didn't make (an old link, another device's) isn't counted. */
export function spend(id: string, now = Date.now()) {
  const all = made(now), e = all[id];
  if (!e) { if (made(0)[id]) throw new Error("That invite has expired: ask for a new one"); return; }
  if (e.n >= e.uses) throw new Error("That invite was already used: ask for a new one");
  keep({ ...all, [id]: { ...e, n: e.n + 1 } });
}

/** What a link, QR or pasted code says. Throws for anything else, a forged or changed invite, and an expired one. */
export function read(text: string, now = Date.now()): Invite {
  const t = text.trim().replace(/^https?:\/\/[^\s#]+#(?=utopia-invite:)/i, ""), m = /^utopia-invite:([0-9A-Za-z-]{12,14})~([0-9a-f]+)$/.exec(t);
  if (m) {
    let i: Invite;
    try { i = open(sealKey(m[1]), m[2]) as Invite; } catch { throw new Error(BAD); }
    const { sig, legacy: _, ...body } = i ?? {};
    if (!i || typeof i.session !== "string" || !i.session || !holds(i.from, sig, canon(body))) throw new Error(BAD);
    if (!(i.exp > now)) throw new Error("That invite has expired: ask for a new one");
    return i; // an invite grants a knock and nothing more: the owner's approval is what mints the guest's pass (shared.ts `passes`, ADR 0047)
  }
  const j = t.startsWith("utopia-share:") ? safe(t.slice(13)) : {}, live = parseLive(t), base = { v: 1 as const, id: "legacy", exp: FOREVER, sig: "", legacy: true as const };
  if (["relay", "code", "app", "owner"].every((k) => typeof j[k] === "string" && j[k])) return { ...base, session: `${j.owner}.${j.code}`, app: String(j.app), role: "viewer", transport: "eventual", relay: String(j.relay), from: String(j.owner) };
  if (live) return { ...base, session: live.code, app: "live", role: "player", transport: "realtime", ...(live.relay && { relay: live.relay }), from: "" };
  throw new Error(BAD);
}
const safe = (s: string): Record<string, unknown> => { try { return JSON.parse(s) ?? {}; } catch { return {}; } };
