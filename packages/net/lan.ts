import { UserError } from "@utopia/util/say";
// Local services (U047): a home server, a printer, a relay on the LAN. A URL passes only if the person named its host (or range) and it is a private address:
// no internet host, no loopback, no cloud metadata address, no credentials in the URL, and no tricks (decimal, octal or hex IPs, dotted names that resolve elsewhere).
export type Allow = string; // "192.168.1.20", "192.168.1.20:8080", "192.168.1.0/24", "nas.local"

const v4 = (h: string): number[] | null => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); const p = m?.slice(1).map(Number); return p && p.every((n) => n <= 255) ? p : null; };
/** RFC 1918, link-local (not the 169.254.169.254 metadata address) and ULA IPv6: the ranges a LAN service lives in. */
export const isPrivate = (host: string): boolean => {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase(), p = v4(h);
  if (p) return p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254 && !(p[2] === 169 && p[3] === 254));
  return /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h) ? true : h.endsWith(".local") && /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(h);
};
const cidr = (ip: number[], net: string): boolean => {
  const [base, bits = "32"] = net.split("/"), b = v4(base), n = Number(bits);
  if (!b || !(n >= 8 && n <= 32)) return false;
  const num = (x: number[]) => ((x[0] << 24) | (x[1] << 16) | (x[2] << 8) | x[3]) >>> 0, mask = n === 32 ? 0xffffffff : (~0 << (32 - n)) >>> 0;
  return (num(ip) & mask) === (num(b) & mask);
};

/** Does `raw` name a service the person allowed? Returns the normalised URL, or throws why not. `allow` entries are host, host:port or an IPv4 CIDR (/8 to /32). */
export function lanUrl(raw: string, allow: Allow[]): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UserError("not a URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new UserError("only http and https");
  if (u.username || u.password) throw new UserError("no credentials in the URL");
  const host = u.hostname.toLowerCase(); // the URL parser has already turned 2130706433, 0x7f.1 and 0177.0.0.1 into dotted decimal
  if (!isPrivate(host)) throw new UserError("not a private network address");
  const port = u.port || (u.protocol === "https:" ? "443" : "80"), ip = v4(host);
  const ok = allow.some((a) => (a.includes("/") ? !!ip && cidr(ip, a) : a.toLowerCase() === host || a.toLowerCase() === `${host}:${port}`));
  if (!ok) throw new UserError("this address isn't on your list of local services");
  return u;
}
