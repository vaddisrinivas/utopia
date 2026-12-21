// Bytes for the hardware natives (Bluetooth, serial): an app sends `hex` or `text` and gets `{hex, text}` back.
import { hex } from "@utopia/util/hash";
/** What arrived, in both forms: `hex` always, `text` as UTF-8 (unreadable bytes become �). */
export const heard = (b: Uint8Array) => ({ hex: hex(b), text: new TextDecoder().decode(b) });
/** The bytes an app wants sent: `hex` ("0a1b"), else `text`. */
export function bytesOf(a: Record<string, unknown>): Uint8Array {
  if (typeof a.hex === "string") {
    const h = a.hex.replace(/\s|^0x/gi, "");
    if (!/^([\da-f]{2})*$/i.test(h)) throw new Error("hex must be pairs of 0-9 and a-f");
    return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
  }
  if (typeof a.text === "string") return new TextEncoder().encode(a.text);
  throw new Error("Say what to send: text or hex");
}
