import { md5, sha1 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { hex, lines, unhex, utf8, type Tool } from "./kit";
import { ip4, ip4s, ip6, ip6full, ip6s, ip6words, kv, mk, rand } from "./chef-g-p-lib";

// Networking: IP maths, packet and handshake parsers, fingerprints, URIs, user agents and HTTP references.

const isV6 = (s: string) => s.includes(":");
/** Parse any IP into [value, bit width]. */
const anyIp = (s: string): [bigint, 32 | 128] => (isV6(s) ? [ip6(s), 128] : [BigInt(ip4(s)), 32]);
const fmtIp = (n: bigint, w: number) => (w === 32 ? ip4s(Number(n)) : ip6s(n));
const maskOf = (p: number, w: number) => (((1n << BigInt(p)) - 1n) << BigInt(w - p)) & ((1n << BigInt(w)) - 1n);
/** Smallest set of CIDR blocks exactly covering [a, b]. */
export function rangeToCidrs(a: bigint, b: bigint, w: number) {
  if (a > b) [a, b] = [b, a];
  const out: string[] = [];
  while (a <= b) {
    let p = w;
    while (p > 0) {
      const size = 1n << BigInt(w - p + 1);
      if (a % size !== 0n || a + size - 1n > b) break;
      p--;
    }
    out.push(`${fmtIp(a, w)}/${p}`);
    a += 1n << BigInt(w - p);
  }
  return out;
}
const cidr = (s: string): [bigint, bigint, number, number] => {
  const [addr, pre] = s.trim().split("/"), [v, w] = anyIp(addr), p = pre === undefined ? w : Number(pre);
  if (!(p >= 0 && p <= w)) throw new Error(`Bad prefix length in ${s}`);
  const net = v & maskOf(p, w);
  return [net, net | (((1n << BigInt(w)) - 1n) ^ maskOf(p, w)), p, w];
};
const bin = (n: bigint, w: number, group: number, sep: string) => n.toString(2).padStart(w, "0").match(new RegExp(`.{${group}}`, "g"))!.join(sep);

// ---------- Byte reader for packet parsers ----------
class Rd {
  o = 0;
  constructor(public b: Uint8Array) {}
  need(n: number) { if (this.o + n > this.b.length) throw new Error(`Truncated: needed ${n} more bytes at offset ${this.o}`); }
  u8() { this.need(1); return this.b[this.o++]; }
  u16() { this.need(2); const v = (this.b[this.o] << 8) | this.b[this.o + 1]; this.o += 2; return v; }
  u24() { return (this.u8() << 16) | this.u16(); }
  u32() { return this.u16() * 65536 + this.u16(); }
  bytes(n: number) { this.need(n); return this.b.slice(this.o, (this.o += n)); }
  get left() { return this.b.length - this.o; }
}
const hexIn = (s: unknown) => unhex(String(s ?? "").replace(/0x|\\x/gi, ""));
const mac = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(":");
const ETHERTYPES: Record<number, string> = { 0x0800: "IPv4", 0x0806: "ARP", 0x86dd: "IPv6", 0x8100: "802.1Q VLAN", 0x88a8: "802.1ad QinQ", 0x8847: "MPLS unicast", 0x8848: "MPLS multicast", 0x8863: "PPPoE discovery", 0x8864: "PPPoE session", 0x888e: "EAPOL (802.1X)", 0x88cc: "LLDP", 0x88f7: "PTP", 0x8035: "RARP", 0x809b: "AppleTalk", 0x22f0: "AVTP", 0x9000: "Loopback" };
const PROTOCOLS: Record<number, string> = { 1: "ICMP", 2: "IGMP", 4: "IPv4 (encapsulation)", 6: "TCP", 17: "UDP", 41: "IPv6 (encapsulation)", 47: "GRE", 50: "ESP", 51: "AH", 58: "ICMPv6", 89: "OSPF", 103: "PIM", 112: "VRRP", 132: "SCTP" };
const inetSum = (b: Uint8Array) => { let s = 0; for (let i = 0; i < b.length; i += 2) s += (b[i] << 8) | (b[i + 1] ?? 0); while (s >> 16) s = (s & 0xffff) + (s >> 16); return ~s & 0xffff; };

// ---------- TLS ----------
const GREASE = (v: number) => (v & 0x0f0f) === 0x0a0a && v >> 8 === (v & 0xff);
const TLS_VER: Record<number, string> = { 0x0300: "SSL 3.0", 0x0301: "TLS 1.0", 0x0302: "TLS 1.1", 0x0303: "TLS 1.2", 0x0304: "TLS 1.3", 0xfeff: "DTLS 1.0", 0xfefd: "DTLS 1.2", 0xfefc: "DTLS 1.3" };
const EXT_NAMES: Record<number, string> = { 0: "server_name", 1: "max_fragment_length", 5: "status_request", 10: "supported_groups", 11: "ec_point_formats", 13: "signature_algorithms", 14: "use_srtp", 15: "heartbeat", 16: "application_layer_protocol_negotiation", 18: "signed_certificate_timestamp", 21: "padding", 22: "encrypt_then_mac", 23: "extended_master_secret", 27: "compress_certificate", 28: "record_size_limit", 35: "session_ticket", 41: "pre_shared_key", 42: "early_data", 43: "supported_versions", 44: "cookie", 45: "psk_key_exchange_modes", 47: "certificate_authorities", 49: "post_handshake_auth", 50: "signature_algorithms_cert", 51: "key_share", 57: "quic_transport_parameters", 17513: "application_settings", 65037: "encrypted_client_hello", 65281: "renegotiation_info" };
const CIPHERS: Record<number, string> = { 0x1301: "TLS_AES_128_GCM_SHA256", 0x1302: "TLS_AES_256_GCM_SHA384", 0x1303: "TLS_CHACHA20_POLY1305_SHA256", 0xc02b: "TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256", 0xc02f: "TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256", 0xc02c: "TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384", 0xc030: "TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384", 0xcca9: "TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256", 0xcca8: "TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256", 0xc013: "TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA", 0xc014: "TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA", 0x009c: "TLS_RSA_WITH_AES_128_GCM_SHA256", 0x009d: "TLS_RSA_WITH_AES_256_GCM_SHA384", 0x002f: "TLS_RSA_WITH_AES_128_CBC_SHA", 0x0035: "TLS_RSA_WITH_AES_256_CBC_SHA", 0x000a: "TLS_RSA_WITH_3DES_EDE_CBC_SHA", 0x00ff: "TLS_EMPTY_RENEGOTIATION_INFO_SCSV" };
const GROUPS: Record<number, string> = { 23: "secp256r1", 24: "secp384r1", 25: "secp521r1", 29: "x25519", 30: "x448", 256: "ffdhe2048", 257: "ffdhe3072", 4588: "X25519MLKEM768" };
type Ext = { type: number; data: Uint8Array };
type Hello = { kind: "client" | "server"; version: number; random: string; sessionId: string; ciphers: number[]; compression: number[]; exts: Ext[] };
/** Accepts a TLS record, a bare handshake message, or a ClientHello/ServerHello body. */
function parseHello(b: Uint8Array): Hello {
  let r = new Rd(b);
  if (b[0] === 0x16 && b[1] === 3) r.bytes(5);
  const t = r.u8();
  if (t !== 1 && t !== 2) throw new Error("Not a ClientHello or ServerHello handshake message");
  const len = r.u24(); r = new Rd(r.bytes(Math.min(len, r.left)));
  const h: Hello = { kind: t === 1 ? "client" : "server", version: r.u16(), random: hex(r.bytes(32)), sessionId: hex(r.bytes(r.u8())), ciphers: [], compression: [], exts: [] };
  if (t === 1) { const c = new Rd(r.bytes(r.u16())); while (c.left >= 2) h.ciphers.push(c.u16()); h.compression = Array.from(r.bytes(r.u8())); }
  else { h.ciphers = [r.u16()]; h.compression = [r.u8()]; }
  if (r.left >= 2) { const e = new Rd(r.bytes(r.u16())); while (e.left >= 4) { const type = e.u16(); h.exts.push({ type, data: e.bytes(e.u16()) }); } }
  return h;
}
const ext = (h: Hello, t: number) => h.exts.find((e) => e.type === t)?.data;
const list16 = (d: Uint8Array | undefined, lenBytes = 2) => { if (!d) return []; const r = new Rd(d); const n = lenBytes === 2 ? r.u16() : r.u8(); const o: number[] = []; const e = new Rd(r.bytes(Math.min(n, r.left))); while (e.left >= 2) o.push(e.u16()); return o; };
const alpns = (d?: Uint8Array) => { if (!d) return []; const r = new Rd(d); const e = new Rd(r.bytes(r.u16())), o: string[] = []; while (e.left) o.push(new TextDecoder().decode(e.bytes(e.u8()))); return o; };
const sni = (d?: Uint8Array) => { if (!d) return undefined; const r = new Rd(d); r.u16(); r.u8(); return new TextDecoder().decode(r.bytes(r.u16())); };
const ja3 = (h: Hello) => [h.version, h.ciphers.filter((c) => !GREASE(c)).join("-"), h.exts.map((e) => e.type).filter((t) => !GREASE(t)).join("-"), list16(ext(h, 10)).filter((g) => !GREASE(g)).join("-"), Array.from(ext(h, 11)?.subarray(1) ?? []).join("-")].join(",");
const ja3s = (h: Hello) => [h.version, h.ciphers[0], h.exts.map((e) => e.type).filter((t) => !GREASE(t)).join("-")].join(",");
const JA4V: Record<number, string> = { 0x0304: "13", 0x0303: "12", 0x0302: "11", 0x0301: "10", 0x0300: "s3", 0x0002: "s2", 0xfeff: "d1", 0xfefd: "d2", 0xfefc: "d3" };
const h4 = (n: number) => n.toString(16).padStart(4, "0");
const sha12 = (s: string) => (s ? hex(sha256(utf8(s))).slice(0, 12) : "000000000000");
const alpnCode = (a?: string) => { if (!a) return "00"; const ok = (c: string) => /[0-9a-z]/i.test(c); return ok(a[0]) && ok(a[a.length - 1]) ? a[0] + a[a.length - 1] : (hex(utf8(a[0])).slice(0, 1) + hex(utf8(a[a.length - 1])).slice(-1)); };
const ja4Version = (h: Hello) => { const sv = h.kind === "client" ? list16(ext(h, 43), 1) : ext(h, 43) ? [new Rd(ext(h, 43)!).u16()] : []; const v = Math.max(0, ...sv.filter((x) => !GREASE(x))) || h.version; return JA4V[v] ?? "00"; };
function ja4(h: Hello, proto: string) {
  const ciphers = h.ciphers.filter((c) => !GREASE(c)), exts = h.exts.map((e) => e.type).filter((t) => !GREASE(t));
  const a = `${proto}${ja4Version(h)}${ext(h, 0) ? "d" : "i"}${String(Math.min(99, ciphers.length)).padStart(2, "0")}${String(Math.min(99, exts.length)).padStart(2, "0")}${alpnCode(alpns(ext(h, 16))[0])}`;
  const b = sha12(ciphers.map(h4).sort().join(","));
  const sig = list16(ext(h, 13)).map(h4).join(",");
  const e = exts.filter((t) => t !== 0 && t !== 16).map(h4).sort().join(",");
  return { ja4: `${a}_${b}_${e ? sha12(sig ? `${e}_${sig}` : e) : "000000000000"}`, ja4_r: `${a}_${ciphers.map(h4).sort().join(",")}_${e}${sig ? "_" + sig : ""}` };
}
function ja4s(h: Hello, proto: string) {
  const exts = h.exts.map((e) => e.type);
  const a = `${proto}${ja4Version(h)}${String(Math.min(99, exts.length)).padStart(2, "0")}${alpnCode(alpns(ext(h, 16))[0])}`;
  return { ja4s: `${a}_${h4(h.ciphers[0])}_${sha12(exts.map(h4).join(","))}`, ja4s_r: `${a}_${h4(h.ciphers[0])}_${exts.map(h4).join(",")}` };
}

// ---------- SSH KEXINIT ----------
function kexinit(b: Uint8Array) {
  let r = new Rd(b);
  if (b[0] !== 20) { r.u32(); const padLen = r.u8(); r = new Rd(r.bytes(r.left - padLen)); }
  if (r.u8() !== 20) throw new Error("Not an SSH_MSG_KEXINIT (type 20) message");
  r.bytes(16);
  const names = ["kex", "hostKey", "encC2S", "encS2C", "macC2S", "macS2C", "compC2S", "compS2C", "langC2S", "langS2C"];
  return Object.fromEntries(names.map((n) => [n, new TextDecoder().decode(r.bytes(r.u32()))])) as Record<string, string>;
}
const hassh = (b: Uint8Array, server: boolean, out: string) => {
  const k = kexinit(b), algs = server ? [k.kex, k.encS2C, k.macS2C, k.compS2C].join(";") : [k.kex, k.encC2S, k.macC2S, k.compC2S].join(";");
  const h = hex(md5(utf8(algs)));
  return out === "Hash digest" ? h : out === "HASSH algorithms string" ? algs : { hassh: h, algorithms: algs, ...k };
};

// ---------- Reference data ----------
const STATUS: [number, string, string][] = [
  [100, "Continue", "Keep sending the request body."], [101, "Switching Protocols", "The server is switching protocols as asked (e.g. to WebSocket)."], [102, "Processing", "WebDAV: still working, no response yet."], [103, "Early Hints", "Preload hints sent before the final response."],
  [200, "OK", "The request succeeded."], [201, "Created", "A new resource was created."], [202, "Accepted", "Accepted for processing, not finished yet."], [203, "Non-Authoritative Information", "Returned data comes from a transforming proxy."], [204, "No Content", "Success with no body."], [205, "Reset Content", "Success; reset the form or view."], [206, "Partial Content", "Part of the resource, for a Range request."], [207, "Multi-Status", "WebDAV: several status codes in one body."], [208, "Already Reported", "WebDAV: members already listed."], [226, "IM Used", "Delta encoding applied."],
  [300, "Multiple Choices", "Several representations; pick one."], [301, "Moved Permanently", "The resource has a new permanent URL."], [302, "Found", "Temporarily at another URL."], [303, "See Other", "Fetch the result from another URL with GET."], [304, "Not Modified", "Use your cached copy."], [307, "Temporary Redirect", "Temporarily elsewhere; repeat with the same method."], [308, "Permanent Redirect", "Permanently elsewhere; repeat with the same method."],
  [400, "Bad Request", "The request is malformed."], [401, "Unauthorized", "Authentication is required or failed."], [402, "Payment Required", "Reserved; sometimes used for paywalls and quotas."], [403, "Forbidden", "Authenticated but not allowed."], [404, "Not Found", "No resource at this URL."], [405, "Method Not Allowed", "This method is not supported here."], [406, "Not Acceptable", "No representation matches the Accept headers."], [407, "Proxy Authentication Required", "Authenticate with the proxy first."], [408, "Request Timeout", "The server gave up waiting for the request."], [409, "Conflict", "Conflicts with the resource's current state."], [410, "Gone", "Removed permanently."], [411, "Length Required", "Content-Length is required."], [412, "Precondition Failed", "An If-* precondition failed."], [413, "Content Too Large", "The body is too big."], [414, "URI Too Long", "The URL is too long."], [415, "Unsupported Media Type", "The body format is not supported."], [416, "Range Not Satisfiable", "The requested range is outside the resource."], [417, "Expectation Failed", "The Expect header can't be met."], [418, "I'm a teapot", "April Fools' (RFC 2324); refuses to brew coffee."], [421, "Misdirected Request", "Sent to a server that can't answer for this host."], [422, "Unprocessable Content", "Well-formed but semantically invalid."], [423, "Locked", "WebDAV: the resource is locked."], [424, "Failed Dependency", "WebDAV: a prior request failed."], [425, "Too Early", "Replay risk; try again later."], [426, "Upgrade Required", "Switch to another protocol."], [428, "Precondition Required", "The request must be conditional."], [429, "Too Many Requests", "Rate limited."], [431, "Request Header Fields Too Large", "Headers are too big."], [451, "Unavailable For Legal Reasons", "Blocked for legal reasons."],
  [500, "Internal Server Error", "The server hit an unexpected error."], [501, "Not Implemented", "The server does not support this function."], [502, "Bad Gateway", "An upstream server gave a bad response."], [503, "Service Unavailable", "Overloaded or down for maintenance."], [504, "Gateway Timeout", "An upstream server timed out."], [505, "HTTP Version Not Supported", "This HTTP version is not supported."], [506, "Variant Also Negotiates", "Content negotiation loop."], [507, "Insufficient Storage", "WebDAV: no space to store."], [508, "Loop Detected", "WebDAV: infinite loop."], [510, "Not Extended", "More extensions are required."], [511, "Network Authentication Required", "Log in to the network (captive portal)."],
];
const HEADERS: [string, string, string][] = [
  ["Accept", "Request", "Media types the client can handle."], ["Accept-Encoding", "Request", "Compression the client accepts (gzip, br, zstd)."], ["Accept-Language", "Request", "Preferred human languages."], ["Authorization", "Request", "Credentials, e.g. Bearer tokens or Basic auth."], ["Cache-Control", "Both", "Caching rules: no-store, max-age, private…"], ["Connection", "Both", "Keep the connection open or close it."], ["Content-Disposition", "Response", "Show inline or download as a named file."], ["Content-Encoding", "Both", "Compression applied to the body."], ["Content-Length", "Both", "Body size in bytes."], ["Content-Security-Policy", "Response", "Where scripts, styles and other resources may load from."], ["Content-Type", "Both", "Media type of the body."], ["Cookie", "Request", "Cookies previously set by the server."], ["Cross-Origin-Opener-Policy", "Response", "Isolate the browsing context from cross-origin windows."], ["Cross-Origin-Resource-Policy", "Response", "Who may embed this resource."], ["Date", "Both", "When the message was sent."], ["ETag", "Response", "Version tag for caching and conditional requests."], ["Expires", "Response", "When the response goes stale."], ["Forwarded", "Request", "Original client info added by proxies."], ["Host", "Request", "Domain (and port) being requested."], ["If-Match", "Request", "Only act if the ETag matches."], ["If-Modified-Since", "Request", "Only send if changed since this date."], ["If-None-Match", "Request", "Only send if the ETag differs."], ["Keep-Alive", "Both", "Keep-alive timeout and limits."], ["Last-Modified", "Response", "When the resource last changed."], ["Link", "Response", "Related resources, e.g. preload hints."], ["Location", "Response", "Redirect target or new resource URL."], ["Origin", "Request", "Origin that started the request (CORS)."], ["Permissions-Policy", "Response", "Which browser features the page may use."], ["Range", "Request", "Ask for part of a resource."], ["Referer", "Request", "Page that linked here."], ["Referrer-Policy", "Response", "How much referrer info to send."], ["Retry-After", "Response", "How long to wait before retrying."], ["Server", "Response", "Server software."], ["Set-Cookie", "Response", "Store a cookie."], ["Strict-Transport-Security", "Response", "Always use HTTPS for this host (HSTS)."], ["Transfer-Encoding", "Both", "How the body is framed, e.g. chunked."], ["Upgrade", "Both", "Switch protocol, e.g. websocket."], ["User-Agent", "Request", "Client software identification."], ["Vary", "Response", "Request headers that change the response (for caches)."], ["Via", "Both", "Proxies the message passed through."], ["WWW-Authenticate", "Response", "How to authenticate (with 401)."], ["X-Content-Type-Options", "Response", "nosniff: don't guess content types."], ["X-Forwarded-For", "Request", "Client IP chain added by proxies."], ["X-Forwarded-Proto", "Request", "Original protocol seen by the proxy."], ["X-Frame-Options", "Response", "May this page be framed (DENY/SAMEORIGIN)."], ["Access-Control-Allow-Origin", "Response", "Origins allowed to read the response (CORS)."], ["Access-Control-Allow-Methods", "Response", "Methods allowed in CORS requests."], ["Access-Control-Allow-Headers", "Response", "Headers allowed in CORS requests."], ["Access-Control-Allow-Credentials", "Response", "Whether CORS requests may include credentials."], ["Access-Control-Max-Age", "Response", "How long a preflight result may be cached."], ["Age", "Response", "Seconds the response sat in a cache."], ["Allow", "Response", "Methods the resource supports."], ["Content-Range", "Response", "Which part of the resource this body is."], ["DNT", "Request", "Do Not Track preference (deprecated)."], ["Sec-Fetch-Site", "Request", "Relationship between request origin and target."], ["Sec-Fetch-Mode", "Request", "Request mode: navigate, cors, no-cors…"], ["Sec-Fetch-Dest", "Request", "Where the response will be used: document, image…"],
];
const OUI: Record<string, string> = { "000000": "Xerox", "00000c": "Cisco Systems", "000393": "Apple", "000569": "VMware", "000c29": "VMware", "001c14": "VMware", "005056": "VMware", "080027": "Oracle VirtualBox", "525400": "QEMU / KVM virtual NIC", "00163e": "Xen", "00155d": "Microsoft Hyper-V", "001c42": "Parallels", "0050f2": "Microsoft", "00e04c": "Realtek", "001b21": "Intel", "b827eb": "Raspberry Pi Foundation", "dca632": "Raspberry Pi Trading", "e45f01": "Raspberry Pi Trading", "28cdc1": "Raspberry Pi Trading", "d83add": "Raspberry Pi Trading", "2ccf67": "Raspberry Pi Trading", "240ac4": "Espressif", "30aea4": "Espressif", "3c5ab4": "Google", "0242": "Docker container (locally administered)" };

// ---------- User agents ----------
function parseUA(ua: string) {
  const m = (re: RegExp) => ua.match(re)?.[1];
  const bot = /bot|crawler|spider|slurp|facebookexternalhit|curl\/|wget\/|python-requests|httpie|postman/i.test(ua);
  const browsers: [string, RegExp][] = [["Edge", /Edg(?:e|A|iOS)?\/([\d.]+)/], ["Opera", /(?:OPR|Opera)\/([\d.]+)/], ["Samsung Internet", /SamsungBrowser\/([\d.]+)/], ["Vivaldi", /Vivaldi\/([\d.]+)/], ["Yandex", /YaBrowser\/([\d.]+)/], ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/], ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/], ["Safari", /Version\/([\d.]+).*Safari/], ["Internet Explorer", /(?:MSIE |rv:)([\d.]+)\) like Gecko|MSIE ([\d.]+)/], ["curl", /curl\/([\d.]+)/], ["Wget", /Wget\/([\d.]+)/], ["Googlebot", /Googlebot\/([\d.]+)/], ["Bingbot", /bingbot\/([\d.]+)/]];
  let browser = "Unknown", version: string | undefined;
  for (const [n, re] of browsers) { const x = ua.match(re); if (x) { browser = n; version = x[1] ?? x[2]; break; } }
  const engine = /Trident\//.test(ua) ? "Trident" : /Edge\//.test(ua) ? "EdgeHTML" : /Gecko\/\d/.test(ua) && /Firefox/.test(ua) ? "Gecko" : /Chrome\/|CriOS|Edg/.test(ua) && !/iPhone|iPad/.test(ua) ? "Blink" : /AppleWebKit/.test(ua) ? "WebKit" : undefined;
  const WIN: Record<string, string> = { "10.0": "10/11", "6.3": "8.1", "6.2": "8", "6.1": "7", "6.0": "Vista", "5.1": "XP" };
  let os = "Unknown", osVersion: string | undefined;
  if (/iPhone|iPad|iPod/.test(ua)) (os = "iOS"), (osVersion = m(/OS (\d+[_\d]*)/)?.replace(/_/g, "."));
  else if (/Android/.test(ua)) (os = "Android"), (osVersion = m(/Android ([\d.]+)/));
  else if (/Windows NT/.test(ua)) (os = "Windows"), (osVersion = WIN[m(/Windows NT ([\d.]+)/) ?? ""] ?? m(/Windows NT ([\d.]+)/));
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Mac OS X/.test(ua)) (os = "macOS"), (osVersion = m(/Mac OS X (\d+[_.\d]*)/)?.replace(/_/g, "."));
  else if (/Linux/.test(ua)) os = "Linux";
  const device = bot ? "bot" : /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "tablet" : /Mobi|iPhone|iPod/.test(ua) ? "mobile" : "desktop";
  const model = m(/\((iPhone|iPad|iPod)/) ?? m(/Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build|\))/i);
  return Object.fromEntries(Object.entries({ browser, version, engine, os, osVersion, device, model }).filter(([, v]) => v !== undefined));
}

// ---------- URIs ----------
function parseUri(u: string) {
  const x = u.trim().match(/^(?:([a-z][a-z0-9+.-]*):)?(?:\/\/(?:([^@/?#]*)@)?(\[[^\]]+\]|[^:/?#]*)(?::(\d*))?)?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i);
  if (!x) throw new Error("Not a URI");
  const [, protocol, auth, host, port, path, query, hash] = x;
  const dec = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };
  const args = query ? query.split("&").filter(Boolean).map((p) => { const i = p.indexOf("="); return i < 0 ? [dec(p), ""] : [dec(p.slice(0, i)), dec(p.slice(i + 1))]; }) : [];
  const [user, pass] = auth ? auth.split(":").map(dec) : [];
  return Object.fromEntries(Object.entries({ protocol, username: user, password: pass, hostname: host, port, path: path ? dec(path) : undefined, arguments: args.length ? Object.fromEntries(args) : undefined, hash: hash !== undefined ? dec(hash) : undefined }).filter(([, v]) => v !== undefined && v !== ""));
}

// Test fixtures: a ClientHello/ServerHello with GREASE values, and an SSH KEXINIT.
const b16 = (n: number) => [n >> 8, n & 255];
const v16 = (a: number[]) => [...b16(a.length), ...a], v8 = (a: number[]) => [a.length, ...a];
const exts = (l: [number, number[]][]) => v16(l.flatMap(([t, d]) => [...b16(t), ...v16(d)]));
const record = (type: number, body: number[]) => hex(Uint8Array.from([0x16, 3, 1, ...b16(body.length + 4), type, 0, ...b16(body.length), ...body]));
const asc = (s: string) => Array.from(utf8(s));
const CH = record(1, [3, 3, ...new Array(32).fill(0), 0, ...v16([0x0a, 0x0a, 0x13, 0x01, 0x13, 0x02, 0xc0, 0x2b]), 1, 0,
  ...exts([[0x0a0a, []], [0, v16([0, ...v16(asc("example.com"))])], [10, v16([0x1a, 0x1a, 0, 0x1d, 0, 0x17])], [11, v8([0])], [13, v16([4, 3, 8, 4])], [16, v16([...v8(asc("h2")), ...v8(asc("http/1.1"))])], [43, v8([0x2a, 0x2a, 3, 4, 3, 3])]])]);
const SH = record(2, [3, 3, ...new Array(32).fill(0), 0, 0x13, 0x01, 0, ...exts([[43, [3, 4]], [51, [0, 0x1d, 0, 0]]])]);
const nl = (s: string) => [0, 0, ...b16(s.length), ...asc(s)];
const kexBody = [20, ...new Array(16).fill(0), ...["curve25519-sha256", "ssh-ed25519", "aes128-ctr", "aes256-ctr", "hmac-sha2-256", "hmac-sha2-512", "none", "none", "", ""].flatMap(nl), 0, 0, 0, 0, 0];
const KEX = hex(Uint8Array.from(kexBody));
const kexPacket = hex(Uint8Array.from([0, 0, ...b16(kexBody.length + 5), 4, ...kexBody, 0, 0, 0, 0]));
const concat2 = (a: number[], b: Uint8Array) => Uint8Array.from([...a, ...b]);

// ---------- Tools ----------
const ipIn = (v = "") => ({ name: "ip", label: "IP address", value: v });
export const tools: Tool[] = [
  mk({
    id: "group-ipaddresses", name: "Group IP Addresses", summary: "Group a list of IPv4/IPv6 addresses by subnet.", group: "network",
    in: [{ name: "input", label: "Addresses (one per line)", kind: "long" }, { name: "v4prefix", label: "IPv4 prefix", kind: "number", value: 24 }, { name: "v6prefix", label: "IPv6 prefix", kind: "number", value: 48 }, { name: "subnetsOnly", label: "Only show subnets", kind: "bool", value: false }],
    run: (i) => {
      const groups = new Map<string, string[]>();
      for (const l of lines(i.input).map((s) => s.trim()).filter(Boolean)) {
        const [v, w] = anyIp(l), p = w === 32 ? Number(i.v4prefix) : Number(i.v6prefix), key = `${fmtIp(v & maskOf(p, w), w)}/${p}`;
        groups.set(key, [...(groups.get(key) ?? []), fmtIp(v, w)]);
      }
      return [...groups].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([k, v]) => (i.subnetsOnly ? k : `${k}\n${v.map((x) => "  " + x).join("\n")}`)).join("\n");
    },
    tests: [[{ input: "10.0.0.5\n192.168.1.7\n10.0.0.9\n2001:db8::1" }, "10.0.0.0/24\n  10.0.0.5\n  10.0.0.9\n192.168.1.0/24\n  192.168.1.7\n2001:db8::/48\n  2001:db8::1"], [{ input: "10.0.0.5\n10.0.1.5", v4prefix: 16, subnetsOnly: true }, "10.0.0.0/16"]],
  }),
  mk({
    id: "ip-converter", name: "IP Address Converter", summary: "Show an IPv4 or IPv6 address as decimal, hex, binary, octal and its other notations.", group: "network",
    in: [ipIn()],
    run: (i) => {
      const s = String(i.ip).trim();
      if (/^\d+$/.test(s) && Number(s) <= 0xffffffff) return { ipv4: ip4s(Number(s)) };
      const [v, w] = anyIp(s);
      return w === 32
        ? { ipv4: ip4s(Number(v)), decimal: v.toString(), hex: "0x" + v.toString(16).padStart(8, "0"), octal: ip4s(Number(v)).split(".").map((x) => "0" + Number(x).toString(8)).join("."), binary: bin(v, 32, 8, "."), ipv6Mapped: `::ffff:${ip4s(Number(v))}`, ipv6MappedHex: ip6s((0xffffn << 32n) | v) }
        : { compressed: ip6s(v), expanded: ip6full(v), decimal: v.toString(), hex: "0x" + v.toString(16).padStart(32, "0"), binary: bin(v, 128, 16, ":") };
    },
    tests: [[{ ip: "192.168.1.1" }, { ipv4: "192.168.1.1", decimal: "3232235777", hex: "0xc0a80101", octal: "0300.0250.01.01", binary: "11000000.10101000.00000001.00000001", ipv6Mapped: "::ffff:192.168.1.1", ipv6MappedHex: "::ffff:c0a8:101" }],
      [{ ip: "2001:db8::1" }, (o) => (o as Record<string, string>).expanded === "2001:0db8:0000:0000:0000:0000:0000:0001" && (o as Record<string, string>).decimal === "42540766411282592856903984951653826561"], [{ ip: "3232235777" }, { ipv4: "192.168.1.1" }]],
  }),
  mk({
    id: "ipv4-address-converter", name: "IPv4 Address Converter", summary: "Convert an IPv4 address to decimal, hex, binary and IPv6 forms.", group: "network",
    in: [ipIn("192.168.0.1")],
    run: (i) => { const n = ip4(String(i.ip)); return { decimal: String(n), hexadecimal: n.toString(16).toUpperCase(), binary: n.toString(2).padStart(32, "0"), ipv6: `0000:0000:0000:0000:0000:ffff:${(n >>> 16).toString(16).padStart(4, "0")}:${(n & 0xffff).toString(16).padStart(4, "0")}`, ipv6Short: `::ffff:${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}` }; },
    tests: [[{ ip: "192.168.0.1" }, { decimal: "3232235521", hexadecimal: "C0A80001", binary: "11000000101010000000000000000001", ipv6: "0000:0000:0000:0000:0000:ffff:c0a8:0001", ipv6Short: "::ffff:c0a8:1" }]],
  }),
  mk({
    id: "ip-range-to-cidr", name: "IP Range to CIDR", summary: "Turn a start–end address range into the fewest CIDR blocks.", group: "network",
    in: [{ name: "start", value: "192.168.0.0" }, { name: "end", value: "192.168.0.255" }],
    run: (i) => { const [a, w] = anyIp(String(i.start)), [b, w2] = anyIp(String(i.end)); if (w !== w2) throw new Error("Start and end must be the same IP version"); return rangeToCidrs(a, b, w).join("\n"); },
    tests: [[{ start: "192.168.0.0", end: "192.168.0.255" }, "192.168.0.0/24"], [{ start: "10.0.0.1", end: "10.0.0.6" }, "10.0.0.1/32\n10.0.0.2/31\n10.0.0.4/31\n10.0.0.6/32"], [{ start: "2001:db8::", end: "2001:db8::ffff" }, "2001:db8::/112"]],
  }),
  mk({
    id: "ipv4-range-expander", name: "IPv4 Range Expander", summary: "Find the smallest single CIDR block that contains a start and end address.", group: "network",
    in: [{ name: "start", value: "192.168.1.1" }, { name: "end", value: "192.168.6.255" }],
    run: (i) => {
      const a = ip4(String(i.start)), b = ip4(String(i.end));
      if (a > b) throw new Error("The end address must not be below the start");
      let p = 32; while (p > 0 && (BigInt(a) & maskOf(p, 32)) !== (BigInt(b) & maskOf(p, 32))) p--;
      const lo = Number(BigInt(a) & maskOf(p, 32)), hi = lo + 2 ** (32 - p) - 1;
      return { oldStart: ip4s(a), oldEnd: ip4s(b), oldSize: b - a + 1, newStart: ip4s(lo), newEnd: ip4s(hi), newSize: 2 ** (32 - p), cidr: `${ip4s(lo)}/${p}` };
    },
    tests: [[{ start: "192.168.1.1", end: "192.168.6.255" }, { oldStart: "192.168.1.1", oldEnd: "192.168.6.255", oldSize: 1535, newStart: "192.168.0.0", newEnd: "192.168.7.255", newSize: 2048, cidr: "192.168.0.0/21" }],
      [{ start: "10.0.0.5", end: "10.0.0.5" }, (o) => (o as { cidr: string }).cidr === "10.0.0.5/32"]],
  }),
  mk({
    id: "ipv6-transition-addresses", name: "IPv6 Transition Addresses", summary: "IPv4 → IPv4-mapped, 6to4, NAT64 and IPv4-translated IPv6 forms (or back from IPv6).", group: "network",
    in: [{ name: "input", label: "Addresses (one per line)", kind: "long" }],
    run: (i) => lines(i.input).map((l) => l.trim()).filter(Boolean).map((l) => {
      if (!isV6(l)) {
        const n = BigInt(ip4(l));
        return [`IPv4: ${l}`, `IPv4-mapped: ::ffff:${l} (${ip6s((0xffffn << 32n) | n)})`, `IPv4-translated: ::ffff:0:${l}`, `6to4 prefix: 2002:${ip6words(n)[6].toString(16)}:${ip6words(n)[7].toString(16)}::/48`, `NAT64 (64:ff9b::/96): 64:ff9b::${l} (${ip6s((0x64ff9bn << 96n) | n)})`, `IPv4-compatible (deprecated): ::${l}`].join("\n");
      }
      const v = ip6(l), low = ip4s(Number(v & 0xffffffffn)), w = ip6words(v);
      const kind = v >> 32n === 0xffffn ? "IPv4-mapped" : v >> 32n === 0xffff0000n ? "IPv4-translated" : v >> 32n === 0x64ff9b0000000000000000n ? "NAT64" : w[0] === 0x2002 ? "6to4" : v >> 32n === 0n ? "IPv4-compatible" : undefined;
      if (!kind) return `${l}: no embedded IPv4 address`;
      return `${l}: ${kind}, IPv4 ${kind === "6to4" ? ip4s(w[1] * 65536 + w[2]) : low}`;
    }).join("\n\n"),
    tests: [[{ input: "198.51.100.7" }, "IPv4: 198.51.100.7\nIPv4-mapped: ::ffff:198.51.100.7 (::ffff:c633:6407)\nIPv4-translated: ::ffff:0:198.51.100.7\n6to4 prefix: 2002:c633:6407::/48\nNAT64 (64:ff9b::/96): 64:ff9b::198.51.100.7 (64:ff9b::c633:6407)\nIPv4-compatible (deprecated): ::198.51.100.7"],
      [{ input: "2002:c633:6407::1\n64:ff9b::c633:6407" }, "2002:c633:6407::1: 6to4, IPv4 198.51.100.7\n\n64:ff9b::c633:6407: NAT64, IPv4 198.51.100.7"]],
  }),
  mk({
    id: "ipv6-ula-generator", name: "IPv6 ULA Generator", summary: "Generate a unique local IPv6 /48 prefix (RFC 4193) from a MAC address and the time.", group: "network",
    in: [{ name: "mac", label: "MAC address", value: "00:11:22:33:44:55" }, { name: "timestamp", label: "Time (ms since 1970, blank = now)" }],
    run: (i) => {
      const m = unhex(String(i.mac).replace(/[^0-9a-f]/gi, ""));
      if (m.length !== 6) throw new Error("Enter a 6-byte MAC address");
      const eui = Uint8Array.of(m[0] ^ 2, m[1], m[2], 0xff, 0xfe, m[3], m[4], m[5]);
      const ms = i.timestamp ? Number(i.timestamp) : Date.now(), sec = Math.floor(ms / 1000) + 2208988800, frac = Math.floor(((ms % 1000) / 1000) * 2 ** 32);
      const t = new Uint8Array(8); new DataView(t.buffer).setUint32(0, sec); new DataView(t.buffer).setUint32(4, frac);
      const g = sha1(new Uint8Array([...t, ...eui])).slice(-5), w = [0xfd00 | g[0], (g[1] << 8) | g[2], (g[3] << 8) | g[4]].map((x) => x.toString(16).padStart(4, "0")).join(":");
      return { ula: `${w}::/48`, firstRoutableBlock: `${w}:0::/64`, lastRoutableBlock: `${w}:ffff::/64` };
    },
    tests: [[{ mac: "00:11:22:33:44:55", timestamp: "1700000000000" }, { ula: "fd8e:0493:e0f0::/48", firstRoutableBlock: "fd8e:0493:e0f0:0::/64", lastRoutableBlock: "fd8e:0493:e0f0:ffff::/64" }],
      [{ mac: "aa:bb:cc:dd:ee:ff" }, (o) => /^fd[0-9a-f]{2}:[0-9a-f]{4}:[0-9a-f]{4}::\/48$/.test((o as { ula: string }).ula)]],
  }),
  mk({
    id: "parse-iprange", name: "Parse IP Range", summary: "Expand a CIDR block, a start-end range or a list into network details and addresses.", group: "network",
    in: [{ name: "input", label: "CIDR, range (a-b) or list", kind: "long" }, { name: "info", label: "Include network info", kind: "bool", value: true }, { name: "enumerate", label: "List addresses", kind: "bool", value: true }, { name: "max", label: "Max addresses to list", kind: "number", value: 65536 }],
    run: (i) => {
      return lines(i.input).map((l) => l.trim()).filter(Boolean).map((l) => {
        let a: bigint, b: bigint, w: number, head: string[] = [];
        if (l.includes("-")) { const [x, y] = l.split("-"); [a, w] = anyIp(x); [b] = anyIp(y); if (a > b) [a, b] = [b, a]; head = [`Range: ${fmtIp(a, w)} - ${fmtIp(b, w)}`, `CIDR blocks: ${rangeToCidrs(a, b, w).join(", ")}`]; }
        else { let p: number; [a, b, p, w] = cidr(l); head = [`Network: ${fmtIp(a, w)}`, `CIDR: /${p}`, `Mask: ${fmtIp(maskOf(p, w), w)}`, ...(w === 32 ? [`Wildcard: ${ip4s(Number(~Number(maskOf(p, 32)) >>> 0))}`, `Broadcast: ${fmtIp(b, w)}`] : []), `Range: ${fmtIp(a, w)} - ${fmtIp(b, w)}`]; }
        const count = b - a + 1n; head.push(`Total addresses: ${count}`);
        if (i.enumerate && count > BigInt(Number(i.max))) throw new Error(`${count} addresses is over the limit of ${i.max}; raise it or turn off listing`);
        const list = i.enumerate ? Array.from({ length: Number(count) }, (_, k) => fmtIp(a + BigInt(k), w)) : [];
        return [...(i.info ? head : []), ...(i.info && list.length ? [""] : []), ...list].join("\n");
      }).join("\n\n");
    },
    tests: [[{ input: "192.168.1.0/30" }, "Network: 192.168.1.0\nCIDR: /30\nMask: 255.255.255.252\nWildcard: 0.0.0.3\nBroadcast: 192.168.1.3\nRange: 192.168.1.0 - 192.168.1.3\nTotal addresses: 4\n\n192.168.1.0\n192.168.1.1\n192.168.1.2\n192.168.1.3"],
      [{ input: "10.0.0.3-10.0.0.5", info: false }, "10.0.0.3\n10.0.0.4\n10.0.0.5"], [{ input: "2001:db8::/126", enumerate: false }, (o) => String(o).includes("Total addresses: 4")]],
  }),
  mk({
    id: "parse-ipv6-address", name: "Parse IPv6 Address", summary: "Expand, compress and classify an IPv6 address, decoding embedded IPv4, Teredo and EUI-64 details.", group: "network",
    in: [ipIn("2001:0000:4136:e378:8000:63bf:3fff:fdd2")],
    run: (i) => {
      const v = ip6(String(i.ip)), w = ip6words(v), out: string[] = [`Longhand: ${ip6full(v)}`, `Shorthand: ${ip6s(v)}`];
      const low32 = ip4s(Number(v & 0xffffffffn));
      if (v === 0n) out.push("Unspecified address (::)");
      else if (v === 1n) out.push("Loopback address (::1)");
      else if (v >> 32n === 0xffffn) out.push(`IPv4-mapped address: ${low32}`);
      else if (v >> 32n === 0x64ff9b0000000000000000n) out.push(`NAT64 (well-known prefix) for IPv4 ${low32}`);
      else if (w[0] === 0x2001 && w[1] === 0) {
        out.push("Teredo tunnel address", `Server IPv4: ${ip4s(w[2] * 65536 + w[3])}`, `Flags: 0x${w[4].toString(16)}${w[4] & 0x8000 ? " (cone NAT)" : ""}`, `Client UDP port: ${w[5] ^ 0xffff}`, `Client IPv4: ${ip4s(((w[6] ^ 0xffff) * 65536 + (w[7] ^ 0xffff)) >>> 0)}`);
      } else if (w[0] === 0x2002) out.push(`6to4 address, embedded IPv4: ${ip4s(w[1] * 65536 + w[2])}`);
      else if (w[0] === 0x2001 && w[1] === 0xdb8) out.push("Documentation range (2001:db8::/32)");
      else if ((w[0] & 0xffc0) === 0xfe80) out.push("Link-local address (fe80::/10)");
      else if ((w[0] & 0xfe00) === 0xfc00) out.push(`Unique local address (fc00::/7), global ID ${hex(Uint8Array.of(w[0] & 255, w[1] >> 8, w[1] & 255, w[2] >> 8, w[2] & 255))}, subnet ${w[3].toString(16)}`);
      else if (w[0] >> 8 === 0xff) out.push(`Multicast, scope ${({ 1: "interface-local", 2: "link-local", 4: "admin-local", 5: "site-local", 8: "organisation-local", 14: "global" } as Record<number, string>)[w[0] & 15] ?? w[0] & 15}`);
      else if ((w[0] & 0xe000) === 0x2000) out.push("Global unicast (2000::/3)");
      if ((w[5] & 0xff) === 0xff && w[6] >> 8 === 0xfe) out.push(`Interface ID is EUI-64; MAC ${mac(Uint8Array.of((w[4] >> 8) ^ 2, w[4] & 255, w[5] >> 8, w[6] & 255, w[7] >> 8, w[7] & 255))}`);
      out.push(`Reverse DNS: ${ip6full(v).replace(/:/g, "").split("").reverse().join(".")}.ip6.arpa`);
      return out.join("\n");
    },
    tests: [[{ ip: "2001:0000:4136:e378:8000:63bf:3fff:fdd2" }, (o) => ["Teredo tunnel address", "Server IPv4: 65.54.227.120", "Client UDP port: 40000", "Client IPv4: 192.0.2.45"].every((x) => String(o).includes(x))],
      [{ ip: "fe80::0211:22ff:fe33:4455" }, (o) => String(o).includes("Shorthand: fe80::211:22ff:fe33:4455") && String(o).includes("MAC 00:11:22:33:44:55") && String(o).includes("Link-local")]],
  }),
  mk({
    id: "parse-ethernet-frame", name: "Parse Ethernet Frame", summary: "Decode an Ethernet II frame (hex): MACs, VLAN tags, EtherType and payload.", group: "network",
    in: [{ name: "input", label: "Frame (hex)", kind: "long" }],
    run: (i) => {
      const r = new Rd(hexIn(i.input)), o: Record<string, unknown> = { destination: mac(r.bytes(6)), source: mac(r.bytes(6)) };
      let t = r.u16(); const vlans: unknown[] = [];
      while (t === 0x8100 || t === 0x88a8) { const tci = r.u16(); vlans.push({ tpid: "0x" + t.toString(16), priority: tci >> 13, dei: (tci >> 12) & 1, id: tci & 0xfff }); t = r.u16(); }
      if (vlans.length) o.vlan = vlans;
      if (t <= 1500) o.length = t; else o.etherType = `0x${t.toString(16).padStart(4, "0")}${ETHERTYPES[t] ? ` (${ETHERTYPES[t]})` : ""}`;
      o.payload = hex(r.bytes(r.left));
      return o;
    },
    tests: [[{ input: "ffffffffffff00112233445508004500" }, { destination: "ff:ff:ff:ff:ff:ff", source: "00:11:22:33:44:55", etherType: "0x0800 (IPv4)", payload: "4500" }],
      [{ input: "0a0b0c0d0e0f00112233445581002064 86dd 60" }, { destination: "0a:0b:0c:0d:0e:0f", source: "00:11:22:33:44:55", vlan: [{ tpid: "0x8100", priority: 1, dei: 0, id: 100 }], etherType: "0x86dd (IPv6)", payload: "60" }]],
  }),
  mk({
    id: "parse-ipv4-header", name: "Parse IPv4 Header", summary: "Decode an IPv4 header (hex) and check its checksum.", group: "network",
    in: [{ name: "input", label: "Header (hex)", kind: "long" }],
    run: (i) => {
      const b = hexIn(i.input), r = new Rd(b), vi = r.u8(), ihl = (vi & 15) * 4;
      if (vi >> 4 !== 4) throw new Error("Not IPv4 (version field is not 4)");
      if (b.length < ihl) throw new Error("Header shorter than its IHL");
      const tos = r.u8(), total = r.u16(), id = r.u16(), ff = r.u16(), ttl = r.u8(), proto = r.u8(), sum = r.u16(), src = ip4s(r.u32()), dst = ip4s(r.u32());
      const z = b.slice(0, ihl); z[10] = z[11] = 0;
      return { version: 4, headerLength: ihl, dscp: tos >> 2, ecn: tos & 3, totalLength: total, identification: "0x" + id.toString(16).padStart(4, "0"), flags: [ff & 0x4000 && "DF", ff & 0x2000 && "MF"].filter(Boolean).join(" ") || "none", fragmentOffset: (ff & 0x1fff) * 8, ttl, protocol: `${proto}${PROTOCOLS[proto] ? ` (${PROTOCOLS[proto]})` : ""}`, checksum: `0x${sum.toString(16).padStart(4, "0")} (${inetSum(z) === sum ? "correct" : `incorrect, should be 0x${inetSum(z).toString(16).padStart(4, "0")}`})`, source: src, destination: dst, ...(ihl > 20 && { options: hex(b.subarray(20, ihl)) }), ...(b.length > ihl && { payload: hex(b.subarray(ihl)) }) };
    },
    tests: [[{ input: "45000073000040004011b861c0a80001c0a800c7" }, { version: 4, headerLength: 20, dscp: 0, ecn: 0, totalLength: 115, identification: "0x0000", flags: "DF", fragmentOffset: 0, ttl: 64, protocol: "17 (UDP)", checksum: "0xb861 (correct)", source: "192.168.0.1", destination: "192.168.0.199" }],
      [{ input: "45000073000040004011b862c0a80001c0a800c7" }, (o) => (o as { checksum: string }).checksum === "0xb862 (incorrect, should be 0xb861)"]],
  }),
  mk({
    id: "parse-tcp", name: "Parse TCP", summary: "Decode a TCP segment header (hex) including flags and options.", group: "network",
    in: [{ name: "input", label: "Segment (hex)", kind: "long" }],
    run: (i) => {
      const b = hexIn(i.input), r = new Rd(b), o: Record<string, unknown> = { sourcePort: r.u16(), destinationPort: r.u16(), sequence: r.u32(), acknowledgement: r.u32() };
      const x = r.u16(), off = (x >> 12) * 4;
      o.dataOffset = off;
      o.flags = ["NS", "CWR", "ECE", "URG", "ACK", "PSH", "RST", "SYN", "FIN"].filter((_, k) => (x >> (8 - k)) & 1).join(" ") || "none";
      o.window = r.u16(); o.checksum = "0x" + r.u16().toString(16).padStart(4, "0"); o.urgentPointer = r.u16();
      const opts: string[] = [], or = new Rd(b.slice(20, off));
      while (or.left) {
        const k = or.u8(); if (k === 0) { opts.push("End of options"); break; } if (k === 1) { opts.push("NOP"); continue; }
        const d = or.bytes(or.u8() - 2), dv = new Rd(d);
        opts.push(k === 2 ? `MSS ${dv.u16()}` : k === 3 ? `Window scale ${d[0]} (×${2 ** d[0]})` : k === 4 ? "SACK permitted" : k === 5 ? `SACK ${Array.from({ length: d.length / 8 }, () => `${dv.u32()}-${dv.u32()}`).join(", ")}` : k === 8 ? `Timestamps ${dv.u32()} / ${dv.u32()}` : `Option ${k}: ${hex(d)}`);
      }
      if (opts.length) o.options = opts;
      if (b.length > off) o.payload = hex(b.subarray(off));
      return o;
    },
    tests: [[{ input: "01bbc8220000000100000000a002ffff00000000020405b4010303080402080a0000000a00000000" }, { sourcePort: 443, destinationPort: 51234, sequence: 1, acknowledgement: 0, dataOffset: 40, flags: "SYN", window: 65535, checksum: "0x0000", urgentPointer: 0, options: ["MSS 1460", "NOP", "Window scale 8 (×256)", "SACK permitted", "Timestamps 10 / 0"] }],
      [{ input: "0050d4310000000a0000000550180200abcd0000 4869" }, (o) => (o as { flags: string }).flags === "ACK PSH" && (o as { payload: string }).payload === "4869"]],
  }),
  mk({
    id: "parse-udp", name: "Parse UDP", summary: "Decode a UDP datagram header (hex).", group: "network",
    in: [{ name: "input", label: "Datagram (hex)", kind: "long" }],
    run: (i) => { const r = new Rd(hexIn(i.input)); return { sourcePort: r.u16(), destinationPort: r.u16(), length: r.u16(), checksum: "0x" + r.u16().toString(16).padStart(4, "0"), payload: hex(r.bytes(r.left)) }; },
    tests: [[{ input: "d0e8003500121234abcdef0102030405060708" }, { sourcePort: 53480, destinationPort: 53, length: 18, checksum: "0x1234", payload: "abcdef0102030405060708" }], [{ input: "0043004400080000" }, { sourcePort: 67, destinationPort: 68, length: 8, checksum: "0x0000", payload: "" }]],
  }),
  mk({
    id: "parse-tlsrecord", name: "Parse TLS Record", summary: "Decode TLS records (hex): record layer, handshake messages, hello fields and extensions.", group: "network",
    in: [{ name: "input", label: "TLS bytes (hex)", kind: "long" }],
    run: (i) => {
      const r = new Rd(hexIn(i.input)), out: unknown[] = [];
      const TYPES: Record<number, string> = { 20: "change_cipher_spec", 21: "alert", 22: "handshake", 23: "application_data", 24: "heartbeat" };
      const HS: Record<number, string> = { 0: "hello_request", 1: "client_hello", 2: "server_hello", 4: "new_session_ticket", 8: "encrypted_extensions", 11: "certificate", 12: "server_key_exchange", 13: "certificate_request", 14: "server_hello_done", 15: "certificate_verify", 16: "client_key_exchange", 20: "finished" };
      while (r.left >= 5) {
        const type = r.u8(), version = r.u16(), body = r.bytes(Math.min(r.u16(), r.left)), rec: Record<string, unknown> = { type: TYPES[type] ?? type, version: TLS_VER[version] ?? "0x" + h4(version), length: body.length };
        if (type === 22) {
          const hr = new Rd(body), msgs: unknown[] = [];
          while (hr.left >= 4) {
            const t = hr.u8(), m = hr.bytes(Math.min(hr.u24(), hr.left)), msg: Record<string, unknown> = { type: HS[t] ?? t, length: m.length };
            if (t === 1 || t === 2) {
              const h = parseHello(concat2([t, m.length >> 16, (m.length >> 8) & 255, m.length & 255], m));
              Object.assign(msg, { version: TLS_VER[h.version] ?? h4(h.version), random: h.random, sessionId: h.sessionId || undefined, cipherSuites: h.ciphers.map((c) => (GREASE(c) ? `GREASE 0x${h4(c)}` : CIPHERS[c] ?? `0x${h4(c)}`)), compression: h.compression,
                extensions: h.exts.map((e) => {
                  const name = GREASE(e.type) ? "GREASE" : EXT_NAMES[e.type] ?? `unknown (${e.type})`;
                  const v = e.type === 0 && t === 1 ? sni(e.data) : e.type === 16 ? alpns(e.data).join(", ") : e.type === 10 ? list16(e.data).map((g) => GROUPS[g] ?? (GREASE(g) ? "GREASE" : g)).join(", ") : e.type === 43 ? (t === 1 ? list16(e.data, 1) : [new Rd(e.data).u16()]).map((x) => TLS_VER[x] ?? (GREASE(x) ? "GREASE" : h4(x))).join(", ") : e.data.length ? hex(e.data) : "";
                  return v ? `${name}: ${v}` : name;
                }) });
            } else if (t === 11) { const cr = new Rd(m); if (cr.left > 3) { const all = new Rd(cr.bytes(Math.min(cr.u24(), cr.left))), lens: number[] = []; while (all.left >= 3) lens.push(all.bytes(all.u24()).length); msg.certificates = lens.map((n) => `${n} bytes`); } }
            msgs.push(msg);
          }
          rec.messages = msgs;
        } else if (type === 21 && body.length === 2) rec.alert = `${body[0] === 2 ? "fatal" : "warning"} ${body[1]}`;
        else rec.data = hex(body);
        out.push(rec);
      }
      if (!out.length) throw new Error("No complete TLS record found");
      return out;
    },
    tests: [[{ input: CH }, (o) => { const m = (o as { messages: Record<string, unknown>[] }[])[0].messages[0]; return m.type === "client_hello" && (m.extensions as string[]).includes("server_name: example.com") && (m.extensions as string[]).includes("application_layer_protocol_negotiation: h2, http/1.1") && (m.cipherSuites as string[])[1] === "TLS_AES_128_GCM_SHA256"; }],
      [{ input: "15030300020228" }, [{ type: "alert", version: "TLS 1.2", length: 2, alert: "fatal 40" }]]],
  }),
  mk({
    id: "parse-tlv", name: "Parse TLV", summary: "Split hex data into Tag-Length-Value items with configurable tag and length sizes.", group: "data",
    in: [{ name: "input", label: "Data (hex)", kind: "long" }, { name: "tagBytes", label: "Tag size (bytes)", kind: "number", value: 1 }, { name: "lenBytes", label: "Length size (bytes)", kind: "number", value: 1 }, { name: "ber", label: "BER-style length", kind: "bool", value: false }],
    run: (i) => {
      const r = new Rd(hexIn(i.input)), out: { tag: string; length: number; value: string }[] = [];
      const num = (n: number) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + r.u8(); return v; };
      while (r.left) {
        const tag = hex(r.bytes(Number(i.tagBytes)));
        let len: number;
        if (i.ber) { const f = r.u8(); len = f & 0x80 ? num(f & 0x7f) : f; } else len = num(Number(i.lenBytes));
        out.push({ tag, length: len, value: hex(r.bytes(len)) });
      }
      return out;
    },
    tests: [[{ input: "0103aabbcc0200" }, [{ tag: "01", length: 3, value: "aabbcc" }, { tag: "02", length: 0, value: "" }]], [{ input: "9f02 8102 1234", tagBytes: 2, ber: true }, [{ tag: "9f02", length: 2, value: "1234" }]]],
  }),
  mk({
    id: "ja3-fingerprint", name: "JA3 Fingerprint", summary: "JA3 fingerprint of a TLS ClientHello (hex).", group: "network",
    in: [{ name: "input", label: "ClientHello (hex)", kind: "long" }, { name: "output", kind: "choice", options: ["Hash digest", "JA3 string", "Full details"], value: "Hash digest" }],
    run: (i) => { const h = parseHello(hexIn(i.input)); if (h.kind !== "client") throw new Error("Expected a ClientHello"); const s = ja3(h), d = hex(md5(utf8(s))); return i.output === "JA3 string" ? s : i.output === "Full details" ? { ja3: d, string: s } : d; },
    tests: [[{ input: CH }, "11138d9933242c3a03b6aad35a296476"], [{ input: CH, output: "JA3 string" }, "771,4865-4866-49195,0-10-11-13-16-43,29-23,0"]],
  }),
  mk({
    id: "ja3-sfingerprint", name: "JA3S Fingerprint", summary: "JA3S fingerprint of a TLS ServerHello (hex).", group: "network",
    in: [{ name: "input", label: "ServerHello (hex)", kind: "long" }, { name: "output", kind: "choice", options: ["Hash digest", "JA3S string", "Full details"], value: "Hash digest" }],
    run: (i) => { const h = parseHello(hexIn(i.input)); if (h.kind !== "server") throw new Error("Expected a ServerHello"); const s = ja3s(h), d = hex(md5(utf8(s))); return i.output === "JA3S string" ? s : i.output === "Full details" ? { ja3s: d, string: s } : d; },
    tests: [[{ input: SH }, "f4febc55ea12b31ae17cfb7e614afda8"], [{ input: SH, output: "JA3S string" }, "771,4865,43-51"]],
  }),
  mk({
    id: "ja4-fingerprint", name: "JA4 Fingerprint", summary: "JA4 fingerprint of a TLS ClientHello (hex), with the raw form.", group: "network",
    in: [{ name: "input", label: "ClientHello (hex)", kind: "long" }, { name: "transport", kind: "choice", options: ["TCP", "QUIC", "DTLS"], value: "TCP" }, { name: "output", kind: "choice", options: ["JA4", "JA4_r", "Both"], value: "JA4" }],
    run: (i) => { const h = parseHello(hexIn(i.input)); if (h.kind !== "client") throw new Error("Expected a ClientHello"); const r = ja4(h, ({ TCP: "t", QUIC: "q", DTLS: "d" } as Record<string, string>)[String(i.transport)]); return i.output === "JA4" ? r.ja4 : i.output === "JA4_r" ? r.ja4_r : r; },
    tests: [[{ input: CH }, "t13d0306h2_5559582ccdc4_fb71836bce29"], [{ input: CH, output: "JA4_r" }, "t13d0306h2_1301,1302,c02b_000a,000b,000d,002b_0403,0804"]],
  }),
  mk({
    id: "ja4-server-fingerprint", name: "JA4S Fingerprint", summary: "JA4S fingerprint of a TLS ServerHello (hex).", group: "network",
    in: [{ name: "input", label: "ServerHello (hex)", kind: "long" }, { name: "transport", kind: "choice", options: ["TCP", "QUIC", "DTLS"], value: "TCP" }, { name: "output", kind: "choice", options: ["JA4S", "JA4S_r", "Both"], value: "JA4S" }],
    run: (i) => { const h = parseHello(hexIn(i.input)); if (h.kind !== "server") throw new Error("Expected a ServerHello"); const r = ja4s(h, ({ TCP: "t", QUIC: "q", DTLS: "d" } as Record<string, string>)[String(i.transport)]); return i.output === "JA4S" ? r.ja4s : i.output === "JA4S_r" ? r.ja4s_r : r; },
    tests: [[{ input: SH }, "t130200_1301_a56c5b993250"], [{ input: SH, output: "JA4S_r" }, "t130200_1301_002b,0033"]],
  }),
  ...(["client", "server"] as const).map((side) => mk({
    id: `hassh${side}-fingerprint`, name: `HASSH ${side === "client" ? "Client" : "Server"} Fingerprint`, summary: `HASSH${side === "server" ? "Server" : ""} fingerprint of an SSH KEXINIT message (hex).`, group: "network",
    in: [{ name: "input", label: "KEXINIT packet or payload (hex)", kind: "long" }, { name: "output", kind: "choice", options: ["Hash digest", "HASSH algorithms string", "Full details"], value: "Hash digest" }],
    run: (i) => hassh(hexIn(i.input), side === "server", String(i.output)),
    tests: [[{ input: KEX }, side === "client" ? "e97d07603350d1111ec2b64bf25413c9" : "9c57946ab365c9be9627c40ff6066798"], [{ input: kexPacket, output: "HASSH algorithms string" }, side === "client" ? "curve25519-sha256;aes128-ctr;hmac-sha2-256;none" : "curve25519-sha256;aes256-ctr;hmac-sha2-512;none"]],
  })),
  mk({
    id: "mac-address-generator", name: "MAC Address Generator", summary: "Generate random MAC addresses with an optional prefix, case and separator.", group: "network",
    in: [{ name: "count", kind: "number", value: 1 }, { name: "prefix", label: "Prefix (hex, optional)" }, { name: "separator", kind: "choice", options: [":", "-", ".", "none"], value: ":" }, { name: "case", kind: "choice", options: ["lower", "upper"], value: "lower" }, { name: "local", label: "Locally administered unicast", kind: "bool", value: false }],
    run: (i) => {
      const pre = String(i.prefix ?? "").replace(/[^0-9a-f]/gi, "");
      if (pre.length > 12) throw new Error("Prefix is longer than a MAC address");
      return Array.from({ length: Math.max(1, Math.min(1000, Number(i.count) || 1)) }, () => {
        let h = (pre + hex(rand(6))).slice(0, 12);
        if (i.local && pre.length < 2) h = ((parseInt(h.slice(0, 2), 16) & 0xfc) | 2).toString(16).padStart(2, "0") + h.slice(2);
        if (i.case === "upper") h = h.toUpperCase();
        return i.separator === "none" ? h : i.separator === "." ? h.match(/.{4}/g)!.join(".") : h.match(/.{2}/g)!.join(String(i.separator));
      }).join("\n");
    },
    tests: [[{ count: 3, prefix: "00:11:22" }, (o) => String(o).split("\n").length === 3 && String(o).split("\n").every((m) => /^00:11:22(:[0-9a-f]{2}){3}$/.test(m))], [{ separator: ".", case: "upper", local: true }, (o) => /^[0-9A-F]{4}\.[0-9A-F]{4}\.[0-9A-F]{4}$/.test(String(o)) && (parseInt(String(o).slice(0, 2), 16) & 3) === 2]],
  }),
  mk({
    id: "mac-address-lookup", name: "MAC Address Lookup", summary: "Decode a MAC address: OUI, unicast/multicast, local/universal, and vendor from an on-device list.", group: "network",
    in: [{ name: "mac", label: "MAC address", value: "b8:27:eb:12:34:56" }],
    run: (i) => {
      const h = String(i.mac).replace(/[^0-9a-f]/gi, "").toLowerCase();
      if (h.length !== 12) throw new Error("Enter a 6-byte MAC address");
      const first = parseInt(h.slice(0, 2), 16);
      const vendor = h === "ffffffffffff" ? "Broadcast" : h.startsWith("01005e") ? "IPv4 multicast" : h.startsWith("3333") ? "IPv6 multicast" : OUI[h.slice(0, 6)] ?? OUI[h.slice(0, 4)] ?? "Not in the on-device vendor list";
      return { mac: h.match(/../g)!.join(":"), oui: h.slice(0, 6).match(/../g)!.join(":").toUpperCase(), vendor, cast: first & 1 ? "multicast" : "unicast", administration: first & 2 ? "locally administered" : "universally administered (vendor-assigned)" };
    },
    tests: [[{ mac: "B8-27-EB-12-34-56" }, { mac: "b8:27:eb:12:34:56", oui: "B8:27:EB", vendor: "Raspberry Pi Foundation", cast: "unicast", administration: "universally administered (vendor-assigned)" }], [{ mac: "02:42:ac:11:00:02" }, (o) => (o as { vendor: string; administration: string }).vendor.startsWith("Docker") && (o as { administration: string }).administration === "locally administered"]],
  }),
  mk({
    id: "parse-uri", name: "Parse URI", summary: "Split a URI into protocol, credentials, host, port, path, query arguments and fragment.", group: "network",
    in: [{ name: "uri", kind: "long" }],
    run: (i) => parseUri(String(i.uri)),
    tests: [[{ uri: "https://user:p%40ss@example.com:8080/a/b%20c?x=1&y=hello+world&z#frag" }, { protocol: "https", username: "user", password: "p@ss", hostname: "example.com", port: "8080", path: "/a/b c", arguments: { x: "1", y: "hello world", z: "" }, hash: "frag" }], [{ uri: "mailto:someone@example.org" }, { protocol: "mailto", path: "someone@example.org" }]],
  }),
  mk({
    id: "parse-user-agent", name: "Parse User Agent", summary: "Identify browser, engine, OS and device type from a User-Agent string.", group: "network",
    in: [{ name: "ua", label: "User-Agent", kind: "long" }],
    run: (i) => parseUA(String(i.ua)),
    tests: [[{ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.2210.91" }, { browser: "Edge", version: "120.0.2210.91", engine: "Blink", os: "Windows", osVersion: "10/11", device: "desktop" }],
      [{ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1" }, { browser: "Safari", version: "17.2", engine: "WebKit", os: "iOS", osVersion: "17.2", device: "mobile", model: "iPhone" }],
      [{ ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36" }, (o) => (o as Record<string, string>).model === "Pixel 8" && (o as Record<string, string>).browser === "Chrome"]],
  }),
  mk({
    id: "http-status", name: "HTTP Status Codes", summary: "Look up HTTP status codes by number or by words in their name or meaning.", group: "network",
    in: [{ name: "query", label: "Code or search", value: "" }],
    run: (i) => { const q = String(i.query ?? "").trim().toLowerCase(); const hits = STATUS.filter(([c, n, d]) => !q || String(c).startsWith(q.replace(/x+$/, "")) || `${n} ${d}`.toLowerCase().includes(q)); return hits.length ? hits.map(([c, n, d]) => `${c} ${n}: ${d}`).join("\n") : "No matching status code"; },
    tests: [[{ query: "418" }, "418 I'm a teapot: April Fools' (RFC 2324); refuses to brew coffee."], [{ query: "redirect" }, (o) => String(o).includes("307 Temporary Redirect") && String(o).includes("308 Permanent Redirect")], [{ query: "5xx" }, (o) => String(o).split("\n").length === 11]],
  }),
  mk({
    id: "http-headers-reference", name: "HTTP Headers Reference", summary: "Search common HTTP headers: whether they are request or response headers and what they do.", group: "network",
    in: [{ name: "query", label: "Search", value: "" }],
    run: (i) => { const q = String(i.query ?? "").trim().toLowerCase(); const hits = HEADERS.filter(([n, k, d]) => !q || `${n} ${k} ${d}`.toLowerCase().includes(q)); return hits.length ? hits.map(([n, k, d]) => `${n} (${k}): ${d}`).join("\n") : "No matching header"; },
    tests: [[{ query: "hsts" }, "Strict-Transport-Security (Response): Always use HTTPS for this host (HSTS)."], [{ query: "cors" }, (o) => String(o).includes("Access-Control-Allow-Origin") && String(o).includes("Origin (Request)")]],
  }),
  mk({
    id: "httpie-generator", name: "HTTPie Command Generator", summary: "Build an HTTPie command line from a method, URL, headers, query and body.", group: "network",
    in: [{ name: "method", kind: "choice", options: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"], value: "GET" }, { name: "url", value: "https://example.com/api" }, { name: "headers", label: "Headers (Name: value per line)", kind: "long" }, { name: "query", label: "Query (name=value per line)", kind: "long" }, { name: "body", label: "JSON body (object)", kind: "long" }, { name: "form", label: "Send as form", kind: "bool", value: false }, { name: "auth", label: "Basic auth (user:pass)" }],
    run: (i) => {
      const q = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
      const parts = ["http"];
      if (i.form) parts.push("--form");
      if (i.auth) parts.push("--auth", q(String(i.auth)));
      parts.push(String(i.method), q(String(i.url)));
      for (const l of lines(i.headers).filter((x) => x.includes(":"))) { const k = l.indexOf(":"); parts.push(q(`${l.slice(0, k).trim()}:${l.slice(k + 1).trim()}`)); }
      for (const l of lines(i.query).filter((x) => x.includes("="))) { const k = l.indexOf("="); parts.push(q(`${l.slice(0, k).trim()}==${l.slice(k + 1).trim()}`)); }
      if (String(i.body ?? "").trim()) {
        const b = JSON.parse(String(i.body));
        if (!b || typeof b !== "object" || Array.isArray(b)) throw new Error("The body must be a JSON object");
        for (const [k, v] of Object.entries(b)) parts.push(q(typeof v === "string" ? `${k}=${v}` : `${k}:=${JSON.stringify(v)}`));
      }
      return parts.join(" ");
    },
    tests: [[{ method: "POST", url: "https://api.example.com/users", headers: "Authorization: Bearer abc", query: "page=2", body: '{"name":"Ada Lovelace","age":36,"admin":true}' }, "http POST https://api.example.com/users 'Authorization:Bearer abc' page==2 'name=Ada Lovelace' age:=36 admin:=true"], [{ url: "example.com", auth: "me:pw" }, "http --auth me:pw GET example.com"]],
  }),
  mk({
    id: "haversine-distance", name: "Haversine Distance", summary: "Great-circle distance between two latitude/longitude points.", group: "number",
    in: [{ name: "from", label: "From (lat, lon)", value: "51.5007, -0.1246" }, { name: "to", label: "To (lat, lon)", value: "40.6892, -74.0445" }, { name: "unit", kind: "choice", options: ["km", "m", "mi", "nmi"], value: "km" }],
    run: (i) => {
      const pt = (s: unknown) => { const v = String(s).split(/[,\s]+/).filter(Boolean).map(Number); if (v.length !== 2 || v.some(isNaN) || Math.abs(v[0]) > 90 || Math.abs(v[1]) > 180) throw new Error(`Not a "lat, lon" pair: ${s}`); return v.map((x) => (x * Math.PI) / 180); };
      const [a, b] = [pt(i.from), pt(i.to)], R = 6371008.8;
      const h = Math.sin((b[0] - a[0]) / 2) ** 2 + Math.cos(a[0]) * Math.cos(b[0]) * Math.sin((b[1] - a[1]) / 2) ** 2;
      const m = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
      return +(m / ({ km: 1000, m: 1, mi: 1609.344, nmi: 1852 } as Record<string, number>)[String(i.unit)]).toFixed(3);
    },
    tests: [[{ from: "0, 0", to: "0, 1", unit: "km" }, 111.195], [{ from: "51.5007, -0.1246", to: "40.6892, -74.0445", unit: "mi" }, 3464.05], [{ from: "10, 10", to: "10, 10" }, 0]],
  }),
];
