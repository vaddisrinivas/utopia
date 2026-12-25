// A short share code (ABCDE-FGHJK) that stands for one or more relay-share invites. The invite stays the payload; the code is only how it is found:
// the relay holds the invites SEALED with a key from the code, in a /signal room named from the code, so the code is never sent.
// 10 symbols of a 32-letter alphabet (no 0, O, 1, I) = 50 bits; room and key both come from argon2id of the code. A code lives at most one relay-room life (2 h) and opens once.
import { argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { newShortCode, readShort, shortLink, shortOf, showShort } from "@utopia/runtime/session/invite";
import { open, seal } from "@utopia/runtime/session/sync";
import { UserError } from "@utopia/util/say";
import { httpMail, MailError, type Mail } from "./live";

export { newShortCode, readShort, shortLink, shortOf, showShort };
const BOX = "h", utf8 = (s: string) => new TextEncoder().encode(s);
export const CODE_TTL = 2 * 3_600_000; // the relay forgets a room after 2 hours whatever we ask
export const CODE_MAX = 6_000; // characters of invites one code carries: the relay takes a letter of 8 KB sealed
/** The relay's mailbox for a code: its room is a hash of `short/<code>` (live.ts), so the code itself never leaves the device. */
export const shortMail = (relay: string) => (code: string): Mail => httpMail(relay, `short2/${bytesToHex(part(code, "room", 16))}`, undefined, 0);
const masters = new Map<string, Uint8Array>(); // argon2id is slow on purpose, and a share needs it for the room and again for the key
function part(code: string, label: "room" | "key", length: number) {
  let m = masters.get(code);
  if (!m) masters.set(code, (m = argon2id(code, "utopia-short-v2", { m: 12288, t: 3, p: 1, dkLen: 32 })));
  return hkdf(sha256, m, undefined, utf8(`utopia-short/v2/${label}`), length);
}
const keyFor = (code: string) => part(code, "key", 32);
/** Leaves the invites under a fresh code and returns it. */
export async function putShort(mailFor: (code: string) => Mail, invites: string[], now = Date.now()): Promise<string> {
  if (invites.join("").length > CODE_MAX) throw new UserError("That is too much to carry in one code: share fewer apps at once, or send each app's link");
  const code = newShortCode(), mail = mailFor(code);
  try { await mail.make(); await mail.post(BOX, BOX, seal(keyFor(code), { v: 1, invites, exp: now + CODE_TTL })); } catch (e) { throw down(e); }
  return code;
}
const down = (e: unknown) => new UserError(e instanceof MailError && !e.gone ? "{why}. Check the connection and try again" : "Couldn't reach the relay. Check the connection and try again", { why: (e as Error).message });
/** Fetches, opens and uses up a code: the invites it stands for. A wrong, used or old code says so in plain words. */
export async function takeShort(mailFor: (code: string) => Mail, text: string, now = Date.now()): Promise<string[]> {
  const code = shortOf(text);
  if (!code) throw new UserError("That isn't a share code: it is 10 letters and numbers, like ABCDE-FGHJK");
  const mail = mailFor(code);
  let got;
  try { got = await mail.poll(BOX, 0); } catch (e) { throw e instanceof MailError && e.gone ? gone() : down(e); }
  if (!got.length) throw gone();
  await mail.poll(BOX, got[got.length - 1].n).catch(() => []); // read once: the relay forgets what was read
  const v = (() => { try { return open(keyFor(code), got[0].blob) as { invites?: unknown; exp?: unknown } | null; } catch { return null; } })();
  if (!v || !Array.isArray(v.invites) || typeof v.exp !== "number") throw gone();
  if (v.exp < now) throw new UserError("That code has expired. Ask for a new one");
  return v.invites.map(String);
}
const gone = () => new UserError("No share is waiting under that code. Check it, or ask for a new one: a code works once and for two hours");
