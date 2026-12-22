// Incoming webhooks (docs/design/connectors.md): the relay seals what an outside service posts to a key only this device
// holds. Pure, so the relay (scripts/relay.mts) seals with it and the device (webhooks.ts) opens with it.
import { gcm } from "@noble/ciphers/aes.js";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/ciphers/utils.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

const enc = new TextEncoder(), dec = new TextDecoder();
/** A new hook: `priv` opens what was posted, `k` empties the queue (the relay keeps only its hash). */
export const newHook = () => ({ priv: bytesToHex(x25519.utils.randomSecretKey()), k: bytesToHex(randomBytes(32)) });
export const hookIdOf = (priv: string) => bytesToHex(x25519.getPublicKey(hexToBytes(priv)));
export const lockOf = (k: string) => shaHex(enc.encode(k));
const keyOf = (shared: Uint8Array, eph: Uint8Array, pub: Uint8Array) => hkdf(sha256, shared, new Uint8Array([...eph, ...pub]), enc.encode("utopia-hook-v1"), 32);

/** Seals text to a hook id: a fresh key pair each time, then AES-GCM. Hex of ephemeral key + nonce + ciphertext. */
export function sealTo(id: string, text: string) {
  const pub = hexToBytes(id), e = x25519.utils.randomSecretKey(), eph = x25519.getPublicKey(e), nonce = randomBytes(12);
  return bytesToHex(eph) + bytesToHex(nonce) + bytesToHex(gcm(keyOf(x25519.getSharedSecret(e, pub), eph, pub), nonce).encrypt(enc.encode(text)));
}
/** Opens what sealTo made, with the hook's private key. Throws if it was sealed to another. */
export function openBox(priv: string, box: string) {
  const b = hexToBytes(box), eph = b.slice(0, 32), nonce = b.slice(32, 44), p = hexToBytes(priv);
  return dec.decode(gcm(keyOf(x25519.getSharedSecret(p, eph), eph, x25519.getPublicKey(p)), nonce).decrypt(b.slice(44)));
}
