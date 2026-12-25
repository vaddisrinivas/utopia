const crypt = () => (globalThis as { crypto?: Crypto }).crypto;

const hex = (c: Crypto, bytes: number) => Array.from(c.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

/** For whatever guards something (a link's key, a pass's nonce): the secure source, or an error. Never a weaker one. */
export function secretId(bytes = 16): string {
  const c = crypt();
  if (!c?.getRandomValues) throw new Error("This device has no secure random source"); // error-ok: a platform fault no person can act on; kept as it is for the log
  return hex(c, bytes);
}

/** 2*bytes random hex characters (default 16) for plain ids, which guard nothing: secure wherever `crypto` is (phones: src/shell/random.ts), Math.random only on Apple Watch, which has none. */
export function newId(bytes = 8): string {
  const c = crypt();
  if (c?.getRandomValues) return hex(c, bytes);
  let s = "";
  while (s.length < bytes * 2) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** RFC 4122 v4 uuid; randomUUID where present, else built from newId bytes. */
export function newUuid(): string {
  const c = crypt();
  if (c?.randomUUID) return c.randomUUID();
  const h = newId(16).split("");
  h[12] = "4"; h[16] = "89ab"[parseInt(h[16], 16) & 3];
  return `${h.slice(0, 8).join("")}-${h.slice(8, 12).join("")}-${h.slice(12, 16).join("")}-${h.slice(16, 20).join("")}-${h.slice(20).join("")}`;
}

/** Up to n random base36 characters (n <= 11 is always full; default 8): short display keys, not secrets. */
export const shortId = (n = 8): string => Math.random().toString(36).slice(2, 2 + n);
