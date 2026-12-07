import { gunzipSync, inflateSync, unzlibSync } from "fflate";
import { b64, hex, unb64, utf8, type Tool } from "./kit";
import { dataIn, decode, encode, fmtIn, FORMATS, inBytes, latin1, mk, unlatin1 } from "./chef-g-p-lib";
import { cryptModes, MODES, PADS, type Block } from "./chef-g-p-gost";

// Classical and historical ciphers, small block ciphers, bit operations, checksums, compression and "Magic".

// ---------- PRESENT (Bogdanov et al., CHES 2007) ----------
const PS = [0xc, 5, 6, 0xb, 9, 0, 0xa, 0xd, 3, 0xe, 0xf, 8, 4, 7, 1, 2], PSI = PS.map((_, i) => PS.indexOf(i));
const M64 = (1n << 64n) - 1n;
const sLayer = (s: bigint, box: number[]) => { let o = 0n; for (let i = 0; i < 16; i++) o |= BigInt(box[Number((s >> BigInt(4 * i)) & 15n)]) << BigInt(4 * i); return o; };
const pLayer = (s: bigint, inv: boolean) => { let o = 0n; for (let i = 0; i < 64; i++) { const j = i === 63 ? 63 : (16 * i) % 63; if ((s >> BigInt(inv ? j : i)) & 1n) o |= 1n << BigInt(inv ? i : j); } return o; };
export function present(key: Uint8Array): Block {
  if (key.length !== 10 && key.length !== 16) throw new Error("PRESENT keys are 10 bytes (80-bit) or 16 bytes (128-bit)");
  const w = BigInt(key.length * 8), mask = (1n << w) - 1n, rk: bigint[] = [];
  let k = BigInt("0x" + hex(key));
  for (let r = 1; r <= 32; r++) {
    rk.push(k >> (w - 64n));
    k = ((k << 61n) | (k >> (w - 61n))) & mask;
    if (w === 80n) { k = (k & ~(15n << 76n)) | (BigInt(PS[Number(k >> 76n)]) << 76n); k ^= BigInt(r) << 15n; }
    else { k = (k & ~(255n << 120n)) | (BigInt(PS[Number(k >> 124n)]) << 124n) | (BigInt(PS[Number((k >> 120n) & 15n)]) << 120n); k ^= BigInt(r) << 62n; }
  }
  const b2n = (b: Uint8Array) => BigInt("0x" + hex(b)), n2b = (n: bigint) => Uint8Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(56 - 8 * i)) & 255n));
  return {
    size: 8,
    enc: (b) => { let s = b2n(b); for (let i = 0; i < 31; i++) s = pLayer(sLayer(s ^ rk[i], PS), false); return n2b((s ^ rk[31]) & M64); },
    dec: (b) => { let s = b2n(b) ^ rk[31]; for (let i = 30; i >= 0; i--) s = sLayer(pLayer(s, true), PSI) ^ rk[i]; return n2b(s & M64); },
  };
}

// ---------- Enigma + Bombe ----------
const AZ = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const ROTORS: Record<string, [string, string]> = {
  I: ["EKMFLGDQVZNTOWYHXUSPAIBRCJ", "Q"], II: ["AJDKSIRUXBLHWTMCQGZNPYFVOE", "E"], III: ["BDFHJLCPRTXVZNYEIWGAKMUSQO", "V"], IV: ["ESOVPZJAYQUIRHXLNFTGKDCMWB", "J"],
  V: ["VZBRGITYUPSDNHLXAWMJQOFECK", "Z"], VI: ["JPGVOUMFYQBENHZRDKASXLICTW", "ZM"], VII: ["NZJHGRCXMYSWBOUFAIVLPEKQDT", "ZM"], VIII: ["FKQHTLXOCBJSPDZRAMEWNIUYGV", "ZM"],
};
const REFLECTORS: Record<string, string> = { B: "YRUHQSLDPXNGOKMIEBFZCWVJAT", C: "FVPJIAOYEDRZXWGCTKUQSBNMHL" };
const idx = (s: string) => Array.from(s, (c) => c.charCodeAt(0) - 65);
type Rotor = { f: number[]; b: number[]; notch: number[] };
const rotor = (n: string): Rotor => { const r = ROTORS[n]; if (!r) throw new Error(`Unknown rotor ${n}`); const f = idx(r[0]), b = new Array<number>(26); f.forEach((v, i) => (b[v] = i)); return { f, b, notch: idx(r[1]) }; };
const thru = (r: Rotor, x: number, pos: number, back: boolean) => ((back ? r.b : r.f)[(x + pos + 26) % 26] - pos + 26) % 26;
/** Scrambler permutation (no plugboard) for rotors left→right at core offsets l, m, r. */
const scrambler = (rs: Rotor[], refl: number[], l: number, m: number, r: number) => Array.from({ length: 26 }, (_, x) => {
  let y = thru(rs[2], x, r, false); y = thru(rs[1], y, m, false); y = thru(rs[0], y, l, false); y = refl[y];
  y = thru(rs[0], y, l, true); y = thru(rs[1], y, m, true); return thru(rs[2], y, r, true);
});
/** Enigma I/M3 with rings at A: start positions, plugboard pairs. */
export function enigma(text: string, names: string[], refl: string, start: string, plugs: string) {
  const rs = names.map(rotor), R = idx(REFLECTORS[refl]), pb = idx(AZ);
  for (const p of plugs.toUpperCase().match(/[A-Z]{2}/g) ?? []) { const [a, b] = idx(p); pb[a] = b; pb[b] = a; }
  let [l, m, r] = idx(start.toUpperCase());
  let out = "";
  for (const ch of text.toUpperCase()) {
    if (ch < "A" || ch > "Z") continue;
    const mid = rs[1].notch.includes(m), right = rs[2].notch.includes(r);
    if (mid) (l = (l + 1) % 26), (m = (m + 1) % 26); else if (right) m = (m + 1) % 26;
    r = (r + 1) % 26;
    out += AZ[pb[scrambler(rs, R, l, m, r)[pb[ch.charCodeAt(0) - 65]]]];
  }
  return out;
}
function bombe(cipher: string, crib: string, offset: number, rotorNames: string[], refl: string, maxStops: number) {
  const C = cipher.toUpperCase().replace(/[^A-Z]/g, ""), P = crib.toUpperCase().replace(/[^A-Z]/g, "");
  if (P.length < 3) throw new Error("The crib needs at least 3 letters");
  if (offset + P.length > C.length) throw new Error("The crib runs past the end of the ciphertext");
  const edges: [number, number, number][] = [];
  for (let j = 0; j < P.length; j++) { const a = P.charCodeAt(j) - 65, b = C.charCodeAt(offset + j) - 65; if (a === b) throw new Error(`The crib can't be right: Enigma never maps a letter to itself (position ${offset + j})`); edges.push([a, b, j]); }
  const adj: [number, number][][] = Array.from({ length: 26 }, () => []);
  for (const [a, b, j] of edges) (adj[a].push([b, j]), adj[b].push([a, j]));
  const test = adj.reduce((best, e, i) => (e.length > adj[best].length ? i : best), 0);
  const R = idx(REFLECTORS[refl]), stops: string[] = [], partner = new Int8Array(26), queue = new Int32Array(4096);
  const orders: string[][] = [];
  for (const a of rotorNames) for (const b of rotorNames) for (const c of rotorNames) if (a !== b && b !== c && a !== c) orders.push([a, b, c]);
  for (const order of orders) {
    const rs = order.map(rotor);
    for (let l = 0; l < 26; l++) for (let m = 0; m < 26; m++) {
      const perms = Array.from({ length: 26 }, (_, r) => scrambler(rs, R, l, m, r));
      for (let r = 0; r < 26; r++) {
        const E = (j: number) => perms[(r + offset + j + 1) % 26];
        for (let x = 0; x < 26; x++) {
          partner.fill(-1);
          let qn = 0, bad = false;
          queue[qn++] = test; queue[qn++] = x;
          while (qn && !bad) {
            const p = queue[--qn], a = queue[--qn];
            if (partner[a] === p) continue;
            if (partner[a] !== -1 || (partner[p] !== -1 && partner[p] !== a)) { bad = true; break; }
            partner[a] = p; if (partner[p] === -1) (queue[qn++] = p), (queue[qn++] = a);
            for (const [b, j] of adj[a]) (queue[qn++] = b), (queue[qn++] = E(j)[p]);
          }
          if (bad) continue;
          const plugs = Array.from(partner, (p, a) => (p > a ? AZ[a] + AZ[p] : "")).filter(Boolean).join(" ");
          const pos = AZ[l] + AZ[m] + AZ[r];
          stops.push(`Rotors ${order.join(" ")}, reflector ${refl}, start ${pos}, steckers: ${plugs || "(none)"}\n  Preview: ${enigma(C.slice(0, 60), order, refl, pos, plugs)}`);
          if (stops.length >= maxStops) return stops;
        }
      }
    }
  }
  return stops;
}

// ---------- Lorenz SZ40/42 ----------
const ITA2_L = "\0E\nA SIU\rDRJNFCKTZLWHYPQOBG\u000fMXV\u000e";
const FIGS: Record<string, string> = { A: "-", B: "?", C: ":", D: "\x05", E: "3", F: "%", G: "@", H: "£", I: "8", J: "\x07", K: "(", L: ")", M: ".", N: ",", O: "9", P: "0", Q: "1", R: "4", S: "'", T: "5", U: "7", V: "=", W: "2", X: "/", Y: "6", Z: "+" };
const ITA2_F = Array.from(ITA2_L, (c) => FIGS[c] ?? c).join("");
const BP = "/E3A9SIU4DRJNFCKTZLWHYPQOBG+MXV-"; // Bletchley Park notation, index = 5-bit code (bit 0 = impulse 1)
const LORENZ_DEFAULT = ["xx.xxxxx.xxxxxxx.x..xx...xx.xx.x...x.x.x.", ".xxxx.xxx....x..x.xxxx...x.xxx.", "..xx.x...x.xx....xx.xxxxx.x..", "..xx..x..x.x.xx.xx.xx..xx.", ".xxxxx.xxx.x..xx.....xx", "xx.xxxxxxxxx.xx..xx.x..xxx.....xxx..xxxx.x.", "x..xx.xxxxxx...x.xx.x......xx.xxx.xx.xxxxxxx.xx", "xx...x.x..x...xx.xxx.x.xx..x..x.xx.xxx..x.x...xx..x", "x.x.x..xxxxx.x.xx..x.xxx..xxxx.xx..x.xx.x.xx...xxxx..", ".x....xx.x.xx....x.x.x.xx..x..x......xx..x..x..x.....x.xx..", "xx.xxxxxx.x..x...xxxx.xx.xxx.x.....x...x..x..x.x...xxxx.xxx..", "...xx..x..x....x.x...x...x.xx.xx.x.xx"];
const LORENZ_SIZES = [41, 31, 29, 26, 23, 43, 47, 51, 53, 59, 61, 37];
function toIta2(s: string) {
  const out: number[] = []; let figs = false;
  for (const ch of s.toUpperCase()) {
    let i = ITA2_L.indexOf(ch);
    if (i > 0 && ch !== "\u000f" && ch !== "\u000e") { if (figs && !" \r\n".includes(ch)) (out.push(31), (figs = false)); out.push(i); continue; }
    i = ITA2_F.indexOf(ch);
    if (i > 0) { if (!figs) (out.push(27), (figs = true)); out.push(i); continue; }
    throw new Error(`Character "${ch}" has no ITA2 code`);
  }
  return out;
}
const fromIta2 = (codes: number[]) => { let figs = false, s = ""; for (const c of codes) { if (c === 27) figs = true; else if (c === 31) figs = false; else if (c) s += (figs ? ITA2_F : ITA2_L)[c]; } return s; };
function lorenz(codes: number[], model: string, wheels: number[][], starts: number[]) {
  const pos = starts.map((s, i) => (s - 1 + wheels[i].length) % wheels[i].length), bit = (w: number) => wheels[w][pos[w]];
  let chi2Back = 0;
  return codes.map((c) => {
    let k = 0;
    for (let i = 0; i < 5; i++) k |= (bit(i) ^ bit(5 + i)) << i;
    // Motor: μ61 steps every letter, μ37 when μ61 shows a cross; ψs move when the total motor is a cross.
    const basic = bit(11), lim = model === "SZ42a" ? chi2Back : model === "SZ42b" ? chi2Back ^ bit(5) : 0;
    const total = model === "SZ40" ? basic : basic || !lim ? 1 : 0;
    chi2Back = bit(1);
    const m61 = bit(10);
    for (let i = 0; i < 5; i++) pos[i] = (pos[i] + 1) % wheels[i].length;
    if (total) for (let i = 5; i < 10; i++) pos[i] = (pos[i] + 1) % wheels[i].length;
    if (m61) pos[11] = (pos[11] + 1) % wheels[11].length;
    pos[10] = (pos[10] + 1) % wheels[10].length;
    return c ^ k;
  });
}

// ---------- LS47 (7×7 ElsieFour variant) ----------
const LS = "_abcdefghijklmnopqrstuvwxyz.0123456789,-+*/:?!'()";
const tile = (c: string) => { const i = LS.indexOf(c); if (i < 0) throw new Error(`"${c}" is not in the LS47 alphabet (${LS})`); return [i % 7, Math.floor(i / 7)]; };
const lsText = (s: string) => s.toLowerCase().replace(/ /g, "_");
function lsKey(key: string, password: boolean) {
  if (!password) { const k = lsText(key); if (k.length !== 49 || new Set(k).size !== 49 || [...k].some((c) => !LS.includes(c))) throw new Error("A key grid is all 49 LS47 characters, each once"); return Array.from({ length: 7 }, (_, r) => [...k.slice(r * 7, r * 7 + 7)]); }
  const g = Array.from({ length: 7 }, (_, r) => [...LS.slice(r * 7, r * 7 + 7)]);
  let i = 0;
  for (const c of lsText(key)) { const [px, py] = tile(c); rotRow(g, i, px); rotCol(g, i, py); i = (i + 1) % 7; }
  return g;
}
const rotRow = (g: string[][], r: number, n: number) => { for (let k = 0; k < n; k++) g[r].unshift(g[r].pop()!); };
const rotCol = (g: string[][], c: number, n: number) => { for (let k = 0; k < n; k++) { const last = g[6][c]; for (let r = 6; r > 0; r--) g[r][c] = g[r - 1][c]; g[0][c] = last; } };
const find = (g: string[][], ch: string) => { for (let r = 0; r < 7; r++) { const c = g[r].indexOf(ch); if (c >= 0) return [c, r]; } throw new Error(`"${ch}" is not in the LS47 alphabet`); };
function ls47(grid: string[][], text: string, decrypt: boolean) {
  let mx = 0, my = 0, out = "";
  for (const ch of lsText(text)) {
    const [dx, dy] = tile(grid[my][mx]);
    let px: number, py: number, cx: number, cy: number;
    if (!decrypt) { [px, py] = find(grid, ch); cx = (px + dx) % 7; cy = (py + dy) % 7; }
    else { [cx, cy] = find(grid, ch); px = (cx - dx + 7) % 7; py = (cy - dy + 7) % 7; }
    const p = grid[py][px], c = grid[cy][cx];
    out += decrypt ? p : c;
    rotRow(grid, py, 1); if (my === py) mx = (mx + 1) % 7;
    [cx, cy] = find(grid, c);
    rotCol(grid, cx, 1); if (mx === cx) my = (my + 1) % 7;
    const [tx, ty] = tile(c); mx = (mx + tx) % 7; my = (my + ty) % 7;
  }
  return out;
}

// ---------- Microsoft Script Encoder (JScript.Encode / VBScript.Encode) ----------
const MS_T = "Wn{JLA\x0b\x0b\x0b\x0c\x0c\x0cJLA\x0e\x0e\x0e\x0f\x0f\x0f\x10\x10\x10\x11\x11\x11\x12\x12\x12\x13\x13\x13\x14\x14\x14\x15\x15\x15\x16\x16\x16\x17\x17\x17\x18\x18\x18\x19\x19\x19\x1a\x1a\x1a\x1b\x1b\x1b\x1c\x1c\x1c\x1d\x1d\x1d\x1e\x1e\x1e\x1f\x1f\x1f.-2Gu0zR!V`)Bq[j^8/I3&\\=IbXA}:4)526e[ 9v|\\rzVC\x7fs8kf9cNp3EE+khhbqQYOfx\x09v^b1}DdJ#TmuCqJLA~:`JLA^~S@L@wEBJ,'a*H]tr\"'uK71oD7NyM;YRL/\"PoTg&j*rG}jdt9-T{ +?\x7f-8.,wL0g]nS~kGlf4o5xy%]t!0Cd#&MZvR[%cl$?H+{U(xp#)iA(.4sL\x09Y!*3$D\x7fN?mPwU\x09;SVU|si:5a_aceKPFXgX;Q1WIi\"OlmFZMhH%|'(6\\Fp=Jn$2zyA/7=_`_KQOZ B,6eW";
const MS_PICK = "0120121221210212021200122102122100212120200120210212001220012021";
function msDecode(s: string) {
  const m = s.match(/#@~\^([A-Za-z0-9+/]{6})==([\s\S]*?)([A-Za-z0-9+/]{6})==\^#~@/);
  if (!m) throw new Error("No encoded script block (#@~^…^#~@) found");
  const len = (b: string) => { const x = unb64(b + "=="); return x[0] | (x[1] << 8) | (x[2] << 16) | (x[3] << 24); };
  const n = len(m[1]), body = m[2].slice(0, n).replace(/@&/g, "\n").replace(/@#/g, "\r").replace(/@\*/g, ">").replace(/@!/g, "<").replace(/@\$/g, "@");
  let i = 0, out = "", sum = 0;
  for (const ch of body) {
    const c = ch.charCodeAt(0);
    out += (c === 9 || (c > 31 && c < 128)) && c !== 60 && c !== 62 && c !== 64 ? MS_T[(c - 9) * 3 + +MS_PICK[i % 64]] : ch;
    if (c < 128) i++;
  }
  for (const ch of out) sum = (sum + ch.charCodeAt(0)) >>> 0;
  return { script: s.replace(m[0], out), checksumOk: sum === len(m[3]) };
}

// ---------- LZNT1 (Microsoft) ----------
export function lznt1(b: Uint8Array) {
  const out: number[] = [];
  let o = 0;
  while (o + 2 <= b.length) {
    const h = b[o] | (b[o + 1] << 8); o += 2;
    if (!h) break;
    const size = (h & 0xfff) + 1, end = Math.min(b.length, o + size);
    if (!(h & 0x8000)) { for (; o < end; o++) out.push(b[o]); continue; }
    const start = out.length;
    while (o < end) {
      const flags = b[o++];
      for (let bit = 0; bit < 8 && o < end; bit++) {
        if (!((flags >> bit) & 1)) { out.push(b[o++]); continue; }
        const t = b[o] | (b[o + 1] << 8); o += 2;
        const pos = out.length - start;
        let d = 4; while (1 << d < pos) d++;
        const lb = 16 - d, len = (t & ((1 << lb) - 1)) + 3, off = (t >> lb) + 1;
        if (off > pos) throw new Error("Corrupt LZNT1 data: back-reference before the chunk start");
        for (let k = 0; k < len; k++) out.push(out[out.length - off]);
      }
    }
  }
  return Uint8Array.from(out);
}

// ---------- LZString (pieroxy's lz-string format) ----------
const B64S = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=", URIS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$";
function lzc(input: string, bitsPer: number, ch: (n: number) => string) {
  const dict = new Map<string, number>(), fresh = new Set<string>(), out: string[] = [];
  let w = "", enlarge = 2, size = 3, bits = 2, val = 0, p = 0;
  const put = (v: number, n: number) => { for (let i = 0; i < n; i++) { val = (val << 1) | (v & 1); v >>= 1; if (p === bitsPer - 1) (out.push(ch(val)), (p = 0), (val = 0)); else p++; } };
  const grow = () => { if (--enlarge === 0) (enlarge = 2 ** bits), bits++; };
  const emit = (s: string) => {
    if (fresh.has(s)) { const c = s.charCodeAt(0); if (c < 256) (put(0, bits), put(c, 8)); else (put(1, bits), put(c, 16)); grow(); fresh.delete(s); }
    else put(dict.get(s)!, bits);
    grow();
  };
  for (const c of input) {
    // lz-string works on UTF-16 code units
    for (const u of c.length > 1 ? [c[0], c[1]] : [c]) {
      if (!dict.has(u)) (dict.set(u, size++), fresh.add(u));
      const wc = w + u;
      if (dict.has(wc)) w = wc; else { emit(w); dict.set(wc, size++); w = u; }
    }
  }
  if (w) emit(w);
  put(2, bits);
  for (;;) { val <<= 1; if (p === bitsPer - 1) { out.push(ch(val)); break; } p++; }
  return out.join("");
}
function lzd(length: number, reset: number, next: (i: number) => number) {
  const dict: string[] = ["", "", ""];
  let enlarge = 4, size = 4, bits = 3, val = next(0), pos = reset, index = 1, w: string;
  const read = (n: number) => { let r = 0; for (let pw = 1; pw !== 1 << n; pw <<= 1) { const b = val & pos; pos >>= 1; if (!pos) (pos = reset), (val = next(index++)); if (b) r |= pw; } return r; };
  const first = read(2);
  if (first === 2) return "";
  if (first > 2) throw new Error("Not LZString data");
  w = String.fromCharCode(read(first ? 16 : 8)); dict[3] = w;
  const res = [w];
  for (;;) {
    if (index > length) throw new Error("LZString data ended early");
    let cc = read(bits);
    if (cc === 2) return res.join("");
    if (cc < 2) { dict[size++] = String.fromCharCode(read(cc ? 16 : 8)); cc = size - 1; if (--enlarge === 0) (enlarge = 2 ** bits), bits++; }
    const entry = cc < size && dict[cc] !== undefined ? dict[cc] : cc === size ? w + w[0] : undefined;
    if (entry === undefined) throw new Error("Not LZString data");
    res.push(entry); dict[size++] = w + entry[0]; w = entry;
    if (--enlarge === 0) (enlarge = 2 ** bits), bits++;
  }
}
const LZF = ["Base64", "URI-safe", "UTF-16", "Raw (UTF-16 chars)", "Uint8Array (hex)"];
export const lzCompress = (s: string, f: string) => {
  if (f === "Base64") { const r = lzc(s, 6, (n) => B64S[n]); return r + "===".slice(0, (4 - (r.length % 4)) % 4); }
  if (f === "URI-safe") return lzc(s, 6, (n) => URIS[n]);
  if (f === "UTF-16") return lzc(s, 15, (n) => String.fromCharCode(n + 32)) + " ";
  const raw = lzc(s, 16, (n) => String.fromCharCode(n));
  return f === "Raw (UTF-16 chars)" ? raw : hex(Uint8Array.from(Array.from(raw).flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255])));
};
export const lzDecompress = (s: string, f: string) => {
  if (f === "Base64" || f === "URI-safe") { const t = f === "Base64" ? B64S : URIS, d = s.replace(/=+$/, "").replace(/\s/g, ""); return lzd(d.length, 32, (i) => t.indexOf(d[i])); }
  if (f === "UTF-16") return lzd(s.length, 16384, (i) => s.charCodeAt(i) - 32);
  const raw = f === "Raw (UTF-16 chars)" ? s : (() => { const b = decode(s, "Hex"); return String.fromCharCode(...Array.from({ length: b.length >> 1 }, (_, i) => (b[2 * i] << 8) | b[2 * i + 1])); })();
  return lzd(raw.length, 32768, (i) => raw.charCodeAt(i));
};

// ---------- Magic ----------
const ENGLISH = [8.2, 1.5, 2.8, 4.3, 12.7, 2.2, 2.0, 6.1, 7.0, 0.15, 0.77, 4.0, 2.4, 6.7, 7.5, 1.9, 0.095, 6.0, 6.3, 9.1, 2.8, 0.98, 2.4, 0.15, 2.0, 0.074];
function score(b: Uint8Array) {
  if (!b.length) return 0;
  let printable = 0; const counts = new Array(26).fill(0); let letters = 0;
  for (const x of b) { if ((x >= 32 && x < 127) || x === 9 || x === 10 || x === 13) printable++; const l = x | 32; if (l >= 97 && l <= 122) (counts[l - 97]++, letters++); }
  let chi = 0; if (letters) for (let i = 0; i < 26; i++) { const e = (ENGLISH[i] / 100) * letters; chi += (counts[i] - e) ** 2 / e; }
  const valid = (() => { try { new TextDecoder("utf-8", { fatal: true }).decode(b); return 1; } catch { return 0.6; } })();
  return (printable / b.length) * valid * (letters ? 1 / (1 + chi / (letters * 4)) : 0.3);
}
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DECODERS: [string, (s: string, b: Uint8Array) => Uint8Array | null][] = [
  ["From Base64", (s) => (/^[A-Za-z0-9+/\s]+={0,2}\s*$/.test(s) && s.replace(/\s/g, "").length % 4 === 0 && s.trim().length >= 4 && !/^[0-9a-fA-F\s]+$/.test(s) ? unb64(s) : null)],
  ["From Base64url", (s) => (/^[A-Za-z0-9_-]+$/.test(s.trim()) && /[_-]/.test(s) ? unb64(s.trim().replace(/-/g, "+").replace(/_/g, "/")) : null)],
  ["From Hex", (s) => { const t = s.replace(/0x|[\s:,]/gi, ""); return /^[0-9a-fA-F]+$/.test(t) && t.length % 2 === 0 && t.length >= 2 ? decode(t, "Hex") : null; }],
  ["From Base32", (s) => { const t = s.replace(/\s|=+$/g, "").toUpperCase(); if (!/^[A-Z2-7]+$/.test(t) || t.length < 8 || /^[A-Z]+$/.test(t)) return null; const out: number[] = []; let v = 0, n = 0; for (const c of t) { v = (v << 5) | BASE32.indexOf(c); n += 5; if (n >= 8) (out.push((v >> (n - 8)) & 255), (n -= 8)); } return Uint8Array.from(out); }],
  ["From Binary", (s) => { const t = s.replace(/\s/g, ""); return /^[01]+$/.test(t) && t.length % 8 === 0 ? Uint8Array.from(t.match(/.{8}/g)!, (x) => parseInt(x, 2)) : null; }],
  ["From Decimal", (s) => { const p = s.trim().split(/[\s,]+/); return p.length > 1 && p.every((x) => /^\d{1,3}$/.test(x) && +x < 256) ? Uint8Array.from(p.map(Number)) : null; }],
  ["URL Decode", (s) => (/%[0-9a-f]{2}/i.test(s) ? (() => { try { return utf8(decodeURIComponent(s)); } catch { return null; } })() : null)],
  ["ROT13", (s) => (/[a-z]{3}/i.test(s) && !/[^\x20-\x7e\s]/.test(s) ? utf8(s.replace(/[a-z]/gi, (c) => String.fromCharCode(((c.charCodeAt(0) & 31) + 12) % 26 + (c.charCodeAt(0) & 96) + 1))) : null)],
  ["Gunzip", (_, b) => (b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : null)],
  ["Zlib Inflate", (_, b) => (b[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(b[1]) ? unzlibSync(b) : null)],
  ["Raw Inflate", (_, b) => (b.length > 4 && score(b) < 0.5 ? (() => { const r = inflateSync(b); return r.length ? r : null; })() : null)],
];
function magic(input: Uint8Array, depth: number) {
  const results: { recipe: string[]; data: Uint8Array; score: number }[] = [{ recipe: [], data: input, score: score(input) }];
  const seen = new Set([hex(input)]);
  let frontier = results.slice();
  for (let d = 0; d < depth; d++) {
    const next: typeof results = [];
    for (const r of frontier) {
      const s = unlatin1(r.data);
      for (const [name, f] of DECODERS) {
        if (name === "ROT13" && r.recipe[r.recipe.length - 1] === "ROT13") continue;
        let out: Uint8Array | null = null;
        try { out = f(s, r.data); } catch { out = null; }
        if (!out || !out.length || seen.has(hex(out))) continue;
        seen.add(hex(out));
        next.push({ recipe: [...r.recipe, name], data: out, score: score(out) });
      }
    }
    results.push(...next); frontier = next;
  }
  // Prefer English-looking, fully printable results; ties go to shorter recipes.
  return results.sort((a, b) => b.score - a.score || a.recipe.length - b.recipe.length).slice(0, 6);
}

// ---------- Tools ----------
const bytesOut = (b: Uint8Array, f: string) => encode(b, f);
const presentIn = (dec: boolean) => [...dataIn(dec ? "Hex" : "UTF-8"), { name: "key", label: "Key (hex, 10 or 16 bytes)" }, { name: "iv", label: "IV (hex)" }, { name: "mode", kind: "choice" as const, options: MODES, value: "ECB" }, { name: "padding", kind: "choice" as const, options: PADS, value: "PKCS5" }, fmtIn("outputFormat", dec ? "UTF-8" : "Hex")];
const presentRun = (i: Record<string, unknown>, dec: boolean) => bytesOut(cryptModes(present(decode(i.key, "Hex")), String(i.mode), decode(i.input, String(i.inputFormat)), decode(i.iv, "Hex"), dec, String(i.padding)), String(i.outputFormat));
const BOMBE_CIPHER = "UWNIXZASDCCLUYBMEJEFKZCZVVUCCJLKQBROIH";
const lorenzIn = [{ name: "input", kind: "long" as const }, { name: "model", kind: "choice" as const, options: ["SZ40", "SZ42a", "SZ42b"], value: "SZ40" }, { name: "inputType", label: "Input", kind: "choice" as const, options: ["Plaintext", "ITA2 (Bletchley)"], value: "Plaintext" }, { name: "outputType", label: "Output", kind: "choice" as const, options: ["ITA2 (Bletchley)", "Plaintext"], value: "ITA2 (Bletchley)" }, { name: "starts", label: "Start positions (12 numbers: χ1-5, ψ1-5, μ61, μ37)", value: "1,1,1,1,1,1,1,1,1,1,1,1" }, { name: "wheels", label: "Wheel patterns (12 lines of x/. — blank = built-in example)", kind: "long" as const }];
const runLorenz = (i: Record<string, unknown>) => {
  const pats = String(i.wheels ?? "").trim() ? String(i.wheels).trim().split(/\s*\n\s*/) : LORENZ_DEFAULT;
  if (pats.length !== 12 || pats.some((p, k) => p.length !== LORENZ_SIZES[k] || /[^x.]/.test(p))) throw new Error(`Give 12 wheel patterns of lengths ${LORENZ_SIZES.join(", ")} using x and .`);
  const starts = String(i.starts).split(/[\s,]+/).map(Number);
  if (starts.length !== 12 || starts.some((s, k) => !(s >= 1 && s <= LORENZ_SIZES[k]))) throw new Error("Give 12 start positions, each within its wheel's size");
  const codes = i.inputType === "Plaintext" ? toIta2(String(i.input ?? "")) : Array.from(String(i.input ?? "").toUpperCase().replace(/\s/g, ""), (c) => { const k = BP.indexOf(c); if (k < 0) throw new Error(`"${c}" is not a Bletchley ITA2 symbol (${BP})`); return k; });
  const out = lorenz(codes, String(i.model), pats.map((p) => Array.from(p, (c) => (c === "x" ? 1 : 0))), starts);
  return i.outputType === "Plaintext" ? fromIta2(out) : out.map((c) => BP[c]).join("");
};
const LS_KEY = "ef_abcdlmghijk()/:?!'stnopqrz.uvwxy5601234+*789,-";
const lsIn = [{ name: "input", kind: "long" as const }, { name: "key", label: "Password or 49-character key grid" }, { name: "keyType", label: "Key is", kind: "choice" as const, options: ["Password", "Key grid"], value: "Password" }];
const MS_SAMPLE = '<script language="JScript.Encode">#@~^RQAAAA==-mD~sX|:/TP{~J:+dYbxL~@!F@*@!+@*@!&@*eEI@#@&@#@&\x7fjm.raY 214Wv:zms/obI0xEAAA==^#~@</script>';

export const tools: Tool[] = [
  mk({
    id: "presentencrypt", name: "PRESENT Encrypt", summary: "Encrypt with the lightweight PRESENT block cipher (80/128-bit keys) in ECB/CBC/CFB/OFB/CTR.", group: "crypto",
    in: presentIn(false), run: (i) => presentRun(i, false),
    tests: [
      [{ input: "0000000000000000", inputFormat: "Hex", key: "00000000000000000000", padding: "NO" }, "5579c1387b228445"],
      [{ input: "0000000000000000", inputFormat: "Hex", key: "ffffffffffffffffffff", padding: "NO" }, "e72c46c0f5945049"],
      [{ input: "ffffffffffffffff", inputFormat: "Hex", key: "00000000000000000000", padding: "NO" }, "a112ffc72f68417b"],
      [{ input: "ffffffffffffffff", inputFormat: "Hex", key: "ffffffffffffffffffff", padding: "NO" }, "3333dcd3213210d2"],
    ],
  }),
  mk({
    id: "presentdecrypt", name: "PRESENT Decrypt", summary: "Decrypt PRESENT block cipher data.", group: "crypto",
    in: presentIn(true), run: (i) => presentRun(i, true),
    tests: [
      [{ input: "3333dcd3213210d2", key: "ffffffffffffffffffff", padding: "NO", outputFormat: "Hex" }, "ffffffffffffffff"],
      [{ input: presentRun({ input: "Lightweight!", inputFormat: "UTF-8", key: "000102030405060708090a0b0c0d0e0f", iv: "0011223344556677", mode: "CBC", padding: "PKCS5", outputFormat: "Hex" }, false), key: "000102030405060708090a0b0c0d0e0f", iv: "0011223344556677", mode: "CBC" }, "Lightweight!"],
    ],
  }),
  mk({
    id: "multiple-bombe", name: "Multiple Bombe", summary: "Turing–Welchman Bombe attack on Enigma ciphertext with a crib, trying every order of the chosen rotors.", group: "crypto",
    in: [{ name: "ciphertext", kind: "long" }, { name: "crib", label: "Crib (known plaintext)" }, { name: "offset", label: "Crib offset", kind: "number", value: 0 }, { name: "rotors", label: "Rotors to try", value: "I II III IV V" }, { name: "reflector", kind: "choice", options: ["B", "C"], value: "B" }, { name: "maxStops", label: "Max stops", kind: "number", value: 20 }],
    run: (i) => { const s = bombe(String(i.ciphertext), String(i.crib), Number(i.offset) || 0, String(i.rotors).trim().split(/[\s,]+/), String(i.reflector), Number(i.maxStops) || 20); return s.length ? `${s.length} stop(s) (rings at A; assumes the middle rotor doesn't step within the crib)\n\n${s.join("\n")}` : "No stops found"; },
    tests: [
      [{ ciphertext: BOMBE_CIPHER, crib: "WETTERVORHERSAGEBISKAYA", rotors: "I II IV" }, (o) => String(o).includes("Rotors II IV I, reflector B, start KQR") && String(o).includes("WETTERVORHERSAGEBISKAYA")],
    ],
  }),
  mk({
    id: "lorenz", name: "Lorenz", summary: "Simulate the Lorenz SZ40/SZ42 teleprinter cipher machine (Tunny), with custom wheel patterns.", group: "crypto",
    in: lorenzIn, run: runLorenz,
    tests: [
      [{ input: "HELLO WORLD" }, (o) => runLorenz({ input: String(o), model: "SZ40", inputType: "ITA2 (Bletchley)", outputType: "Plaintext", starts: "1,1,1,1,1,1,1,1,1,1,1,1" }) === "HELLO WORLD"],
      [{ input: "HELLO", wheels: LORENZ_SIZES.map((n) => ".".repeat(n)).join("\n") }, "HELLO"],
      [{ input: "AB", wheels: LORENZ_SIZES.map((n, k) => (k === 0 ? "x" : ".").repeat(n)).join("\n") }, "3O"],
      [{ input: "ATTACK AT DAWN", model: "SZ42a", starts: "3,5,7,9,11,13,15,17,19,21,23,25" }, (o) => runLorenz({ input: String(o), model: "SZ42a", inputType: "ITA2 (Bletchley)", outputType: "Plaintext", starts: "3,5,7,9,11,13,15,17,19,21,23,25" }) === "ATTACK AT DAWN"],
    ],
  }),
  mk({
    id: "ls47-encrypt", name: "LS47 Encrypt", summary: "Encrypt with the LS47 hand cipher (7×7 tile grid), with optional random padding and a signature.", group: "crypto",
    in: [...lsIn, { name: "padding", label: "Random padding letters", kind: "number", value: 10 }, { name: "signature" }],
    run: (i) => { const pad = Array.from({ length: Math.max(0, Number(i.padding) || 0) }, () => LS[crypto.getRandomValues(new Uint8Array(1))[0] % 49]).join(""); return ls47(lsKey(String(i.key), i.keyType === "Password"), pad + String(i.input ?? "") + (i.signature ? "__" + i.signature : ""), false); },
    tests: [
      [{ input: "y", key: LS_KEY, keyType: "Key grid", padding: 0 }, "w"],
      [{ input: "meet me at noon", key: "s3cret", padding: 10, signature: "bob" }, (o) => String(o).length === 30 && ls47(lsKey("s3cret", true), String(o), true).endsWith("meet_me_at_noon__bob")],
    ],
  }),
  mk({
    id: "ls47-decrypt", name: "LS47 Decrypt", summary: "Decrypt LS47 ciphertext and drop the leading padding.", group: "crypto",
    in: [...lsIn, { name: "padding", label: "Padding letters to drop", kind: "number", value: 10 }],
    run: (i) => ls47(lsKey(String(i.key), i.keyType === "Password"), String(i.input ?? ""), true).slice(Math.max(0, Number(i.padding) || 0)).replace(/_/g, " "),
    tests: [
      [{ input: "w", key: LS_KEY, keyType: "Key grid", padding: 0 }, "y"],
      [{ input: ls47(lsKey("correct horse", true), "0123456789attack at dawn!", false), key: "correct horse" }, "attack at dawn!"],
    ],
  }),
  mk({
    id: "microsoft-script-decoder", name: "Microsoft Script Decoder", summary: "Decode JScript.Encode / VBScript.Encode (#@~^…^#~@) scripts and check their checksum.", group: "encode",
    in: [{ name: "input", kind: "long" }],
    run: (i) => { let s = String(i.input ?? ""), ok = true, n = 0; while (/#@~\^/.test(s) && n++ < 1000) { const r = msDecode(s); s = r.script; ok &&= r.checksumOk; } if (!n) throw new Error("No encoded script block (#@~^…^#~@) found"); return ok ? s : `${s}\n\n(warning: checksum mismatch, the encoded text may be damaged)`; },
    tests: [[{ input: MS_SAMPLE }, '<script language="JScript.Encode">var my_msg = "Testing <1><2><3>!";\r\n\r\nWScript.Echo(my_msg);</script>'], [{ input: MS_SAMPLE.replace("I0xEAAA", "I0xFAAA") }, (o) => String(o).includes("WScript.Echo(my_msg);") && String(o).includes("checksum mismatch")]],
  }),
  mk({
    id: "index-of-coincidence", name: "Index of Coincidence", summary: "Index of coincidence of the letters A–Z: about 0.067 for English, 0.038 for random text.", group: "crypto",
    in: [{ name: "text", kind: "long" }],
    run: (i) => {
      const c = new Array(26).fill(0); let n = 0;
      for (const ch of String(i.text ?? "").toUpperCase()) { const k = ch.charCodeAt(0) - 65; if (k >= 0 && k < 26) (c[k]++, n++); }
      const ic = n > 1 ? c.reduce((s, x) => s + x * (x - 1), 0) / (n * (n - 1)) : 0;
      return { letters: n, indexOfCoincidence: +ic.toFixed(5), normalised: +(ic * 26).toFixed(4), looksLike: ic > 0.058 ? "natural language (monoalphabetic or plaintext)" : ic > 0.045 ? "between: polyalphabetic with a short key?" : "random-like (polyalphabetic or random)" };
    },
    tests: [[{ text: "AABB" }, { letters: 4, indexOfCoincidence: 0.33333, normalised: 8.6667, looksLike: "natural language (monoalphabetic or plaintext)" }], [{ text: "abcdefghijklmnopqrstuvwxyz" }, (o) => (o as { indexOfCoincidence: number }).indexOfCoincidence === 0]],
  }),
  mk({
    id: "parity-bit", name: "Parity Bit", summary: "Add, check or strip even/odd parity bits on blocks of binary data.", group: "encode",
    in: [{ name: "input", label: "Binary (0/1)", kind: "long" }, { name: "parity", kind: "choice", options: ["Even", "Odd"], value: "Even" }, { name: "position", kind: "choice", options: ["End", "Start"], value: "End" }, { name: "action", kind: "choice", options: ["Add", "Check", "Remove"], value: "Add" }, { name: "blockSize", label: "Block size (bits, 0 = split on spaces)", kind: "number", value: 0 }],
    run: (i) => {
      const s = String(i.input ?? "").trim(), size = Number(i.blockSize) || 0;
      if (/[^01\s]/.test(s)) throw new Error("Input must be binary digits");
      const blocks = size ? s.replace(/\s/g, "").match(new RegExp(`.{1,${size}}`, "g")) ?? [] : s.split(/\s+/).filter(Boolean);
      const par = (b: string) => (([...b].filter((x) => x === "1").length + (i.parity === "Odd" ? 1 : 0)) % 2).toString();
      if (i.action === "Add") return blocks.map((b) => (i.position === "End" ? b + par(b) : par(b) + b)).join(" ");
      const split = (b: string) => (i.position === "End" ? [b.slice(0, -1), b.slice(-1)] : [b.slice(1), b[0]]);
      if (i.action === "Remove") return blocks.map((b) => split(b)[0]).join(" ");
      return blocks.map((b) => { const [d, p] = split(b); return `${b}: ${par(d) === p ? "ok" : "parity error"}`; }).join("\n");
    },
    tests: [[{ input: "1011001 1100000" }, "10110010 11000000"], [{ input: "10110010 11000001", action: "Check" }, "10110010: ok\n11000001: parity error"], [{ input: "10110011", parity: "Odd", position: "Start", action: "Remove" }, "0110011"], [{ input: "11111110000000", blockSize: 7, parity: "Odd" }, "11111110 00000001"]],
  }),
  mk({
    id: "not", name: "NOT", summary: "Bitwise NOT of every byte.", group: "encode",
    in: [...dataIn("Hex"), fmtIn("outputFormat", "Hex")],
    run: (i) => bytesOut(inBytes(i).map((x) => ~x & 255), String(i.outputFormat)),
    tests: [[{ input: "00ff0f" }, "ff00f0"], [{ input: "abc", inputFormat: "UTF-8" }, "9e9d9c"]],
  }),
  mk({
    id: "or", name: "OR", summary: "Bitwise OR each byte with a repeating key.", group: "encode",
    in: [...dataIn("Hex"), { name: "key" }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" }, fmtIn("outputFormat", "Hex")],
    run: (i) => { const k = decode(i.key, String(i.keyFormat)); if (!k.length) throw new Error("Enter a key"); return bytesOut(inBytes(i).map((x, n) => x | k[n % k.length]), String(i.outputFormat)); },
    tests: [[{ input: "00f00f", key: "0f" }, "0fff0f"], [{ input: "HELLO", inputFormat: "UTF-8", key: " ", keyFormat: "UTF-8", outputFormat: "UTF-8" }, "hello"]],
  }),
  mk({
    id: "luhn-checksum", name: "Luhn Checksum", summary: "Luhn (mod 10, or mod N for other bases) checksum, validity and the check digit to append.", group: "number",
    in: [{ name: "input", label: "Number" }, { name: "radix", kind: "number", value: 10 }],
    run: (i) => {
      const r = Number(i.radix) || 10, s = String(i.input ?? "").replace(/[\s-]/g, "").toLowerCase(), d = Array.from(s, (c) => parseInt(c, r));
      if (!d.length || d.some((x) => isNaN(x))) throw new Error(`Not a base-${r} number`);
      const sum = (ds: number[], dbl: boolean) => ds.reverse().reduce((t, x, k) => { if ((k % 2 === 1) === dbl) { const y = x * 2; return t + Math.floor(y / r) + (y % r); } return t + x; }, 0);
      const checksum = sum(d.slice(), true) % r, check = (r - (sum(d.slice(), false) % r)) % r;
      return { checksum, valid: checksum === 0, checkDigit: check.toString(r) };
    },
    tests: [[{ input: "4111 1111 1111 1111" }, { checksum: 0, valid: true, checkDigit: "3" }], [{ input: "7992739871" }, { checksum: 6, valid: false, checkDigit: "3" }], [{ input: "79927398713" }, { checksum: 0, valid: true, checkDigit: "8" }]],
  }),
  mk({
    id: "lznt1-decompress", name: "LZNT1 Decompress", summary: "Decompress Microsoft LZNT1 data (NTFS / RtlDecompressBuffer).", group: "files",
    in: [...dataIn("Hex"), fmtIn("outputFormat", "UTF-8")],
    run: (i) => bytesOut(lznt1(inBytes(i)), String(i.outputFormat)),
    tests: [[{ input: "05b0086162630620" }, "abcabcabcabc"], [{ input: "0230414243 0000" }, "ABC"]],
  }),
  mk({
    id: "lzstring-compress", name: "LZString Compress", summary: "Compress text in the lz-string format (Base64, URI-safe, UTF-16 or bytes).", group: "files",
    in: [{ name: "input", kind: "long" }, { name: "format", kind: "choice", options: LZF, value: "Base64" }],
    run: (i) => lzCompress(String(i.input ?? ""), String(i.format)),
    tests: [
      [{ input: "Hello, world! Hello, world! Ünïcödé ✓" }, "BIUwNmD2A0AEDukBOYAmBCWoIwctmAOwHYD3AxgG+oCXsgyORA=="],
      [{ input: "Hello, world! Hello, world! Ünïcödé ✓", format: "URI-safe" }, "BIUwNmD2A0AEDukBOYAmBCWoIwctmAOwHYD3AxgG+oCXsgyORA"],
      [{ input: "abcabcabc", format: "Uint8Array (hex)" }, "218230c6a1e40000"], [{ input: "" }, "Q==="], [{ input: "a" }, "IZA="],
    ],
  }),
  mk({
    id: "lzstring-decompress", name: "LZString Decompress", summary: "Decompress lz-string data back to text.", group: "files",
    in: [{ name: "input", kind: "long" }, { name: "format", kind: "choice", options: LZF, value: "Base64" }],
    run: (i) => lzDecompress(String(i.input ?? ""), String(i.format)),
    tests: [
      [{ input: "BIUwNmD2A0AEDukBOYAmBCWoIwctmAOwHYD3AxgG+oCXsgyORA==" }, "Hello, world! Hello, world! Ünïcödé ✓"],
      [{ input: "\u10e1\u0c51\u545c\u4020 ", format: "UTF-16" }, "abcabcabc"], [{ input: "218230c6a1e40000", format: "Uint8Array (hex)" }, "abcabcabc"],
    ],
  }),
  mk({
    id: "magic", name: "Magic", summary: "Detect layered encodings (Base64, hex, Base32, binary, URL, ROT13, gzip/zlib…) and show the most readable decodings.", group: "encode",
    in: [{ name: "input", kind: "long" }, { name: "depth", label: "Max layers", kind: "number", value: 3 }],
    run: (i) => magic(latin1(String(i.input ?? "")), Math.min(5, Math.max(1, Number(i.depth) || 3))).map((r) => `${r.recipe.join(" → ") || "(as is)"}  [score ${r.score.toFixed(2)}]\n  ${(() => { try { return new TextDecoder("utf-8", { fatal: true }).decode(r.data); } catch { return unlatin1(r.data); } })().slice(0, 200)}`).join("\n\n"),
    tests: [
      [{ input: b64(utf8(hex(utf8("hello world, this is magic")))) }, (o) => String(o).startsWith("From Base64 → From Hex") && String(o).split("\n")[1].trim() === "hello world, this is magic"],
      [{ input: "Uryyb jbeyq, guvf vf n frperg zrffntr" }, (o) => String(o).startsWith("ROT13") && String(o).includes("Hello world, this is a secret message")],
    ],
  }),
];
