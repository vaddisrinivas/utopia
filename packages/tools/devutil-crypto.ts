import { cbc } from "@noble/ciphers/aes.js";
import { blake2b, blake2s } from "@noble/hashes/blake2.js";
import { blake3 } from "@noble/hashes/blake3.js";
import { hmac } from "@noble/hashes/hmac.js";
import { md5, ripemd160, sha1 } from "@noble/hashes/legacy.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { sha3_256, sha3_512 } from "@noble/hashes/sha3.js";
import { b64, file, hex, str, unb64, unhex, utf8, type Bytes, type Tool } from "./kit";
import { b64u, bool, cat, ch, fil, fils, long, N, nf, pick, rand, randInt, S, sec, shuffle, T, txt, unb64u } from "./devutil-lib";
import { unbase32 } from "./devutil-encode";

type H = (m: Uint8Array) => Uint8Array;

// ---- SM3 (GB/T 32905-2016): not in @noble/hashes, so written here ----
export const sm3: H = (m) => {
  const rl = (x: number, n: number) => ((x << (n & 31)) | (x >>> (32 - (n & 31)))) >>> 0;
  const P0 = (x: number) => (x ^ rl(x, 9) ^ rl(x, 17)) >>> 0, P1 = (x: number) => (x ^ rl(x, 15) ^ rl(x, 23)) >>> 0;
  const len = m.length, padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(m); padded[len] = 0x80;
  const dv = new DataView(padded.buffer); dv.setUint32(padded.length - 8, Math.floor((len * 8) / 2 ** 32)); dv.setUint32(padded.length - 4, (len * 8) >>> 0);
  const V = [0x7380166f, 0x4914b2b9, 0x172442d7, 0xda8a0600, 0xa96f30bc, 0x163138aa, 0xe38dee4d, 0xb0fb0e4e], W = new Array<number>(68);
  for (let o = 0; o < padded.length; o += 64) {
    for (let j = 0; j < 16; j++) W[j] = dv.getUint32(o + j * 4);
    for (let j = 16; j < 68; j++) W[j] = (P1(W[j - 16] ^ W[j - 9] ^ rl(W[j - 3], 15)) ^ rl(W[j - 13], 7) ^ W[j - 6]) >>> 0;
    let [A, B, C, D, E, F, G, Hh] = V;
    for (let j = 0; j < 64; j++) {
      const SS1 = rl((rl(A, 12) + E + rl(j < 16 ? 0x79cc4519 : 0x7a879d8a, j)) >>> 0, 7), SS2 = (SS1 ^ rl(A, 12)) >>> 0;
      const ff = j < 16 ? A ^ B ^ C : (A & B) | (A & C) | (B & C), gg = j < 16 ? E ^ F ^ G : (E & F) | (~E & G);
      const TT1 = (ff + D + SS2 + (W[j] ^ W[j + 4])) >>> 0, TT2 = (gg + Hh + SS1 + W[j]) >>> 0;
      [D, C, B, A, Hh, G, F, E] = [C, rl(B, 9), A, TT1, G, rl(F, 19), E, P0(TT2)];
    }
    [A, B, C, D, E, F, G, Hh].forEach((x, k) => (V[k] = (V[k] ^ x) >>> 0));
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer); V.forEach((x, k) => ov.setUint32(k * 4, x)); return out;
};

export const HASHES: Record<string, H> = {
  md5, sha1, sha256, sha384, sha512, "sha3-256": sha3_256, "sha3-512": sha3_512, blake2b512: (m) => blake2b(m), blake2s256: (m) => blake2s(m), ripemd160, sm3, blake3: (m) => blake3(m),
};
const HM = { sha1, sha256, sha384, sha512, md5 };

// ---- xxHash: XXH32, XXH64, XXH3-64, XXH3-128 (seed 0) ----
const M64 = (1n << 64n) - 1n, M32 = 0xffffffffn;
const P32 = [0x9e3779b1n, 0x85ebca77n, 0xc2b2ae3dn, 0x27d4eb2fn, 0x165667b1n];
const P64 = [0x9e3779b185ebca87n, 0xc2b2ae3d27d4eb4fn, 0x165667b19e3779f9n, 0x85ebca77c2b2ae63n, 0x27d4eb2f165667c5n];
const MX1 = 0x165667919e3779f9n, MX2 = 0x9fb21c651e98df25n;
const SECRET = unhex("b8fe6c3923a44bbe7c01812cf721ad1cded46de9839097db7240a4a4b7b3671fcb79e64eccc0e578825ad07dccff7221b8084674f743248ee03590e6813a264c3c2852bb91c300cb88d0658b1b532ea371644897a20df94e3819ef46a9deacd8a8fa763fe39c343ff9dcbbc7c70b4f1d8a51e04bcdb45931c89f7ec9d9787364eac5ac8334d3ebc3c581a0fffa1363eb170ddd51b7f0da49d316552629d4689e2b16be587d47a1fc8ff8b8d17ad031ce45cb3a8f95160428afd7fbcabb4b407e");
const r32 = (b: Uint8Array, o: number) => BigInt((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0);
const r64 = (b: Uint8Array, o: number) => r32(b, o) | (r32(b, o + 4) << 32n);
const mul = (a: bigint, b: bigint) => (a * b) & M64, add = (...a: bigint[]) => a.reduce((x, y) => x + y, 0n) & M64;
const rotl = (x: bigint, n: bigint, w = 64n) => ((x << n) | (x >> (w - n))) & (w === 64n ? M64 : M32);
const fold = (a: bigint, b: bigint) => { const p = a * b; return (p & M64) ^ (p >> 64n); };
const swap = (x: bigint, bytes: number) => { let r = 0n; for (let i = 0; i < bytes; i++) r = (r << 8n) | ((x >> BigInt(8 * i)) & 255n); return r; };
const xs = (h: bigint, s: bigint) => h ^ (h >> s);
const av64 = (h: bigint) => xs(mul(xs(mul(xs(h, 33n), P64[1]), 29n), P64[2]), 32n);
const av3 = (h: bigint) => xs(mul(xs(h, 37n), MX1), 32n);

const xxh32 = (b: Uint8Array) => {
  const m = (a: bigint, c: bigint) => (a * c) & M32, round = (acc: bigint, x: bigint) => m(rotl((acc + m(x, P32[1])) & M32, 13n, 32n), P32[0]);
  let i = 0, h: bigint;
  if (b.length >= 16) {
    const v = [(P32[0] + P32[1]) & M32, P32[1], 0n, (-P32[0]) & M32];
    for (; i + 16 <= b.length; i += 16) for (let k = 0; k < 4; k++) v[k] = round(v[k], r32(b, i + 4 * k));
    h = (rotl(v[0], 1n, 32n) + rotl(v[1], 7n, 32n) + rotl(v[2], 12n, 32n) + rotl(v[3], 18n, 32n)) & M32;
  } else h = P32[4];
  h = (h + BigInt(b.length)) & M32;
  for (; i + 4 <= b.length; i += 4) h = m(rotl((h + m(r32(b, i), P32[2])) & M32, 17n, 32n), P32[3]);
  for (; i < b.length; i++) h = m(rotl((h + m(BigInt(b[i]), P32[4])) & M32, 11n, 32n), P32[0]);
  h = m(h ^ (h >> 15n), P32[1]); h = m(h ^ (h >> 13n), P32[2]); return (h ^ (h >> 16n)).toString(16).padStart(8, "0");
};
const xxh64 = (b: Uint8Array) => {
  const round = (acc: bigint, x: bigint) => mul(rotl(add(acc, mul(x, P64[1])), 31n), P64[0]);
  const merge = (h: bigint, v: bigint) => add(mul(h ^ round(0n, v), P64[0]), P64[3]);
  let i = 0, h: bigint;
  if (b.length >= 32) {
    const v = [add(P64[0], P64[1]), P64[1], 0n, (-P64[0]) & M64];
    for (; i + 32 <= b.length; i += 32) for (let k = 0; k < 4; k++) v[k] = round(v[k], r64(b, i + 8 * k));
    h = add(rotl(v[0], 1n), rotl(v[1], 7n), rotl(v[2], 12n), rotl(v[3], 18n));
    for (const x of v) h = merge(h, x);
  } else h = P64[4];
  h = add(h, BigInt(b.length));
  for (; i + 8 <= b.length; i += 8) h = add(mul(rotl(h ^ round(0n, r64(b, i)), 27n), P64[0]), P64[3]);
  for (; i + 4 <= b.length; i += 4) h = add(mul(rotl(h ^ mul(r32(b, i), P64[0]), 23n), P64[1]), P64[2]);
  for (; i < b.length; i++) h = mul(rotl(h ^ mul(BigInt(b[i]), P64[4]), 11n), P64[0]);
  return av64(h).toString(16).padStart(16, "0");
};
const mix16 = (b: Uint8Array, o: number, so: number, seed = 0n) => fold(r64(b, o) ^ add(r64(SECRET, so), seed), r64(b, o + 8) ^ ((r64(SECRET, so + 8) - seed) & M64));
/** The long-input accumulator shared by XXH3-64 and XXH3-128. */
const xxh3Long = (b: Uint8Array) => {
  const acc = [P32[2], P64[0], P64[1], P64[2], P64[3], P32[1], P64[4], P32[0]], S_ = SECRET.length, stripes = (S_ - 64) / 8, block = 64 * stripes;
  const acc512 = (o: number, so: number) => { for (let i = 0; i < 8; i++) { const d = r64(b, o + 8 * i), k = d ^ r64(SECRET, so + 8 * i); acc[i ^ 1] = add(acc[i ^ 1], d); acc[i] = add(acc[i], (k & M32) * (k >> 32n)); } };
  const blocks = Math.floor((b.length - 1) / block);
  for (let n = 0; n < blocks; n++) {
    for (let s = 0; s < stripes; s++) acc512(n * block + s * 64, s * 8);
    for (let i = 0; i < 8; i++) { let a = acc[i]; a = xs(a, 47n) ^ r64(SECRET, S_ - 64 + 8 * i); acc[i] = mul(a, P32[0]); }
  }
  const last = Math.floor((b.length - 1 - block * blocks) / 64);
  for (let s = 0; s < last; s++) acc512(blocks * block + s * 64, s * 8);
  acc512(b.length - 64, S_ - 64 - 7);
  return (so: number, start: bigint) => { let r = start; for (let i = 0; i < 4; i++) r = add(r, fold(acc[2 * i] ^ r64(SECRET, so + 16 * i), acc[2 * i + 1] ^ r64(SECRET, so + 16 * i + 8))); return av3(r); };
};
const xxh3 = (b: Uint8Array) => {
  const L = BigInt(b.length), n = b.length;
  let h: bigint;
  if (n === 0) h = av64(r64(SECRET, 56) ^ r64(SECRET, 64));
  else if (n <= 3) h = av64(((BigInt(b[0]) << 16n) | (BigInt(b[n >> 1]) << 24n) | BigInt(b[n - 1]) | (L << 8n)) ^ (r32(SECRET, 0) ^ r32(SECRET, 4)));
  else if (n <= 8) {
    let x = add(r32(b, n - 4), r32(b, 0) << 32n) ^ (r64(SECRET, 8) ^ r64(SECRET, 16));
    x ^= rotl(x, 49n) ^ rotl(x, 24n); x = mul(x, MX2); x ^= add(x >> 35n, L); x = mul(x, MX2); h = xs(x, 28n);
  } else if (n <= 16) {
    const lo = r64(b, 0) ^ (r64(SECRET, 24) ^ r64(SECRET, 32)), hi = r64(b, n - 8) ^ (r64(SECRET, 40) ^ r64(SECRET, 48));
    h = av3(add(L, swap(lo, 8), hi, fold(lo, hi)));
  } else if (n <= 128) {
    let acc = mul(L, P64[0]);
    const pairs = n > 96 ? [[48, 96], [n - 64, 112]] : [];
    if (n > 64) pairs.push([32, 64], [n - 48, 80]);
    if (n > 32) pairs.push([16, 32], [n - 32, 48]);
    pairs.push([0, 0], [n - 16, 16]);
    for (const [o, so] of pairs) acc = add(acc, mix16(b, o, so));
    h = av3(acc);
  } else if (n <= 240) {
    let acc = mul(L, P64[0]);
    for (let i = 0; i < 8; i++) acc = add(acc, mix16(b, 16 * i, 16 * i));
    acc = av3(acc);
    for (let i = 8; i < n >> 4; i++) acc = add(acc, mix16(b, 16 * i, 16 * (i - 8) + 3));
    h = av3(add(acc, mix16(b, n - 16, 136 - 17)));
  } else h = xxh3Long(b)(11, mul(L, P64[0]));
  return h.toString(16).padStart(16, "0");
};
const xxh128 = (b: Uint8Array) => {
  const L = BigInt(b.length), n = b.length;
  let lo: bigint, hi: bigint;
  const mix32 = (a: [bigint, bigint], o1: number, o2: number, so: number, seed = 0n): [bigint, bigint] =>
    [add(a[0], mix16(b, o1, so, seed)) ^ add(r64(b, o2), r64(b, o2 + 8)), add(a[1], mix16(b, o2, so + 16, seed)) ^ add(r64(b, o1), r64(b, o1 + 8))];
  const fin = (a: [bigint, bigint]) => { lo = av3(add(a[0], a[1])); hi = (-av3(add(mul(a[0], P64[0]), mul(a[1], P64[3]), mul(L, P64[1])))) & M64; };
  if (n === 0) (lo = av64(r64(SECRET, 64) ^ r64(SECRET, 72))), (hi = av64(r64(SECRET, 80) ^ r64(SECRET, 88)));
  else if (n <= 3) {
    const c = (BigInt(b[0]) << 16n) | (BigInt(b[n >> 1]) << 24n) | BigInt(b[n - 1]) | (L << 8n), ch = rotl(swap(c, 4), 13n, 32n);
    lo = av64(c ^ (r32(SECRET, 0) ^ r32(SECRET, 4))); hi = av64(ch ^ (r32(SECRET, 8) ^ r32(SECRET, 12)));
  } else if (n <= 8) {
    const k = add(r32(b, 0), r32(b, n - 4) << 32n) ^ (r64(SECRET, 16) ^ r64(SECRET, 24)), p = k * add(P64[0], L << 2n);
    let l = p & M64, h = p >> 64n;
    h = add(h, l << 1n); l ^= h >> 3n; l = xs(l, 35n); l = mul(l, MX2); l = xs(l, 28n);
    lo = l; hi = av3(h);
  } else if (n <= 16) {
    const fl = r64(SECRET, 32) ^ r64(SECRET, 40), fh = r64(SECRET, 48) ^ r64(SECRET, 56);
    let ih = r64(b, n - 8);
    const p = (r64(b, 0) ^ ih ^ fl) * P64[0];
    let l = add(p & M64, (L - 1n) << 54n), h = p >> 64n;
    ih ^= fh; h = add(h, ih, (ih & M32) * (P32[1] - 1n)); l ^= swap(h, 8);
    const q = l * P64[1];
    lo = av3(q & M64); hi = av3(add(q >> 64n, mul(h, P64[1])));
  } else if (n <= 128) {
    let a: [bigint, bigint] = [mul(L, P64[0]), 0n];
    const steps: [number, number, number][] = [];
    if (n > 96) steps.push([48, n - 64, 96]); if (n > 64) steps.push([32, n - 48, 64]); if (n > 32) steps.push([16, n - 32, 32]);
    steps.push([0, n - 16, 0]);
    for (const [o1, o2, so] of steps) a = mix32(a, o1, o2, so);
    fin(a);
  } else if (n <= 240) {
    let a: [bigint, bigint] = [mul(L, P64[0]), 0n];
    for (let i = 0; i < 4; i++) a = mix32(a, 32 * i, 32 * i + 16, 32 * i);
    a = [av3(a[0]), av3(a[1])];
    for (let i = 4; i < n >> 5; i++) a = mix32(a, 32 * i, 32 * i + 16, 3 + 32 * (i - 4));
    a = mix32(a, n - 16, n - 32, 136 - 17 - 16, 0n);
    fin(a);
  } else { const merge = xxh3Long(b); lo = merge(11, mul(L, P64[0])); hi = merge(SECRET.length - 64 - 11, ~mul(L, P64[1]) & M64); }
  return hi!.toString(16).padStart(16, "0") + lo!.toString(16).padStart(16, "0");
};
const XXH: Record<string, [string, (b: Uint8Array) => string]> = { "0": ["XXH32", xxh32], "1": ["XXH64", xxh64], "2": ["XXH128", xxh128], "3": ["XXH3", xxh3] };

// ---- OTP (RFC 4226 / 6238) ----
export const hotp = (key: Uint8Array, counter: number, digits = 6, algo: keyof typeof HM = "sha1") => {
  const c = new Uint8Array(8); new DataView(c.buffer).setUint32(0, Math.floor(counter / 2 ** 32)); new DataView(c.buffer).setUint32(4, counter >>> 0);
  const h = hmac(HM[algo], key, c), o = h[h.length - 1] & 15;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
};

// ---- JWT (HMAC) ----
const JALG: Record<string, Parameters<typeof hmac>[0]> = { HS256: sha256, HS384: sha384, HS512: sha512 };
const keyBytes = (k: string, fmt: string) => (fmt === "base64url" ? unb64u(k) : fmt === "hex" ? unhex(k) : utf8(k));
const jparse = (s: string) => { try { return JSON.parse(str(unb64u(s))); } catch { throw new Error("Not a JWT: a part isn't Base64url JSON"); } };
const iso = (t: unknown) => (typeof t === "number" ? new Date(t * 1000).toISOString() : undefined);
const jwtDecode = (token: string) => {
  const p = token.trim().split("."); if (p.length !== 3) throw new Error("A JWT has three dot-separated parts");
  const header = jparse(p[0]), payload = jparse(p[1]);
  return { header, payload, signature: p[2], issuedAt: iso(payload.iat), notBefore: iso(payload.nbf), expires: iso(payload.exp), ...(typeof payload.exp === "number" && { expired: payload.exp * 1000 < Date.now() }) };
};
const timingEq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;

// ---- Passwords, passphrases, PINs ----
const LOWER = "abcdefghijkmnopqrstuvwxyz", UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ", DIGITS = "23456789", SYMBOLS = "!@#$%^&*()-_=+[]{};:,.?/~";
const password = (len: number, symbols: boolean, similar: boolean) => {
  const sets = [similar ? LOWER + "l" : LOWER, similar ? UPPER + "IO" : UPPER, similar ? DIGITS + "01" : DIGITS, ...(symbols ? [SYMBOLS] : [])];
  if (len < sets.length) throw new Error(`Length must be at least ${sets.length}`);
  const all = sets.join("");
  return shuffle([...sets.map((s) => pick([...s])), ...Array.from({ length: len - sets.length }, () => all[randInt(all.length)])]).join("");
};
// ~1,380 short, common, unambiguous words written for this tool (≈10.4 bits each).
export const WORDS = [...new Set(`able acid acorn actor adapt admit adobe adult agent agile aisle alarm album alert algae alien alley alloy alpha amber ample angel anger angle ankle apple apron arena argue armor aroma arrow ashes aspen atlas atom attic audio avoid awake award axis bacon badge bagel baker balmy bamboo banjo barn baron basil basin batch beach beads beam beard beast begin bench berry bike bingo birch bison black blade blame blank blaze blend bless blimp blind bliss block bloom blush board boast bonus boost booth bored boss bound bowl brain brake brass brave bread brick bride brief brine brisk broad broom brown brush buddy budge bugle build bulb bunch bunny cabin cable cacao cadet camel cameo canal candy canoe canyon cargo carol carve cedar chain chalk champ chant charm chart chase cheek cheer chess chest chick chief chili chime chirp choir chord chunk cider cinch civic claim clamp clash clasp class clay clean clerk click cliff climb cloak clock cloth cloud clove clown coach coast cobra cocoa comet comic coral corn couch cough count cover crab craft crane crate crawl crayon cream crest crisp crown crumb crust cubic cupid curl curry curve cycle daily dairy daisy dance dandy dash dealt decal decoy delta denim depot depth derby desk diary diner dingo disco ditch diver dizzy dock dodge dolphin donut dough draft drain drama drawn dream dress drift drill drink drive drone drum dune dusk dusty eager eagle early earth easel ebony echo eclair edge eight elbow elder elect elegy elk elm ember emoji empty enjoy entry envoy epic equal erode essay ether event exact exile exit extra fable faint fairy faith false fancy farm fault feast feather fence ferry fetch fever fiber field fifty filly final finch fjord flag flair flake flame flash flask fleet flint float flock flood floor flour fluid flute focus foggy folk forge forty forum fossil frame fresh frog frost fruit fudge fungi furry fuzzy gala gamma gauge gecko genie giant ginger given glade glass gleam glide globe gloom glory glove glow gnome goat gold golf goose gorge gourd grace grain grand grant grape graph grasp grass gravy great green greet grill grin grip groom group grove growl guard guava guest guide guild gulf gummy gusto habit haiku halo hammer handy happy harbor hardy harp haste hatch haven hazel heart heavy hedge hefty heron hiker hilly hinge hippo hobby holly honey hoop horse hotel hound house hover humid humor husky hutch icing icon ideal igloo image inbox index inlet input iris iron ivory jade jaguar jazz jeans jelly jewel jiffy jolly judge juice jumbo jump jungle juror kayak kebab kettle khaki kiosk kite kitty kiwi knack knee knife knock koala label lace ladder lake lamp lance lapel large laser latch latte laugh lava lawn layer leafy learn ledge lemon lemur level lever light lilac lily limit linen lion liver llama lobby local lodge lofty logic loose lotus lucky lunar lunch lyric macaw magic magma maize major mango manor maple march marsh mason match mauve maxim mayor meadow medal melon mercy merit merry metal meteor metro mild mimic mint mirth mocha model modem mohair molar money month moose moral morse mossy motel motor mound mouse movie muddy mural music myth nacho naive nanny navel navy nectar needle nerve nest nexus nickel night ninja noble noise nomad north notch novel nudge nurse nutty nylon oasis ocean octet olive omega onion onset opera optic orbit orchid organ otter ounce outer oval oven owner oxide oyster pagoda paint panda panel panic paper parka party pasta patch patio pause peach pearl pecan pedal penny perch peril petal phone photo piano picnic pilot pinch pine pixel pizza plaid plain plane plank plant plaza plum plush poach poem point polar polka pond pony poppy porch pouch power prank prawn press pride prism prize prong proof proud prune pulse puma punch pupil puppy purse quack quail quake qualm query quest quick quiet quill quilt quirk quota quote rabbit radar radio rainy rally ramen ranch range rapid raven razor ready realm rebel recap reef relax relay relic remix reply rhino rhyme ridge rifle rinse ripple risky rival river roast robin robot rocky rodeo rogue roost rosy rotor rough round route rover royal ruby rugby ruler rumba rusty saga salad salsa salty sandy satin sauce sauna savor scale scarf scene scent scone scoop scout scrap scrub seal sedan seed sepia serum seven shade shake shark sharp shawl sheep shelf shell shine shiny shirt shore short shrub siege sigma silk silly silver siren sixty skate sketch skier skunk slate sleek sleep slice slide slope sloth smile smoke snack snail snake sneak snowy sober socks sofa solar solid sonic sorry sound south space spark spear spice spine spoke spool spoon sport spray spree sprig squad squid stack staff stage stain stair stamp stand star steam steel stem stew stick still sting stock stone stool storm story stove straw stream stripe stump sugar suite sunny super surf swamp swan sweet swift swing sword syrup table taco talon tango tapir taste teach teddy tempo tender tenor tent thank theme thorn three thumb thyme tiara tiger timber tipsy title toast today token tonic topaz torch total totem touch towel tower toxic track trail train treat trend tribe trick trout truck tulip tuna tundra tunic turbo turtle tutor tweed twig twin ultra umbra uncle union unity upper urban usage usher utter vague valid valve vapor vault velvet venue verse vigor vinyl viola viper vivid vocal vodka voice vortex voter vowel wafer wagon waltz water wave waxen weave wedge whale wheat wheel whisk widow width willow windy wiser witty wizard woken woman world worthy woven wrist yacht yearn yeast yodel yogurt young zebra zesty zinc zippy zone zoned acre adore agree aim aloe amaze amuse anvil apex april arch aria arm atop aunt avid bake bald balm band bark bass bath bead bean bear beef bell belt best bird blue blur boat body bold bolt bone book boot bout brew brow buck bulk bunk burst bush busy cake calm cane cape card cart case cash cave cell chef chip city clam clap claw clip club clue coal coat code coil coin cold comb cone cook cool cope cord cork cozy crew crop crow cube cult cure cute dawn deck deer dial dice dime dine dish dive dove down drip duck duet dull dust duty easy edit envy epoch even exam fair fame fawn fern film fire fish fist five fizz flat flex flip flow foam foil fold font fork form fort fowl free fuel fume gale game gate gaze gear gift glad glee glue gown grab gray grid gust hail hair half hall harm hawk haze heat herb hero hike hill hint hive hold hole home hood hook hope horn hose hull hunt idea idle inch info itch jack jail jam jaw jest jog join joke jolt keen kept kick kind king kiss knot lamb land lane lark last lawn lead leaf lean lens life lift lime line link list loaf loan loft long loop lord lore loud love luck lush mail main malt mane mare mask mast maze meal meat meek melt menu mesh mild milk mill mind mist moat mold moon moss moth mule muse nail name neat neck nice nine node noon nose note oath oboe odor oil open oval pace pack page pail pale palm pane park part past path peak pear peel pelt pier pike pink pipe plot plow plus poet pole polo pool pork port pose pour prey puff pull pump pure push quiz race raft rail rain rake ramp rare rash reed rest rice rich ride ring rise road robe rock roof room rope rose ruin rule rush sack safe sage sail sale salt sand sash seat seek self shed ship shoe shop silo sing sink site size skip slab sled slim slot snow soap sock soft soil song soup spin spot spur stag step stir suit swap swim tail tame tank tape task team tear tide tile time tiny toad tofu toll tone tool tour town tram tray tree trim trio tube tuft tusk twist unit vase veil vent verb vest vine visa void vote wade wage wait wake walk wand warm wasp wave wax weed well west whim wick wide wild wilt wind wing wink wire wise wish wolf wood wool word work yard yarn year yell yoga zero zest zoom`.split(" "))];
const WEAK_PINS = new Set(["1234", "1111", "0000", "1212", "7777", "1004", "2000", "4444", "2222", "6969", "9999", "3333", "5555", "6666", "1122", "1313", "8888", "4321", "2001", "1010", "123456", "654321", "121212", "112233", "123123", "696969", "159753", "147258", "789456", "11223344", "12345678", "87654321"]);
const weakPin = (p: string) => WEAK_PINS.has(p) || /^(\d)\1+$/.test(p) || "01234567890123456789".includes(p) || "98765432109876543210".includes(p) || /^(\d\d)\1+$/.test(p) || /^(19|20)\d\d$/.test(p);

// ---- File encryption: OpenSSL `enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256` format ----
const ITER = 600_000, MAGIC = utf8("Salted__");
const deriveKeyIv = (pw: string, salt: Uint8Array) => { const k = pbkdf2(sha256, utf8(pw), salt, { c: ITER, dkLen: 48 }); return [k.subarray(0, 32), k.subarray(32)]; };

const hashOut = (h: Uint8Array, fmt: string) => (fmt === "base64" ? b64(h) : hex(h));
const htmlEsc = (s: string) => s.replace(/[&<>"']/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "#39" }[c]};`);
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", euro: "€", pound: "£", yen: "¥", cent: "¢", deg: "°", times: "×", divide: "÷", middot: "·", bull: "•", laquo: "«", raquo: "»", sect: "§", para: "¶" };
const htmlUnesc = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));
const ENCODE_OPS = ["base64 encode", "base64 decode", "base64url encode", "base64url decode", "url encode", "url decode", "html escape", "html unescape", "hex encode", "hex decode", "md5", "sha1", "sha256", "sha512", "sha3-256"];

export const tools: Tool[] = [
  T("util.hash", "Hash File", "crypto", "Cryptographic hash of a file (MD5, SHA-1/2/3, BLAKE2, RIPEMD-160, SM3).", [fil("input"), ch("algo", ["sha256", "sha1", "sha384", "sha512", "md5", "sha3-256", "sha3-512", "blake2b512", "blake2s256", "ripemd160", "sm3"])],
    (i) => hex(HASHES[S(i.algo, "sha256")]((i.input as Bytes).data)),
    [[{ input: file("a", "abc"), algo: "sha256" }, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
      [{ input: file("a", "abc"), algo: "md5" }, "900150983cd24fb0d6963f7d28e17f72"],
      [{ input: file("a", "abc"), algo: "sha3-256" }, "3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532"],
      [{ input: file("a", "abc"), algo: "ripemd160" }, "8eb208f7e05d987a9b044a8e98c6b087f15a0bfc"],
      [{ input: file("a", "abc"), algo: "sm3" }, "66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0"],
      [{ input: file("a", "a".repeat(200)), algo: "sm3" }, (o) => /^[0-9a-f]{64}$/.test(String(o))],
      [{ input: file("a", "abc"), algo: "blake2s256" }, "508c5e8c327c14e2e1a72ba34eeb452f37458b209ed63a294d999b4c86675982"]]),
  T("util.blake3", "BLAKE3 Hash", "crypto", "BLAKE3 hash of a file (256-bit).", [fil("input")], (i) => hex(blake3((i.input as Bytes).data)),
    [[{ input: file("a", new Uint8Array()) }, "af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262"], [{ input: file("a", "abc") }, "6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85"]]),
  T("util.xxhash", "xxHash Checksum", "crypto", "Very fast non-cryptographic checksums: XXH32, XXH64, XXH128, XXH3.", [fils("inputs"), ch("algo", ["3", "0", "1", "2"], "3", { hint: "0=XXH32 1=XXH64 2=XXH128 3=XXH3" })],
    (i) => { const [nm, f] = XXH[S(i.algo, "3")] ?? XXH["3"]; return (i.inputs as Bytes[]).map((b) => `${nm === "XXH3" ? "XXH3_" : ""}${f(b.data)}  ${b.name}`).join("\n"); },
    (() => {
      const ins = ["", "abc", "a".repeat(300), "x".repeat(2000), "hello world, this is a 48b..", "0123456789abcdef".repeat(11) + "0123456789"].map((d, k) => file(`f${k}`, d));
      const want: Record<string, string[]> = { "0": ["02cc5d05", "32d153ff", "6f23babd", "73164a8d", "625f5f11", "9717e58d"], "1": ["ef46db3751d8e999", "44bc2cf5ad770999", "96f84d96b9cfcfc7", "18dbea1a21518b9f", "4525ca21e4728848", "ad0bbf8d11bbbf08"], "2": ["99aa06d3014798d86001c324468d497f", "06b05ab6733a618578af5f94892f3950", "5e563f2cb28d2005c1d17581d8eb7e21", "7ae37b26e8d28a63b500ad12968c7634", "c3d80bc16d429aa018c9a33b41a31c42", "93d0c7b0187d9812d3cbee1dab45b431"], "3": ["XXH3_2d06800538d394c2", "XXH3_78af5f94892f3950", "XXH3_c1d17581d8eb7e21", "XXH3_b500ad12968c7634", "XXH3_e3758db13ef76433", "XXH3_0a2207dcee3e863c"] };
      return [[{ algo: "3", inputs: [file("five", "hello")] }, "XXH3_9555e8555c62dcfd  five"], [{ algo: "2", inputs: [file("five", "hello")] }, "b5e9c1ad071b3e7fc779cfaa5e523818  five"],
        ...Object.entries(want).map(([algo, w]) => [{ algo, inputs: ins }, w.map((h, k) => `${h}  f${k}`).join("\n")] as [object, string])];
    })()),
  T("security.hmac", "HMAC", "crypto", "Keyed hash (HMAC) of a file with a secret key.", [fil("input"), sec("key"), ch("algo", ["sha256", "sha384", "sha512", "sha1", "md5"]), ch("format", ["hex", "base64"])],
    (i) => hashOut(hmac(HM[S(i.algo, "sha256") as "sha1"], utf8(S(i.key)), (i.input as Bytes).data), S(i.format, "hex")),
    [[{ input: file("m", "what do ya want for nothing?"), key: "Jefe", algo: "sha256" }, "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"],
      [{ input: file("m", "what do ya want for nothing?"), key: "Jefe", algo: "sha512" }, "164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea2505549758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737"],
      [{ input: file("m", "what do ya want for nothing?"), key: "Jefe", algo: "md5" }, "750c783e6ab0b503eaa86e310a5db738"]]),
  T("security.pbkdf2", "Derive Key (PBKDF2)", "crypto", "PBKDF2-HMAC key from a password and salt.", [sec("password"), txt("salt"), nf("iterations", 600000), nf("length", 32, { label: "Length (bytes)" }), ch("hash", ["sha256", "sha512", "sha1"]), ch("format", ["hex", "base64"])],
    (i) => { const c = N(i.iterations, 600000); if (c < 1 || c > 10_000_000) throw new Error("Iterations must be 1–10,000,000"); return hashOut(pbkdf2(HM[S(i.hash, "sha256") as "sha1"], utf8(S(i.password)), utf8(S(i.salt)), { c, dkLen: Math.min(1024, Math.max(1, N(i.length, 32))) }), S(i.format, "hex")); },
    [[{ password: "password", salt: "salt", iterations: 1, length: 32 }, "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"],
      [{ password: "password", salt: "salt", iterations: 4096, length: 32 }, "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"],
      [{ password: "password", salt: "salt", iterations: 2, length: 20, hash: "sha1" }, "ea6c014dc72d6f8ccd1ed92ace1d41f0d8de8957"]]),
  T("security.totp", "2FA Code (TOTP / HOTP)", "crypto", "Time-based (RFC 6238) or counter-based (RFC 4226) one-time codes from a Base32 secret; can also check a code.", [sec("secret", { hint: "Base32, e.g. JBSWY3DPEHPK3PXP" }), ch("digits", ["6", "8"]), nf("period", 30), ch("algo", ["sha1", "sha256", "sha512"]), nf("counter", undefined, { hint: "set for HOTP" }), nf("at", undefined, { label: "At (Unix seconds)", hint: "default: now" }), txt("check", "", { label: "Code to check" })],
    (i) => {
      const key = unbase32(S(i.secret)), digits = N(i.digits, 6), algo = S(i.algo, "sha1") as "sha1", period = Math.max(1, N(i.period, 30));
      if (!key.length) throw new Error("Enter the Base32 secret");
      const hotpMode = Number.isFinite(N(i.counter, NaN)), at = N(i.at, Date.now() / 1000), ctr = hotpMode ? N(i.counter, 0) : Math.floor(at / period);
      const out: Record<string, unknown> = { code: hotp(key, ctr, digits, algo), counter: ctr, ...(!hotpMode && { secondsLeft: period - Math.floor(at % period) }) };
      const want = S(i.check).replace(/\s/g, "");
      if (want) { const hit = [0, -1, 1].find((d) => ctr + d >= 0 && hotp(key, ctr + d, digits, algo) === want); out.valid = hit !== undefined; if (hit) out.drift = hit; }
      return out;
    },
    [[{ secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", digits: "8", at: 59 }, { code: "94287082", counter: 1, secondsLeft: 1 }],
      [{ secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA", digits: "8", algo: "sha256", at: 1111111109 }, { code: "68084774", counter: 37037036, secondsLeft: 1 }],
      [{ secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA", digits: "8", algo: "sha512", at: 20000000000 }, { code: "47863826", counter: 666666666, secondsLeft: 10 }],
      [{ secret: "gezd gnbv gy3t qojq gezd gnbv gy3t qojq", counter: 1 }, { code: "287082", counter: 1 }],
      [{ secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", at: 59, check: "755224" }, { code: "287082", counter: 1, secondsLeft: 1, valid: true, drift: -1 }],
      [{ secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", at: 59, check: "000000" }, { code: "287082", counter: 1, secondsLeft: 1, valid: false }]]),
  T("dev.jwt-decode", "Decode JWT", "dev", "Show a JWT's header and claims with readable dates (the signature is not checked).", [long("token")], (i) => jwtDecode(S(i.token)),
    [[{ token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c" },
      { header: { alg: "HS256", typ: "JWT" }, payload: { sub: "1234567890", name: "John Doe", iat: 1516239022 }, signature: "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c", issuedAt: "2018-01-18T01:30:22.000Z" }],
      [{ token: "eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk" },
        { header: { typ: "JWT", alg: "HS256" }, payload: { iss: "joe", exp: 1300819380, "http://example.com/is_root": true }, signature: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", expires: "2011-03-22T18:43:00.000Z", expired: true }]]),
  T("dev.jwt-sign", "Sign JWT (HMAC)", "dev", "Create an HS256/384/512 JWT from JSON claims; adds iat, and exp when an expiry is set.", [sec("key"), long("claims", '{"sub":"me"}'), ch("alg", ["HS256", "HS384", "HS512"]), nf("expires_in", 3600, { label: "Expires in (seconds, 0 = never)" }), ch("key_format", ["text", "base64url", "hex"])],
    (i) => {
      let claims: Record<string, unknown>; try { claims = JSON.parse(S(i.claims, "{}")); } catch { throw new Error("Claims must be a JSON object"); }
      const alg = S(i.alg, "HS256"), now = Math.floor(Date.now() / 1000), exp = N(i.expires_in, 0);
      claims = { ...claims, ...(claims.iat === undefined && { iat: now }) };
      if (exp > 0 && claims.exp === undefined) claims.exp = (claims.iat as number) + exp;
      const data = `${b64u(utf8(JSON.stringify({ alg, typ: "JWT" })))}.${b64u(utf8(JSON.stringify(claims)))}`;
      return `${data}.${b64u(hmac(JALG[alg], keyBytes(S(i.key), S(i.key_format, "text")), utf8(data)))}`;
    },
    [[{ key: "your-256-bit-secret", claims: '{"sub":"1234567890","name":"John Doe","iat":1516239022}', alg: "HS256", expires_in: 0 }, "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"],
      [{ key: "k", claims: '{"sub":"x"}', alg: "HS512", expires_in: 60 }, (o) => { const p = JSON.parse(str(unb64u(String(o).split(".")[1]))); return p.exp - p.iat === 60 && Math.abs(p.iat - Date.now() / 1000) < 5 && String(o).split(".")[2].length === 86; }]]),
  T("dev.jwt-verify", "Verify JWT (HMAC)", "dev", "Check a JWT's HMAC signature with a pinned algorithm, plus exp/nbf (with leeway), audience and issuer.", [sec("key"), long("token"), ch("alg", ["HS256", "HS384", "HS512"]), nf("leeway", 0, { label: "Leeway (seconds)" }), txt("audience", ""), txt("issuer", ""), ch("key_format", ["text", "base64url", "hex"])],
    (i) => {
      const tok = S(i.token).trim(), d = jwtDecode(tok), alg = S(i.alg, "HS256"), p = d.payload, now = Date.now() / 1000, lee = N(i.leeway, 0), problems: string[] = [];
      const [h, b, sig] = tok.split(".");
      const good = d.header.alg === alg && timingEq(hmac(JALG[alg], keyBytes(S(i.key), S(i.key_format, "text")), utf8(`${h}.${b}`)), unb64u(sig));
      if (d.header.alg !== alg) problems.push(`token says alg ${d.header.alg}, expected ${alg}`);
      else if (!good) problems.push("bad signature");
      if (typeof p.exp === "number" && now > p.exp + lee) problems.push(`expired ${iso(p.exp)}`);
      if (typeof p.nbf === "number" && now < p.nbf - lee) problems.push(`not valid before ${iso(p.nbf)}`);
      if (S(i.audience) && ![p.aud].flat().includes(S(i.audience))) problems.push(`audience is not ${S(i.audience)}`);
      if (S(i.issuer) && p.iss !== S(i.issuer)) problems.push(`issuer is not ${S(i.issuer)}`);
      return { valid: !problems.length, signature: good ? "valid" : "invalid", problems, payload: p };
    },
    [[{ key: "AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow", key_format: "base64url", token: "eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", issuer: "joe" },
      { valid: false, signature: "valid", problems: ["expired 2011-03-22T18:43:00.000Z"], payload: { iss: "joe", exp: 1300819380, "http://example.com/is_root": true } }],
      [{ key: "your-256-bit-secret", token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c" },
        { valid: true, signature: "valid", problems: [], payload: { sub: "1234567890", name: "John Doe", iat: 1516239022 } }],
      [{ key: "wrong", token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c", audience: "api" },
        { valid: false, signature: "invalid", problems: ["bad signature", "audience is not api"], payload: { sub: "1234567890", name: "John Doe", iat: 1516239022 } }],
      [{ key: "your-256-bit-secret", alg: "HS512", token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c" },
        { valid: false, signature: "invalid", problems: ["token says alg HS256, expected HS512"], payload: { sub: "1234567890", name: "John Doe", iat: 1516239022 } }]]),
  T("security.password", "Password Generator", "crypto", "Random passwords with every character class guaranteed (crypto RNG).", [nf("length", 20), nf("count", 1), ch("symbols", ["yes", "no"]), bool("similar", false, { label: "Allow look-alikes (0 O 1 l I)" })],
    (i) => Array.from({ length: Math.min(100, Math.max(1, N(i.count, 1))) }, () => password(Math.min(256, N(i.length, 20)), S(i.symbols, "yes") !== "no", !!i.similar)).join("\n"),
    [[{ length: 24, count: 50, symbols: "yes" }, (o) => String(o).split("\n").every((p) => p.length === 24 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p) && !/[0O1lI]/.test(p))],
      [{ length: 3, count: 20, symbols: "no" }, (o) => String(o).split("\n").every((p) => /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d]{3}$/.test(p))]]),
  T("passphrase-generator", "Passphrase Generator", "crypto", "Memorable multi-word passphrases from a built-in list of ~1,380 words.", [nf("words", 6), txt("separator", "-"), bool("capitalize"), bool("number", false, { label: "Add a number" }), nf("count", 1)],
    (i) => {
      const n = Math.min(20, Math.max(3, N(i.words, 6))), sep = S(i.separator, "-");
      const one = () => { const w = Array.from({ length: n }, () => pick(WORDS)).map((x) => (i.capitalize ? x[0].toUpperCase() + x.slice(1) : x)); if (i.number) w[randInt(n)] += randInt(10); return w.join(sep); };
      return Array.from({ length: Math.min(50, Math.max(1, N(i.count, 1))) }, one).join("\n") + `\n\n≈${Math.round(n * Math.log2(WORDS.length) + (i.number ? Math.log2(10 * n) : 0))} bits of entropy each`;
    },
    [[{ words: 5, separator: " ", count: 3 }, (o) => { const [ps, e] = String(o).split("\n\n"); return e === `≈${Math.round(5 * Math.log2(WORDS.length))} bits of entropy each` && ps.split("\n").every((p) => p.split(" ").length === 5 && p.split(" ").every((w) => WORDS.includes(w))); }],
      [{ words: 4, separator: ".", capitalize: true, number: true }, (o) => /^([A-Z][a-z]+\d?\.){3}[A-Z][a-z]+\d?\n/.test(String(o)) && (String(o).match(/\d/g) ?? []).length >= 1]]),
  T("pin-generator", "PIN Generator", "crypto", "Random numeric PINs that avoid repeats, runs, years and the most common PINs.", [nf("length", 4), nf("count", 1)],
    (i) => { const len = Math.min(12, Math.max(3, N(i.length, 4))); return Array.from({ length: Math.min(100, Math.max(1, N(i.count, 1))) }, () => { let p; do p = Array.from({ length: len }, () => randInt(10)).join(""); while (weakPin(p)); return p; }).join("\n"); },
    [[{ length: 4, count: 200 }, (o) => String(o).split("\n").every((p) => /^\d{4}$/.test(p) && !weakPin(p))], [{ length: 6 }, (o) => /^\d{6}$/.test(String(o))]]),
  T("files.encrypt", "Encrypt File (password)", "crypto", "AES-256-CBC with a PBKDF2-SHA256 key (600k rounds); OpenSSL-compatible. Not authenticated: keep a checksum if tampering matters.", [fil("input"), sec("password")],
    (i) => {
      const f = i.input as Bytes, pw = S(i.password); if (!pw) throw new Error("Enter a password");
      const salt = rand(8), [k, iv] = deriveKeyIv(pw, salt);
      return file(`${f.name}.enc`, cat(MAGIC, salt, cbc(k, iv).encrypt(f.data)));
    },
    [[{ input: file("a.txt", "secret stuff"), password: "pw" }, (o) => { const d = (o as Bytes).data; return (o as Bytes).name === "a.txt.enc" && str(d.subarray(0, 8)) === "Salted__" && d.length === 32; }]]),
  T("files.decrypt", "Decrypt File (password)", "crypto", "Decrypt a file made by Encrypt File (or by openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256).", [fil("input"), sec("password")],
    (i) => {
      const f = i.input as Bytes, d = f.data;
      if (d.length < 32 || str(d.subarray(0, 8)) !== "Salted__") throw new Error("Not an encrypted file (missing Salted__ header)");
      const [k, iv] = deriveKeyIv(S(i.password), d.subarray(8, 16));
      try { return file(f.name.replace(/\.enc$/i, "") || "decrypted", cbc(k, iv).decrypt(d.subarray(16))); } catch { throw new Error("Wrong password, or the file is damaged"); }
    },
    [[{ input: file("n.txt.enc", unb64("U2FsdGVkX18BAgMEBQYHCGdsiMuw1jPgQdeXDZzlyCc=")), password: "secret" }, file("n.txt", "hello world\n")]]),
  T("encode", "Encode", "encode", "Base64, URL and HTML encoding/decoding, hex, and common hashes of text.", [ch("op", ENCODE_OPS), long("text")],
    (i) => {
      const s = S(i.text), b = utf8(s);
      switch (S(i.op, "base64 encode")) {
        case "base64 encode": return b64(b);
        case "base64 decode": return str(unb64(s));
        case "base64url encode": return b64u(b);
        case "base64url decode": return str(unb64u(s));
        case "url encode": return encodeURIComponent(s);
        case "url decode": return decodeURIComponent(s.replace(/\+/g, " "));
        case "html escape": return htmlEsc(s);
        case "html unescape": return htmlUnesc(s);
        case "hex encode": return hex(b);
        case "hex decode": return str(unhex(s));
        default: return hex(HASHES[S(i.op)](b));
      }
    },
    [[{ op: "base64 encode", text: "héllo" }, "aMOpbGxv"], [{ op: "url encode", text: "a b&c/é" }, "a%20b%26c%2F%C3%A9"], [{ op: "url decode", text: "a+b%26c" }, "a b&c"],
      [{ op: "html escape", text: `<a href="x">'&'</a>` }, "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;"], [{ op: "html unescape", text: "&lt;&#233;&#x1F600;&hellip;&bogus;" }, "<é😀…&bogus;"],
      [{ op: "sha1", text: "abc" }, "a9993e364706816aba3e25717850c26c9cd0d89d"], [{ op: "base64url decode", text: "aMOpbGxv" }, "héllo"]]),
  T("regex", "Regex", "dev", "Test a regular expression: every match with its position and groups, plus an optional replace preview.", [txt("pattern", "\\b(\\w)(\\w*)\\b"), txt("flags", "g"), long("text"), txt("replace", "", { hint: "optional, e.g. $2$1" })],
    (i) => {
      let re: RegExp; try { re = new RegExp(S(i.pattern), S(i.flags, "g").replace(/[^dgimsuyv]/g, "").replace(/g|$/, "g")); } catch (e) { throw new Error(`Bad pattern: ${(e as Error).message}`); }
      const s = S(i.text), matches = [...s.matchAll(re)].slice(0, 1000).map((m) => ({ match: m[0], index: m.index, ...(m.length > 1 && { groups: m.slice(1) }), ...(m.groups && { named: { ...m.groups } }) }));
      return { count: matches.length, matches, ...(i.replace !== undefined && S(i.replace) !== "" && { replaced: s.replace(new RegExp(re.source, S(i.flags, "g")), S(i.replace)) }) };
    },
    [[{ pattern: "(?<y>\\d{4})-(\\d\\d)", flags: "g", text: "on 2024-05 and 1999-12", replace: "$2/$<y>" }, { count: 2, matches: [{ match: "2024-05", index: 3, groups: ["2024", "05"], named: { y: "2024" } }, { match: "1999-12", index: 15, groups: ["1999", "12"], named: { y: "1999" } }], replaced: "on 05/2024 and 12/1999" }],
      [{ pattern: "cat", flags: "i", text: "Cat CAT dog" }, { count: 2, matches: [{ match: "Cat", index: 0 }, { match: "CAT", index: 4 }] }],
      [{ pattern: "x", text: "abc" }, { count: 0, matches: [] }]]),
];
