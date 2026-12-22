const crypt = () => (globalThis as { crypto?: Crypto }).crypto;

/** 2*bytes random hex characters (default 16); secure where `crypto.getRandomValues` exists (polyfilled in _layout), else Math.random. */
export function newId(bytes = 8): string {
  const c = crypt();
  if (c?.getRandomValues) return Array.from(c.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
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
