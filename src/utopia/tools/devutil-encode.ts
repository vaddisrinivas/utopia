import { b64, file, hex, str, unb64, unhex, utf8, type Bytes, type Check, type Tool } from "./kit";
import { bigOf, ch, fil, long, nf, rand, S, N, T, txt, bool } from "./devutil-lib";

// ---- Base32 (RFC 4648) ----
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const base32 = (b: Uint8Array, pad = true) => {
  let out = "", bits = 0, acc = 0;
  for (const x of b) { acc = (acc << 8) | x; bits += 8; while (bits >= 5) out += B32[(acc >>> (bits -= 5)) & 31]; }
  if (bits) out += B32[(acc << (5 - bits)) & 31];
  return pad ? out.padEnd(Math.ceil(out.length / 8) * 8, "=") : out;
};
export const unbase32 = (s: string) => {
  const t = s.toUpperCase().replace(/[\s=-]/g, ""), out: number[] = [];
  let bits = 0, acc = 0;
  for (const c of t) { const v = B32.indexOf(c); if (v < 0) throw new Error(`Not Base32: "${c}"`); acc = ((acc << 5) | v) & 0xffff; bits += 5; if (bits >= 8) out.push((acc >>> (bits -= 8)) & 255); }
  return Uint8Array.from(out);
};

// ---- Quoted-printable (RFC 2045) ----
const qpEncode = (s: string) => s.split(/\r?\n/).map((line) => {
  const b = utf8(line), toks: string[] = [];
  b.forEach((x, i) => toks.push((x === 9 || x === 32) && i < b.length - 1 ? String.fromCharCode(x) : x >= 33 && x <= 126 && x !== 61 ? String.fromCharCode(x) : "=" + x.toString(16).toUpperCase().padStart(2, "0")));
  const out: string[] = []; let cur = "";
  for (const t of toks) { if (cur.length + t.length > 75) (out.push(cur + "="), (cur = "")); cur += t; }
  return [...out, cur].join("\n");
}).join("\n");
const qpDecode = (s: string) => {
  const t = s.replace(/=\r?\n/g, ""), out: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) (out.push(parseInt(t.slice(i + 1, i + 3), 16)), (i += 2));
    else out.push(...utf8(t[i]));
  }
  return str(Uint8Array.from(out));
};

// ---- Hex dumps ----
const dump = (b: Uint8Array) => {
  const rows: string[] = [];
  for (let o = 0; o < b.length; o += 16) {
    const row = b.subarray(o, o + 16); let h = "";
    for (let i = 0; i < 16; i++) h += (i < row.length ? row[i].toString(16).padStart(2, "0") : "  ") + " " + (i === 7 ? " " : "");
    rows.push(`${o.toString(16).padStart(8, "0")}  ${h} |${Array.from(row, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : ".")).join("")}|`);
  }
  if (b.length) rows.push(b.length.toString(16).padStart(8, "0"));
  return rows.join("\n");
};
/** Accepts `hexdump -C`, `xxd` and plain `xxd -p` hex. */
const undump = (s: string) => {
  let h = "";
  for (const line of s.split(/\r?\n/)) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^\s*[0-9a-f]+:\s?(.*)$/i))) h += m[1].slice(0, 39).replace(/\s/g, ""); // xxd: 8 groups of 4 hex digits
    else if ((m = line.match(/^\s*[0-9a-f]{6,}\s{2}(.*?)(\s+\|.*\|)?\s*$/i))) h += m[1].replace(/\s/g, ""); // hexdump -C
    else if (/^\s*[0-9a-f]{6,}\s*$/i.test(line) && line.trim().length === 8) continue; // final offset line
    else h += line.replace(/\s/g, "");
  }
  if (/[^0-9a-f]/i.test(h) || h.length & 1) throw new Error("That doesn't look like a hex dump");
  return unhex(h);
};

// ---- MIME types ----
const MIME: Record<string, string> = Object.fromEntries(`
aac audio/aac|abw application/x-abiword|apk application/vnd.android.package-archive|arc application/x-freearc|avif image/avif|avi video/x-msvideo|azw application/vnd.amazon.ebook
bin application/octet-stream|bmp image/bmp|bz application/x-bzip|bz2 application/x-bzip2|c text/x-c|cpp text/x-c++|cs text/x-csharp|csh application/x-csh|css text/css|csv text/csv
dmg application/x-apple-diskimage|doc application/msword|docx application/vnd.openxmlformats-officedocument.wordprocessingml.document|eot application/vnd.ms-fontobject|eml message/rfc822|epub application/epub+zip
exe application/vnd.microsoft.portable-executable|flac audio/flac|gif image/gif|go text/x-go|gz application/gzip|heic image/heic|heif image/heif|htm text/html|html text/html|ico image/vnd.microsoft.icon|ics text/calendar
jar application/java-archive|java text/x-java-source|jpeg image/jpeg|jpg image/jpeg|js text/javascript|json application/json|jsonld application/ld+json|jxl image/jxl|key application/vnd.apple.keynote|kt text/x-kotlin
m4a audio/mp4|m4v video/x-m4v|md text/markdown|mid audio/midi|midi audio/midi|mjs text/javascript|mkv video/x-matroska|mov video/quicktime|mp3 audio/mpeg|mp4 video/mp4|mpeg video/mpeg|mpkg application/vnd.apple.installer+xml
numbers application/vnd.apple.numbers|odp application/vnd.oasis.opendocument.presentation|ods application/vnd.oasis.opendocument.spreadsheet|odt application/vnd.oasis.opendocument.text|oga audio/ogg|ogg audio/ogg|ogv video/ogg|ogx application/ogg|opus audio/opus|otf font/otf
pages application/vnd.apple.pages|pdf application/pdf|php application/x-httpd-php|png image/png|ppt application/vnd.ms-powerpoint|pptx application/vnd.openxmlformats-officedocument.presentationml.presentation|ps application/postscript|psd image/vnd.adobe.photoshop|py text/x-python
rar application/vnd.rar|rb text/x-ruby|rs text/x-rust|rtf application/rtf|sh application/x-sh|sql application/sql|svg image/svg+xml|swift text/x-swift|tar application/x-tar|tif image/tiff|tiff image/tiff|toml application/toml|ts video/mp2t|tsv text/tab-separated-values|ttf font/ttf|txt text/plain
vcf text/vcard|vsd application/vnd.visio|wasm application/wasm|wav audio/wav|weba audio/webm|webm video/webm|webmanifest application/manifest+json|webp image/webp|woff font/woff|woff2 font/woff2|xhtml application/xhtml+xml|xls application/vnd.ms-excel
xlsx application/vnd.openxmlformats-officedocument.spreadsheetml.sheet|xml application/xml|xul application/vnd.mozilla.xul+xml|yaml application/yaml|yml application/yaml|zip application/zip|7z application/x-7z-compressed|3gp video/3gpp|3g2 video/3gpp2`
  .trim().split(/[|\n]/).map((p) => p.trim().split(" ") as [string, string]));
export const mimeOf = (name: string) => MIME[name.toLowerCase().replace(/^.*\./, "")];

// ---- Bases ----
const DIG = "0123456789abcdefghijklmnopqrstuvwxyz";
const parseBase = (s: string, base: number) => {
  const t = s.trim().toLowerCase().replace(/[_\s]/g, ""), neg = t.startsWith("-");
  let x = 0n;
  for (const c of t.replace(/^[-+]/, "")) { const d = DIG.indexOf(c); if (d < 0 || d >= base) throw new Error(`"${c}" isn't a base-${base} digit`); x = x * BigInt(base) + BigInt(d); }
  return neg ? -x : x;
};
const autoBase = (s: string): [string, number] => { const m = s.trim().match(/^([-+]?)0([xob])(.*)$/i); return m ? [m[1] + m[3], { x: 16, o: 8, b: 2 }[m[2].toLowerCase() as "x"]!] : [s, 10]; };

// ---- chmod ----
const chmod = (mode: string) => {
  let m = mode.trim(), n: number;
  if (/^[0-7]{3,4}$/.test(m)) n = parseInt(m, 8);
  else {
    m = m.replace(/^[-dlcbps](?=[-rwxsStT]{9}$)/, "");
    if (!/^[-r][-w][-xsS][-r][-w][-xsS][-r][-w][-xtT]$/.test(m)) throw new Error("Give an octal mode like 755 or a symbolic one like rwxr-xr-x");
    n = 0;
    for (let i = 0; i < 9; i++) if (m[i] !== "-" && !"ST".includes(m[i])) n |= 1 << (8 - i);
    if (/[sS]/.test(m[2])) n |= 0o4000; if (/[sS]/.test(m[5])) n |= 0o2000; if (/[tT]/.test(m[8])) n |= 0o1000;
  }
  const sym = Array.from({ length: 9 }, (_, i) => ((n >> (8 - i)) & 1 ? "rwx"[i % 3] : "-")).join("").split("");
  const sp = (i: number, bit: number, c: string) => { if (n & bit) sym[i] = sym[i] === "x" ? c : c.toUpperCase(); };
  sp(2, 0o4000, "s"); sp(5, 0o2000, "s"); sp(8, 0o1000, "t");
  const who = (k: number) => ["read", "write", "execute"].filter((_, j) => (n >> (8 - k * 3 - j)) & 1).join(", ") || "none";
  const oct = (n & 0o7000 ? n.toString(8).padStart(4, "0") : (n & 0o777).toString(8).padStart(3, "0"));
  return { octal: oct, symbolic: sym.join(""), owner: who(0), group: who(1), others: who(2), command: `chmod ${oct} file` };
};

// ---- URL parsing (RFC 3986 appendix B; no URL global needed) ----
const TRACK = /^(utm_\w+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|li_fat_id|mc_cid|mc_eid|igshid|igsh|_hsenc|_hsmi|__hssc|__hstc|__hsfp|hsctatracking|mkt_tok|oly_anon_id|oly_enc_id|vero_id|_openstat|wickedid|rb_clickid|s_cid|ref_src|ref_url|spm|si)$/i;
const dec = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };
const parseUrl = (u: string) => {
  const m = u.trim().match(/^(([^:/?#]+):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?$/)!;
  const auth = m[4] ?? "", at = auth.lastIndexOf("@"), user = at >= 0 ? auth.slice(0, at) : "", hp = at >= 0 ? auth.slice(at + 1) : auth;
  const hm = hp.match(/^(\[[^\]]+\]|[^:]*)(?::(\d*))?$/) ?? [hp, hp, ""];
  const pairs = (m[7] ?? "").split("&").filter(Boolean).map((p) => { const i = p.indexOf("="); return i < 0 ? [p, ""] : [p.slice(0, i), p.slice(i + 1)]; });
  const kept = pairs.filter(([k]) => !TRACK.test(dec(k)));
  const scheme = (m[2] ?? "").toLowerCase();
  return {
    scheme, username: dec(user.split(":")[0] ?? ""), password: user.includes(":") ? dec(user.slice(user.indexOf(":") + 1)) : "",
    host: hm[1].toLowerCase(), port: hm[2] ? Number(hm[2]) : { http: 80, https: 443, ftp: 21, ws: 80, wss: 443 }[scheme] ?? null,
    path: m[5] || (m[4] !== undefined ? "/" : ""), query: Object.fromEntries(pairs.map(([k, v]) => [dec(k), dec(v)])), fragment: m[9] !== undefined ? dec(m[9]) : "",
    removed: pairs.filter(([k]) => TRACK.test(dec(k))).map(([k]) => dec(k)),
    clean: `${m[1] ?? ""}${m[3] ?? ""}${m[5]}${kept.length ? "?" + kept.map(([k, v]) => (v || u.includes(k + "=") ? `${k}=${v}` : k)).join("&") : ""}${m[8] ?? ""}`,
  };
};

// ---- UUID / ULID ----
const fmtUuid = (b: Uint8Array) => hex(b).replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
export const uuid4 = () => { const b = rand(16); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80; return fmtUuid(b); };
const uuid7 = (ms = Date.now()) => { const b = rand(16); for (let i = 0; i < 6; i++) b[i] = Math.floor(ms / 2 ** (8 * (5 - i))) & 255; b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80; return fmtUuid(b); };
const CROCK = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ulids = (count: number, ms = Date.now()) => {
  let r = BigInt("0x" + hex(rand(10)));
  const time = Array.from({ length: 10 }, (_, i) => CROCK[Math.floor(ms / 32 ** (9 - i)) % 32]).join("");
  return Array.from({ length: count }, () => { const s = Array.from({ length: 16 }, (_, i) => CROCK[Number((r >> BigInt(5 * (15 - i))) & 31n)]).join(""); r = (r + 1n) & ((1n << 80n) - 1n); return time + s; }); // monotonic within one millisecond
};
const ulidTime = (id: string) => [...id.slice(0, 10).toUpperCase()].reduce((t, c) => t * 32 + CROCK.indexOf(c), 0);

// ---- SemVer 2.0.0 ----
type SV = { major: number; minor: number; patch: number; prerelease: (string | number)[]; build: string[] };
const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const sv = (v: string): SV => {
  const m = v.trim().match(SEMVER); if (!m) throw new Error(`Not a semantic version: ${v}`);
  return { major: +m[1], minor: +m[2], patch: +m[3], prerelease: m[4] ? m[4].split(".").map((x) => (/^\d+$/.test(x) ? +x : x)) : [], build: m[5] ? m[5].split(".") : [] };
};
const svStr = (v: SV) => `${v.major}.${v.minor}.${v.patch}${v.prerelease.length ? "-" + v.prerelease.join(".") : ""}${v.build.length ? "+" + v.build.join(".") : ""}`;
const svCmp = (a: SV, b: SV) => {
  for (const k of ["major", "minor", "patch"] as const) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
  const [p, q] = [a.prerelease, b.prerelease];
  if (!p.length || !q.length) return p.length === q.length ? 0 : p.length ? -1 : 1;
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1; if (q[i] === undefined) return 1;
    if (p[i] === q[i]) continue;
    const [x, y] = [p[i], q[i]];
    if (typeof x === "number" && typeof y === "number") return x < y ? -1 : 1;
    if (typeof x === "number") return -1; if (typeof y === "number") return 1;
    return x < y ? -1 : 1;
  }
  return 0;
};
const bump = (v: SV, part: "major" | "minor" | "patch"): SV => { // npm rules: bumping a pre-release to its own release just drops the tag
  const pre = v.prerelease.length > 0, base = { ...v, prerelease: [], build: [] };
  if (part === "major") return pre && !v.minor && !v.patch ? base : { ...base, major: v.major + 1, minor: 0, patch: 0 };
  if (part === "minor") return pre && !v.patch ? base : { ...base, minor: v.minor + 1, patch: 0 };
  return pre ? base : { ...base, patch: v.patch + 1 };
};

export const tools: Tool[] = [
  T("util.base32-encode", "Base32 Encode", "encode", "Turn a file into Base32 text (RFC 4648).", [fil("input"), bool("padding", true)],
    (i) => base32((i.input as Bytes).data, i.padding !== false),
    [[{ input: file("a.txt", "foobar"), padding: true }, "MZXW6YTBOI======"], [{ input: file("a.txt", "f"), padding: false }, "MY"]]),
  T("util.base32-decode", "Base32 Decode", "encode", "Turn Base32 text back into the original bytes.", [long("text"), txt("name", "decoded.bin", { label: "File name" })],
    (i) => file(S(i.name, "decoded.bin"), unbase32(S(i.text))),
    [[{ text: "MZXW6YTBOI======", name: "x.txt" }, file("x.txt", "foobar")], [{ text: "mzxw 6ytb oi", name: "x.txt" }, file("x.txt", "foobar")]]),
  T("util.base64-encode", "Base64 Encode", "encode", "Turn a file into one line of Base64 text.", [fil("input"), bool("url_safe", false, { label: "URL-safe alphabet" })],
    (i) => { const s = b64((i.input as Bytes).data); return i.url_safe ? s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : s; },
    [[{ input: file("a", "hello?>") }, "aGVsbG8/Pg=="], [{ input: file("a", "hello?>"), url_safe: true }, "aGVsbG8_Pg"]]),
  T("util.base64-decode", "Base64 Decode", "encode", "Turn Base64 (one line or wrapped, standard or URL-safe) back into the original file.", [long("text"), txt("name", "decoded.bin", { label: "File name" })],
    (i) => file(S(i.name, "decoded.bin"), unb64(S(i.text).replace(/-/g, "+").replace(/_/g, "/"))),
    [[{ text: "aGVsbG8/\nPg==", name: "h.txt" }, file("h.txt", "hello?>")], [{ text: "aGVsbG8_Pg", name: "h.txt" }, file("h.txt", "hello?>")]]),
  T("util.hex-encode", "Hex Encode", "encode", "A file's bytes as plain hex.", [fil("input"), bool("uppercase")],
    (i) => { const h = hex((i.input as Bytes).data); return i.uppercase ? h.toUpperCase() : h; },
    [[{ input: file("a", new Uint8Array([0, 255, 16])) }, "00ff10"], [{ input: file("a", "Hi"), uppercase: true }, "4869"]]),
  T("util.hex-decode", "Hex Decode", "encode", "Plain hex (spaces, colons and 0x allowed) back into bytes.", [long("text"), txt("name", "decoded.bin", { label: "File name" })],
    (i) => { const t = S(i.text).replace(/0x/gi, "").replace(/[\s:,-]/g, ""); if (/[^0-9a-f]/i.test(t) || t.length & 1) throw new Error("Not valid hex"); return file(S(i.name, "decoded.bin"), unhex(t)); },
    [[{ text: "48 65:6C 0x6c 6f", name: "h.txt" }, file("h.txt", "Hello")]]),
  T("util.hexdump", "Hex Dump", "encode", "Offset, hex bytes and printable text, like hexdump -C.", [fil("input")], (i) => dump((i.input as Bytes).data),
    [[{ input: file("a", "Hello, world!\nThis is a dump test.\n") }, "00000000  48 65 6c 6c 6f 2c 20 77  6f 72 6c 64 21 0a 54 68  |Hello, world!.Th|\n00000010  69 73 20 69 73 20 61 20  64 75 6d 70 20 74 65 73  |is is a dump tes|\n00000020  74 2e 0a                                          |t..|\n00000023"],
      [{ input: file("a", new Uint8Array()) }, ""]]),
  T("util.from-hexdump", "Hex Dump to Bytes", "encode", "Rebuild a file from an xxd, hexdump -C or plain hex dump.", [long("text"), txt("name", "restored.bin", { label: "File name" })],
    (i) => file(S(i.name, "restored.bin"), undump(S(i.text))),
    [[{ text: "00000000: 4865 6c6c 6f2c 2077 6f72 6c64 210a 5468  Hello, world!.Th\n00000010: 6973 2069 7320 6120 6475 6d70 2074 6573  is is a dump tes\n00000020: 742e 0a                                  t..", name: "r" }, file("r", "Hello, world!\nThis is a dump test.\n")],
      [{ text: "00000000  48 65 6c 6c 6f 2c 20 77  6f 72 6c 64 21 0a 54 68  |Hello, world!.Th|\n00000010  69 73 20 69 73 20 61 20  64 75 6d 70 20 74 65 73  |is is a dump tes|\n00000020  74 2e 0a                                          |t..|\n00000023", name: "r" }, file("r", "Hello, world!\nThis is a dump test.\n")],
      [{ text: "48656c6c6f\n0a", name: "r" }, file("r", "Hello\n")]]),
  T("util.qp-encode", "Quoted-Printable Encode", "encode", "Encode text as MIME quoted-printable (UTF-8, 76-column lines).", [long("text")], (i) => qpEncode(S(i.text)),
    [[{ text: "Café = ok " }, "Caf=C3=A9 =3D ok=20"], [{ text: "x".repeat(80) }, "x".repeat(75) + "=\n" + "xxxxx"]]),
  T("util.qp-decode", "Quoted-Printable Decode", "encode", "Decode MIME quoted-printable text.", [long("text")], (i) => qpDecode(S(i.text)),
    [[{ text: "Caf=C3=A9 =3D=\n ok" }, "Café = ok"]]),
  T("util.mime-lookup", "MIME Type for Extension", "dev", "The MIME type for a file name or extension.", [txt("name", "photo.jpg")],
    (i) => mimeOf(S(i.name).trim()) ?? "application/octet-stream (unknown extension)",
    [[{ name: "report.PDF" }, "application/pdf"], [{ name: ".webp" }, "image/webp"], [{ name: "x.qqq" }, "application/octet-stream (unknown extension)"]]),
  T("dev.base-convert", "Number Base Converter", "number", "Convert an integer of any size between bases 2–36 (auto-detects 0x, 0o, 0b).", [txt("value", "0xff"), nf("from_base", 0, { hint: "0 = auto" }), nf("to_base", 16)],
    (i) => {
      const fb = N(i.from_base, 0), tb = N(i.to_base, 16);
      if (tb < 2 || tb > 36 || (fb && (fb < 2 || fb > 36))) throw new Error("Bases go from 2 to 36");
      const [v, b] = fb ? [S(i.value), fb] : autoBase(S(i.value)), x = parseBase(v, b);
      return { decimal: x.toString(), hex: x.toString(16), octal: x.toString(8), binary: x.toString(2), [`base${tb}`]: x.toString(tb) };
    },
    [[{ value: "0xff", from_base: 0, to_base: 36 }, { decimal: "255", hex: "ff", octal: "377", binary: "11111111", base36: "73" }],
      [{ value: "zz", from_base: 36, to_base: 2 }, { decimal: "1295", hex: "50f", octal: "2417", binary: "10100001111", base2: "10100001111" }],
      [{ value: "18446744073709551616", from_base: 10, to_base: 16 }, { decimal: "18446744073709551616", hex: "10000000000000000", octal: "2000000000000000000000", binary: "1" + "0".repeat(64), base16: "10000000000000000" }]]),
  T("util.to-base", "Decimal to Base N", "number", "An integer written in binary, octal, hex or any base 2–16.", [txt("n", "255"), nf("base", 2)],
    (i) => { const b = N(i.base, 2); if (b < 2 || b > 16) throw new Error("Base must be 2–16"); return bigOf(i.n).toString(b); },
    [[{ n: "255", base: 2 }, "11111111"], [{ n: "-4095", base: 16 }, "-fff"]]),
  T("dev.chmod", "chmod Calculator", "dev", "Convert Unix permissions between 755 and rwxr-xr-x (with setuid, setgid, sticky).", [txt("mode", "755")], (i) => chmod(S(i.mode)),
    [[{ mode: "755" }, { octal: "755", symbolic: "rwxr-xr-x", owner: "read, write, execute", group: "read, execute", others: "read, execute", command: "chmod 755 file" }],
      [{ mode: "-rw-r-----" }, { octal: "640", symbolic: "rw-r-----", owner: "read, write", group: "read", others: "none", command: "chmod 640 file" }],
      [{ mode: "1777" }, { octal: "1777", symbolic: "rwxrwxrwt", owner: "read, write, execute", group: "read, write, execute", others: "read, write, execute", command: "chmod 1777 file" }],
      [{ mode: "rwSr--r--" }, { octal: "4644", symbolic: "rwSr--r--", owner: "read, write", group: "read", others: "read", command: "chmod 4644 file" }]]),
  T("dev.url-parse", "URL Parser & Cleaner", "dev", "Split a URL into its parts and query parameters, and strip tracking parameters.", [txt("url", "https://example.com/a?utm_source=x&id=7")], (i) => parseUrl(S(i.url)),
    [[{ url: "https://bob:pw@Shop.Example.com:8443/p/a%20b?id=7&utm_source=news&q=a+b&fbclid=XYZ#top" },
      { scheme: "https", username: "bob", password: "pw", host: "shop.example.com", port: 8443, path: "/p/a%20b", query: { id: "7", utm_source: "news", q: "a b", fbclid: "XYZ" }, fragment: "top", removed: ["utm_source", "fbclid"], clean: "https://bob:pw@Shop.Example.com:8443/p/a%20b?id=7&q=a+b#top" }],
      [{ url: "http://[::1]/" }, { scheme: "http", username: "", password: "", host: "[::1]", port: 80, path: "/", query: {}, fragment: "", removed: [], clean: "http://[::1]/" }]]),
  T("util.uuid", "UUID", "dev", "Random UUIDs: v4 (random) or v7 (time-ordered).", [ch("version", ["v4", "v7"]), nf("count", 1)],
    (i) => Array.from({ length: Math.min(1000, Math.max(1, N(i.count, 1))) }, () => (S(i.version) === "v7" ? uuid7() : uuid4())).join("\n"),
    [[{ version: "v4", count: 3 }, (o) => String(o).split("\n").length === 3 && String(o).split("\n").every((u) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u))],
      [{ version: "v7" }, (o) => /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/.test(String(o)) && Math.abs(parseInt(String(o).replace(/-/g, "").slice(0, 12), 16) - Date.now()) < 5000]]),
  T("dev.ulid", "ULID Generator", "dev", "Time-sortable ULIDs: 48-bit milliseconds + 80 random bits in Crockford Base32.", [nf("count", 1)],
    (i) => ulids(Math.min(1000, Math.max(1, N(i.count, 1)))).join("\n"),
    [[{ count: 5 }, (o) => { const a = String(o).split("\n"); return a.length === 5 && a.every((u) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(u)) && [...a].sort().join() === a.join() && Math.abs(ulidTime(a[0]) - Date.now()) < 5000; }]]),
  T("util.random-hex", "Random Hex Token", "crypto", "Cryptographically random bytes as hex.", [nf("bytes", 32)],
    (i) => hex(rand(Math.min(4096, Math.max(1, N(i.bytes, 32))))), [[{ bytes: 16 }, (o) => /^[0-9a-f]{32}$/.test(String(o))]]),
  T("util.random-base64", "Random Base64 Token", "crypto", "Cryptographically random bytes as Base64.", [nf("bytes", 32), bool("url_safe")],
    (i) => { const s = b64(rand(Math.min(4096, Math.max(1, N(i.bytes, 32))))); return i.url_safe ? s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : s; },
    [[{ bytes: 32 }, (o) => /^[A-Za-z0-9+/]{43}=$/.test(String(o))], [{ bytes: 3, url_safe: true }, (o) => /^[A-Za-z0-9_-]{4}$/.test(String(o))]]),
  T("dev.semver", "SemVer Parse / Compare / Bump", "dev", "Parse, compare (full pre-release precedence) or bump a semantic version.", [ch("op", ["parse", "compare", "bump-major", "bump-minor", "bump-patch"]), txt("version", "1.2.3"), txt("other", "", { hint: "for compare" })],
    (i) => {
      const a = sv(S(i.version)), op = S(i.op, "parse");
      if (op === "parse") return { ...a, valid: true, normalized: svStr(a) };
      if (op === "compare") { const b = sv(S(i.other)), c = svCmp(a, b); return { result: c, text: `${svStr(a)} ${c < 0 ? "<" : c > 0 ? ">" : "="} ${svStr(b)}` }; }
      return svStr(bump(a, op.slice(5) as "major"));
    },
    [[{ op: "parse", version: "v1.0.0-alpha.1+build.5" }, { major: 1, minor: 0, patch: 0, prerelease: ["alpha", 1], build: ["build", "5"], valid: true, normalized: "1.0.0-alpha.1+build.5" }],
      ...([["1.0.0-alpha", "1.0.0-alpha.1"], ["1.0.0-alpha.1", "1.0.0-alpha.beta"], ["1.0.0-alpha.beta", "1.0.0-beta"], ["1.0.0-beta.2", "1.0.0-beta.11"], ["1.0.0-rc.1", "1.0.0"]] as const).map(([a, b]): Check => [{ op: "compare", version: a, other: b }, { result: -1, text: `${a} < ${b}` }]),
      [{ op: "compare", version: "1.0.0+a", other: "1.0.0+b" }, { result: 0, text: "1.0.0+a = 1.0.0+b" }],
      [{ op: "bump-minor", version: "1.2.3-beta.1" }, "1.3.0"], [{ op: "bump-patch", version: "1.2.3-beta.1" }, "1.2.3"], [{ op: "bump-minor", version: "1.2.0-rc.1" }, "1.2.0"], [{ op: "bump-major", version: "1.9.9" }, "2.0.0"]]),
];
