import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes } from "@noble/curves/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { UtopiaPackage } from "./package";

/**
 * Publisher signatures. A signed package carries {"signature": {"key", "sig"}} over its canonical JSON.
 * The device pins the first key it sees per app id, so an update signed by anyone else is refused.
 */
export type Signed = UtopiaPackage & { signature?: { key: string; sig: string } };
export const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(v);
const body = ({ signature: _, ...pkg }: Signed) => new TextEncoder().encode(canon(pkg));
/** Content revision: the first 12 hex of sha256 over the app as authored (no rev, no signature). Equal revs = same app. */
const revs = new WeakMap<object, string>();
export const rev = (p: Signed) => {
  const { signature: _, ...pkg } = p;
  if (!revs.has(p)) revs.set(p, pkg.utopia.rev ?? bytesToHex(sha256(new TextEncoder().encode(canon(pkg)))).slice(0, 12));
  return revs.get(p)!;
};

export const keygen = () => {
  const { secretKey, publicKey } = ed25519.keygen();
  return { secret: bytesToHex(secretKey), key: bytesToHex(publicKey) };
};
export const sign = (pkg: Signed, secret: string): Signed => {
  const sk = hexToBytes(secret);
  return { ...pkg, signature: { key: bytesToHex(ed25519.getPublicKey(sk)), sig: bytesToHex(ed25519.sign(body(pkg), sk)) } };
};
/** The signer's key if the signature holds, null if unsigned, false if it was changed after signing. */
export function verify(pkg: Signed): string | null | false {
  if (!pkg.signature) return null;
  try {
    return ed25519.verify(hexToBytes(pkg.signature.sig), body(pkg), hexToBytes(pkg.signature.key)) ? pkg.signature.key : false;
  } catch {
    return false;
  }
}
/** Short, readable fingerprint for the UI. */
export const fingerprint = (key: string) => key.slice(0, 4).toUpperCase() + "·" + key.slice(4, 8).toUpperCase();

/** Install gate: returns the signer to pin (or "" if unsigned), or throws if the app was tampered with or swapped. */
export function admit(pkg: Signed, pinned: string): string {
  const signer = verify(pkg);
  if (signer === false) throw new Error(`${pkg.name} was changed after it was signed, so it wasn't installed`);
  if (pinned && signer !== pinned) throw new Error(`This ${pkg.name} isn't from the publisher you installed it from`);
  return signer ?? "";
}
