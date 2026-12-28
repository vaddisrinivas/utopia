// One copy of the byte helpers (base64, utf8, concat) that blocks, sync, native, runtime, search and games each had.
// btoa/atob exist on the web, Hermes and Node, so no library.
export { hex } from "./hash";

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
  const t = s.replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+/]+/g, ""), a = atob(t.padEnd(Math.ceil(t.length / 4) * 4, "=")), u = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) u[i] = a.charCodeAt(i); // not Uint8Array.from: it makes a list of every character first, and a locked app's file is megabytes
  return u;
};
/** UTF-8 bytes of a string. */
export const utf8 = (s: string) => new TextEncoder().encode(s);
/** String from UTF-8 bytes. */
export const unutf8 = (b: Uint8Array | ArrayBuffer) => new TextDecoder().decode(b);
/** Byte arrays joined end to end. */
export const concat = (...a: Uint8Array[]) => {
  const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) { o.set(x, i); i += x.length; }
  return o;
};
/** Value of an HTTP `Authorization` header for basic auth (UTF-8 safe). */
export const basicAuth = (user: string, pass: string) => `Basic ${b64(utf8(`${user}:${pass}`))}`;
