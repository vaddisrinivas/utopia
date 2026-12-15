// Base64 for bytes, one copy for the app: btoa/atob exist on the web, Hermes and Node, so no library.
/** Standard base64, or with `url` the URL-safe alphabet without padding (links, PKCE). */
export const b64 = (b: Uint8Array | ArrayBuffer, url = false) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  s = btoa(s);
  return url ? s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : s;
};
/** Either alphabet, padding optional, stray characters (line breaks) skipped. */
export const unb64 = (s: string) => {
  const t = s.replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+/]/g, "");
  return Uint8Array.from(atob(t.padEnd(Math.ceil(t.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
};
