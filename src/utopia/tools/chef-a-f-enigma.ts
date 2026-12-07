import { tool, type Tool } from "./kit";

// Historic cipher machines: the Enigma, the Turing-Welchman Bombe that broke it, and a Colossus-style count against Lorenz.

const A = 65, S = (v: unknown, d = "") => (v === undefined || v === null ? d : String(v)), N = (v: unknown, d: number) => (v === "" || v === undefined || v === null || isNaN(Number(v)) ? d : Number(v));
const mod = (n: number) => ((n % 26) + 26) % 26;
const nums = (s: string) => Array.from(s, (c) => c.charCodeAt(0) - A);
const abc = (a: number[]) => String.fromCharCode(...a.map((n) => n + A));
const letters = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, "");
const fails = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

// ── Enigma ─────────────────────────────────────────────────────────────────────
const ROTORS: Record<string, [string, string]> = {
  I: ["EKMFLGDQVZNTOWYHXUSPAIBRCJ", "Q"], II: ["AJDKSIRUXBLHWTMCQGZNPYFVOE", "E"], III: ["BDFHJLCPRTXVZNYEIWGAKMUSQO", "V"],
  IV: ["ESOVPZJAYQUIRHXLNFTGKDCMWB", "J"], V: ["VZBRGITYUPSDNHLXAWMJQOFECK", "Z"], VI: ["JPGVOUMFYQBENHZRDKASXLICTW", "ZM"],
  VII: ["NZJHGRCXMYSWBOUFAIVLPEKQDT", "ZM"], VIII: ["FKQHTLXOCBJSPDZRAMEWNIUYGV", "ZM"],
  BETA: ["LEYJVCNIXWPBQMDRTAKZGFUHOS", ""], GAMMA: ["FSOKANUQHCXLBYRDGZPEIWVTJM", ""],
};
const REFLECTORS: Record<string, string> = { B: "YRUHQSLDPXNGOKMIEBFZCWVJAT", C: "FVPJIAOYEDRZXWGCTKUQSBNMHL", "B-thin": "ENKQAUYWJICOPBLMDXZVFTHRGS", "C-thin": "RDOBJNTKVEHMLFCWZAXGYIPSUQ" };
const inverse = (w: number[]) => { const v: number[] = []; w.forEach((x, i) => (v[x] = i)); return v; };

type Machine = { fwd: number[][]; inv: number[][]; notch: number[][]; refl: number[]; plug: number[]; pos: number[]; ring: number[] };

/** "I II III" or "Beta II IV I", left to right. 3 rotors with a wide reflector (M3), 4 with Beta/Gamma + a thin one (M4). */
function parseRotors(s: string, reflector: string) {
  const names = s.toUpperCase().split(/[\s,-]+/).filter(Boolean);
  for (const n of names) if (!ROTORS[n]) throw new Error(`Unknown rotor "${n}" (use I–VIII, Beta, Gamma)`);
  if (!REFLECTORS[reflector]) throw new Error(`Unknown reflector "${reflector}"`);
  const thin = reflector.endsWith("thin");
  if (names.length === 3 ? names.some((n) => n === "BETA" || n === "GAMMA") || thin : names.length !== 4 || !/^(BETA|GAMMA)$/.test(names[0]) || names.slice(1).some((n) => n === "BETA" || n === "GAMMA") || !thin)
    throw new Error("Use three of I–VIII with reflector B/C (M3), or Beta/Gamma plus three of I–VIII with B-thin/C-thin (M4)");
  if (new Set(names).size !== names.length) throw new Error("Each rotor can only be used once");
  return names;
}
/** "AAA", "A A A" or "1 1 1" → [0,0,0]. */
function parseSetting(s: string, n: number, what: string) {
  const t = s.trim();
  if (!t) return Array<number>(n).fill(0);
  const v = /\d/.test(t) ? t.split(/[^0-9]+/).filter(Boolean).map((x) => Number(x) - 1) : nums(letters(t));
  if (v.length !== n || v.some((x) => x < 0 || x > 25)) throw new Error(`${what} needs ${n} letters (A–Z) or numbers (1–26)`);
  return v;
}
/** "AV BS CG" → an involution on 0..25. */
function parsePlugboard(s: string) {
  const plug = Array.from({ length: 26 }, (_, i) => i), pairs = s.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  for (const p of pairs) {
    const [a, b] = nums(p);
    if (p.length !== 2 || a === b || plug[a] !== a || plug[b] !== b) throw new Error(`Bad plugboard pair "${p}": give pairs like AV BS, each letter at most once`);
    plug[a] = b; plug[b] = a;
  }
  return plug;
}
function machine(rotors: string[], reflector: string, ring: number[], pos: number[], plug: number[]): Machine {
  const fwd = rotors.map((r) => nums(ROTORS[r][0]));
  return { fwd, inv: fwd.map(inverse), notch: rotors.map((r) => nums(ROTORS[r][1])), refl: nums(REFLECTORS[reflector]), plug, pos: [...pos], ring };
}
function step(m: Machine) {
  const R = m.pos.length - 1, M = R - 1, L = R - 2, at = (i: number) => m.notch[i].includes(m.pos[i]);
  const mid = at(M), right = at(R); // the middle rotor at its notch moves itself and the left one: the double step
  if (mid) m.pos[L] = mod(m.pos[L] + 1);
  if (mid || right) m.pos[M] = mod(m.pos[M] + 1);
  m.pos[R] = mod(m.pos[R] + 1);
}
/** One letter through plugboard, rotors right→left, reflector, rotors left→right, plugboard. No stepping. */
function scramble(m: Machine, c: number) {
  c = m.plug[c];
  for (let i = m.fwd.length - 1; i >= 0; i--) { const o = m.pos[i] - m.ring[i]; c = mod(m.fwd[i][mod(c + o)] - o); }
  c = m.refl[c];
  for (let i = 0; i < m.fwd.length; i++) { const o = m.pos[i] - m.ring[i]; c = mod(m.inv[i][mod(c + o)] - o); }
  return m.plug[c];
}
function enigmaText(m: Machine, text: string, strip: boolean) {
  let out = "";
  for (const ch of strip ? letters(text) : text) {
    const u = ch.toUpperCase();
    if (u < "A" || u > "Z") { out += ch; continue; }
    step(m);
    out += String.fromCharCode(scramble(m, u.charCodeAt(0) - A) + A);
  }
  return out;
}
const enigma = (i: { text?: string; rotors?: string; reflector?: string; rings?: string; positions?: string; plugboard?: string; strip?: boolean }) => {
  const reflector = S(i.reflector, "B"), rotors = parseRotors(S(i.rotors, "I II III"), reflector);
  const m = machine(rotors, reflector, parseSetting(S(i.rings), rotors.length, "Ring settings"), parseSetting(S(i.positions), rotors.length, "Start positions"), parsePlugboard(S(i.plugboard)));
  return enigmaText(m, S(i.text), i.strip !== false);
};

// Published traffic, used as tests.
const BARBAROSSA = { rotors: "II IV V", reflector: "B", rings: "BUL", positions: "BLA", plugboard: "AV BS CG DL FU HZ IN KM OW RX" };
const BARBAROSSA_CT = "EDPUD NRGYS ZRCXN UYTPO MRMBO FKTBZ REZKM LXLVE FGUEY SIOZV EQMIK UBPMM YLKLT TDEIS MDICA GYKUA CTCDO MOHWX MUUIA UBSTS LRNBZ SZWNR FXWFY SSXJZ VIJHI DISHP RKLKA YUPAD TXQSP INQMA TLPBM PSIWG HCLHA ZQSSV WLFSG FSIAH WARLV SZOTA ERGCU YWMDZ VASDS EGKAH PZWOM LPRIX MSAFX JNTIA UNPZH QTSSN WJOUP JDFOD EYYDO MZEON LWGSA UXJDH EMNJN XYRUR KDOYJ";
const BARBAROSSA_PT = "AUFKLXABTEILUNGXVONXKURTINOWAXKURTINOWAXNORDWESTLXSEBEZXSEBEZXUAFFLIEGERSTRASZERIQTUNGXDUBROWKIXDUBROWKIXOPOTSCHKAXOPOTSCHKAXUMXEINSAQTDREINULLXUHRANGETRETENXANGRIFFXINFXRGTX";
const U534 = { rotors: "Beta II IV I", reflector: "B-thin", rings: "AAAV", positions: "VJNA", plugboard: "AT BL DF GJ HM NW OP QY RZ VX" };
const U534_CT = "NCZW VUSX PNYM INHZ XMQX SFWX WLKJ AHSH NMCO CCAK UQPM KCSM HKSE INJU SBLK IOSX CKUB HMLL XCSJ USRR DVKO HULX WCCB GVLI YXEO AHXR HKKF VDRE WEZL XOBA FGYU JQUK GRTV UKAM EURB VEKS UHHV OYHA BCJW MAKL FKLM YFVN RIZR VVRT KOFD ANJM OLBG FFLE OPRG TFLV RHOW OPBE KVWM UQFM PWPA RMFH AGKX IIBG";
const U534_PT = "VONVONJLOOKSJHFFTTTEINSEINSDREIZWOYYQNNSNEUNINHALTXXBEIANGRIFFUNTERWASSERGEDRUECKTYWABOSXLETZTERGEGNERSTANDNULACHTDREINULUHRMARQUANTONJOTANEUNACHTSEYHSDREIYZWOZWONULGRADYACHTSMYSTOSSENACHXEKNSVIERMBFAELLTYNNNNNNOOOVIERYSICHTEINSNULL";

// ── Bombe ──────────────────────────────────────────────────────────────────────
/** Every scrambler (no plugboard, rings at A) for one rotor order: perms[((l*26+m)*26+r)*26+c]. */
function scramblers(rotors: string[], reflector: string) {
  const m = machine(rotors, reflector, [0, 0, 0], [0, 0, 0], Array.from({ length: 26 }, (_, i) => i)), perms = new Uint8Array(26 ** 4);
  for (let s = 0; s < 17576; s++) {
    m.pos = [(s / 676) | 0, ((s / 26) | 0) % 26, s % 26];
    for (let c = 0; c < 26; c++) perms[s * 26 + c] = scramble(m, c);
  }
  return perms;
}
const FULL = (1 << 26) - 1, bits = (x: number) => { let n = 0; for (; x; x &= x - 1) n++; return n; };

function bombe(i: { ciphertext?: string; crib?: string; offset?: number; rotors?: string; reflector?: string; max?: number }) {
  const ct = letters(S(i.ciphertext)), crib = letters(S(i.crib)), off = N(i.offset, 0), max = N(i.max, 20);
  if (!ct || !crib) return { stops: 0, results: [] };
  const reflector = S(i.reflector, "B"), rotors = parseRotors(S(i.rotors, "I II III"), reflector);
  if (rotors.length !== 3) throw new Error("The Bombe here takes three rotors and reflector B or C");
  if (off < 0 || off + crib.length > ct.length) throw new Error("The crib must fit inside the ciphertext at that offset");
  for (let j = 0; j < crib.length; j++) if (crib[j] === ct[off + j]) throw new Error(`Crib can't sit there: Enigma never enciphers a letter to itself (${crib[j]} at ${off + j + 1})`);

  // The menu: an edge p—c for each crib/cipher pair, labelled with its scrambler's step from the start.
  const P = nums(crib), C = nums(ct.slice(off, off + crib.length)), adj: [number, number][][] = Array.from({ length: 26 }, () => []);
  P.forEach((p, j) => (adj[p].push([C[j], off + j + 1]), adj[C[j]].push([p, off + j + 1])));
  const test = adj.reduce((best, e, k) => (e.length > adj[best].length ? k : best), 0); // the most connected letter carries the test register
  const perms = scramblers(rotors, reflector), live = new Int32Array(26), queue = new Int32Array(1352);
  const base = new Int32Array(off + crib.length + 1); // per step from the start: where that scrambler's row begins in perms

  /** Light wire test↔x and everything it implies (diagonal board keeps a↔b and b↔a together). Stop early on a full test row, or (strict) any letter with two partners. */
  const run = (x: number, strict: boolean) => {
    live.fill(0);
    let h = 0, t = 0;
    const light = (a: number, b: number) => { if (!(live[a] & (1 << b))) { live[a] |= 1 << b; live[b] |= 1 << a; queue[t++] = a * 26 + b; if (a !== b) queue[t++] = b * 26 + a; } };
    light(test, x);
    while (h < t) {
      const w = queue[h++], a = (w / 26) | 0, b = w % 26;
      if (strict ? bits(live[a]) > 1 || bits(live[b]) > 1 : live[test] === FULL) return false;
      for (const [c, k] of adj[a]) light(c, perms[base[k] + b]);
    }
    return strict ? live.every((r) => bits(r) <= 1) : live[test] !== FULL;
  };

  const results: { position: string; steckers: string; decrypt: string }[] = [];
  let stops = 0;
  for (let s = 0; s < 17576; s++) {
    const l = (s / 676) | 0, m = ((s / 26) | 0) % 26, r = s % 26;
    for (let k = 1; k < base.length; k++) base[k] = ((l * 26 + m) * 26 + mod(r + k)) * 26;
    if (!run(0, false)) continue;
    for (let x = 0; x < 26; x++) {
      if (!run(x, true)) continue;
      stops++;
      if (results.length >= max) continue;
      const pairs: string[] = [];
      live.forEach((row, a) => { const b = Math.clz32(row) ^ 31; if (row && a < b) pairs.push(abc([a, b])); });
      const steckers = pairs.join(" "), position = abc([l, m, r]);
      results.push({ position, steckers, decrypt: enigmaText(machine(rotors, reflector, [0, 0, 0], [l, m, r], parsePlugboard(steckers)), ct, true) });
    }
  }
  return { stops, results };
}

// ── Lorenz SZ40/42 and Colossus ────────────────────────────────────────────────
// ITA2 in Bletchley notation: / null, 9 space, 3 CR, 4 LF, 5 figures, 8 letters. Bit k-1 is impulse k.
const ITA2 = "/T3O9HNM4LRGIPCVEZDBSYFXAWJ5UQK8";
const CHI_LEN = [41, 31, 29, 26, 23], PSI_LEN = [43, 47, 51, 53, 59];
const CHI_DEFAULT = ["x.x....x.x.x..x.x.xx.xxx.x..xx.xxx...xx.x", "x.xx...xxxx..xxx...x..xxx.x..x.", "xxx...xxxx.x...x.x.x.x.x..x..", "...xxx...xxxx.x...xxx..xxx", "x....xx..x.xx.xxxx..x.x"];
const pattern = (s: string, len: number, what: string) => {
  const t = s.replace(/\s/g, "").replace(/[x×1]/gi, "x").replace(/[.•0]/g, ".");
  if (t.length !== len || /[^x.]/.test(t)) throw new Error(`${what} needs ${len} marks of x (cross) or . (dot)`);
  return Array.from(t, (c) => (c === "x" ? 1 : 0));
};
const ita2Text = (a: number[]) => a.map((v) => ITA2[v]).join("");
const ita2 = (s: string) => Array.from(s.toUpperCase().replace(/\s/g, ""), (c) => { const v = ITA2.indexOf(c); if (v < 0) throw new Error(`"${c}" isn't ITA2 in Bletchley notation (A–Z / 3 4 5 8 9)`); return v; });

/** A plain SZ40 model: χ steps every letter, μ61 every letter, μ37 when μ61 shows a cross, ψ when μ37 shows a cross. */
function lorenz(text: number[], w: { chi: number[][]; psi: number[][]; mu: number[][] }, start: { chi: number[]; psi: number[]; mu: number[] }) {
  const chi = [...start.chi], psi = [...start.psi], mu = [...start.mu], at = (p: number[], i: number) => p[i % p.length];
  return text.map((p) => {
    let k = 0;
    for (let b = 0; b < 5; b++) k |= (at(w.chi[b], chi[b]) ^ at(w.psi[b], psi[b])) << b;
    chi.forEach((_, b) => chi[b]++);
    const motor = at(w.mu[1], mu[1]);
    if (at(w.mu[0], mu[0])) mu[1]++;
    mu[0]++;
    if (motor) psi.forEach((_, b) => psi[b]++);
    return p ^ k;
  });
}

const PAIRS = ["1+2", "1+3", "1+4", "1+5", "2+3", "2+4", "2+5", "3+4", "3+5", "4+5", "1", "2", "3", "4", "5"];
function colossus(i: Record<string, unknown>) {
  const z = ita2(S(i.ciphertext)), which = S(i.wheels, "1+2").split("+").map((x) => Number(x) - 1);
  if (!z.length) return { letters: 0, results: [] };
  if (z.length < 2) throw new Error("Need at least two letters of ciphertext");
  if (!which.length || which.length > 2 || which.some((w) => !(w >= 0 && w < 5)) || which[0] === which[1]) throw new Error(`Wheels: one of ${PAIRS.join(", ")}`);
  const chis = which.map((w) => pattern(S(i[`chi${w + 1}`], CHI_DEFAULT[w]), CHI_LEN[w], `χ${w + 1}`));
  // ΔZ for the chosen impulses folded into one bit per letter; same for each χ at each start.
  const dz = Array.from({ length: z.length - 1 }, (_, t) => which.reduce((a, w) => a ^ (((z[t] ^ z[t + 1]) >> w) & 1), 0));
  const dchi = chis.map((p) => p.map((x, k) => x ^ p[(k + 1) % p.length]));
  const n = dz.length, [L1, L2 = 1] = chis.map((p) => p.length), sd = Math.sqrt(n) / 2, top = N(i.top, 10), threshold = N(i.threshold, 0);
  const rows: { setting: Record<string, number>; count: number; sigma: number }[] = [];
  for (let s1 = 0; s1 < L1; s1++)
    for (let s2 = 0; s2 < L2; s2++) {
      const [d1, d2] = dchi;
      let dots = 0;
      for (let t = 0; t < n; t++) if (!(dz[t] ^ d1[(s1 + t) % L1] ^ (d2 ? d2[(s2 + t) % L2] : 0))) dots++;
      const sigma = Math.round(((dots - n / 2) / sd) * 100) / 100;
      if (Math.abs(sigma) < threshold) continue;
      const setting: Record<string, number> = { [`χ${which[0] + 1}`]: s1 + 1 };
      if (d2) setting[`χ${which[1] + 1}`] = s2 + 1;
      rows.push({ setting, count: dots, sigma });
    }
  rows.sort((a, b) => Math.abs(b.sigma) - Math.abs(a.sigma)); // plain text can lean either way (ΔP1⊕ΔP2 is often dot-poor in English), so rank by distance from n/2
  return { letters: z.length, expected: n / 2, results: rows.slice(0, top) };
}

// A test message: English-ish plaintext through the default χ wheels plus seeded ψ/μ wheels.
const rng = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const wheel = (len: number, r: () => number, p = 0.5) => Array.from({ length: len }, () => (r() < p ? 1 : 0));
const DEMO_WHEELS = (() => { const r = rng(42); return { chi: CHI_DEFAULT.map((p, b) => pattern(p, CHI_LEN[b], "")), psi: PSI_LEN.map((l) => wheel(l, r)), mu: [wheel(61, r, 0.6), wheel(37, r, 0.3)] }; })();
const DEMO_PLAIN = ita2(
  "TO THE COMMANDER OF ARMY GROUP SOUTH THE ATTACK WILL BEGIN AT DAWN ALL UNITS ARE TO REPORT THEIR POSITIONS BY RADIO BEFORE MIDNIGHT SUPPLY TRAINS ARE DELAYED BY THE WEATHER AND THE BRIDGES NEAR THE RIVER ARE DAMAGED THE ENEMY HAS MOVED ARMOUR TO THE NORTH OF THE CITY AND HOLDS THE HILLS TO THE EAST "
    .repeat(8).replace(/ /g, "9"),
);
const DEMO_CT = ita2Text(lorenz(DEMO_PLAIN, DEMO_WHEELS, { chi: [11, 19, 4, 7, 15], psi: [3, 30, 9, 41, 22], mu: [12, 5] }));

export const tools: Tool[] = [
  tool({
    id: "enigma", name: "Enigma", group: "crypto",
    summary: "Encrypt or decrypt like the wartime Enigma M3/M4: rotors I–VIII (+ Beta/Gamma), reflectors B, C, B-thin, C-thin, rings, start positions, plugboard, double-stepping. The same settings decrypt.",
    in: [
      { name: "text", kind: "long" },
      { name: "rotors", hint: "Left to right: I II III, or Beta II IV I for M4", value: "I II III" },
      { name: "reflector", kind: "choice", options: Object.keys(REFLECTORS), value: "B" },
      { name: "rings", label: "Ring settings", hint: "AAA or 1 1 1", value: "AAA" },
      { name: "positions", label: "Start positions", hint: "AAA", value: "AAA" },
      { name: "plugboard", hint: "Pairs, e.g. AV BS CG" },
      { name: "strip", kind: "bool", label: "Drop non-letters (off: pass them through)", value: true },
    ],
    run: (i) => enigma(i),
    tests: [
      [{ text: "AAAAA", rotors: "I II III", reflector: "B", rings: "AAA", positions: "AAA", plugboard: "", strip: true }, "BDZGO"],
      [{ text: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", rotors: "I II III", reflector: "B" }, "BJELRQZVJWARXSNBXORSTNCFME"],
      [{ text: BARBAROSSA_CT.replace(/ /g, "").slice(0, 125), ...BARBAROSSA }, BARBAROSSA_PT.slice(0, 125)],
      [{ text: U534_CT, ...U534 }, U534_PT],
      [{ text: "Hello, world!", positions: "QEV", strip: false }, (o) => /^[A-Z]{5}, [A-Z]{5}!$/.test(String(o)) && enigma({ text: String(o), positions: "QEV", strip: false }) === "HELLO, WORLD!"],
      // Double step: from ADU the window reads ADV, AEW, BFX, BFY. Each letter equals a one-letter run that lands on that state
      // (AEW via AFW with rings ABB, which shifts the windows without triggering a notch).
      [{ text: "AAAA", positions: "ADU" }, (o) => o === enigma({ text: "A", positions: "ADU" }) + enigma({ text: "A", positions: "AFW", rings: "ABB" }) + enigma({ text: "A", positions: "BFW" }) + enigma({ text: "A", positions: "BFX" })],
      // M4 with Beta at A and B-thin is the M3 with B; Gamma + C-thin is C.
      [{ text: "THEQUICKBROWNFOX", rotors: "Beta I II III", reflector: "B-thin", rings: "AAAA", positions: "AQEV" }, enigma({ text: "THEQUICKBROWNFOX", rotors: "I II III", reflector: "B", positions: "QEV" })],
      [{ text: "THEQUICKBROWNFOX", rotors: "Gamma VI VII VIII", reflector: "C-thin", rings: "ACDE", positions: "QZMZ" }, (o) => o !== "THEQUICKBROWNFOX" && enigma({ text: String(o), rotors: "Gamma VI VII VIII", reflector: "C-thin", rings: "ACDE", positions: "QZMZ" }) === "THEQUICKBROWNFOX"],
      [{ text: "" }, ""],
      [{ text: "A" }, () => fails(() => enigma({ text: "A", rotors: "I II IX" })) && fails(() => enigma({ text: "A", plugboard: "AB AC" })) && fails(() => enigma({ text: "A", rotors: "I II III", reflector: "B-thin" })) && fails(() => enigma({ text: "A", positions: "AB" }))],
    ],
  }),
  tool({
    id: "bombe", name: "Bombe", group: "crypto",
    summary: "Turing-Welchman Bombe: from a crib (known plaintext) and its place in the ciphertext, try all 17,576 start positions for a rotor order, test plugboard hypotheses through the menu with a diagonal board, and list the stops with deduced steckers and a trial decryption. Assumes rings AAA and no middle-rotor turnover inside the crib, like the real machine.",
    in: [
      { name: "ciphertext", kind: "long" },
      { name: "crib", hint: "Plaintext you believe is in the message" },
      { name: "offset", kind: "number", label: "Crib offset (letters from the start)", value: 0 },
      { name: "rotors", hint: "Left to right, e.g. I II III", value: "I II III" },
      { name: "reflector", kind: "choice", options: ["B", "C"], value: "B" },
      { name: "max", kind: "number", label: "Most stops to show", value: 20 },
    ],
    run: (i) => bombe(i),
    tests: [
      // No plugboard: the only stop is the true start, every menu letter self-steckered, and the trial decryption is exact.
      [
        { ciphertext: enigma({ text: "WETTERVORHERSAGEBISKAYA", rotors: "II V III", positions: "KDW" }), crib: "WETTERVORHERSAGEBISKAYA", offset: 0, rotors: "II V III", reflector: "B", max: 20 },
        { stops: 1, results: [{ position: "KDW", steckers: "", decrypt: "WETTERVORHERSAGEBISKAYA" }] },
      ],
      // With a plugboard: the true start is among the stops and its deduced steckers are all real.
      [
        { ciphertext: enigma({ text: "KEINEBESONDERENEREIGNISSEXWETTERKLAR", rotors: "IV I V", positions: "RHA", plugboard: "AQ BM CX EL FT KZ" }), crib: "KEINEBESONDERENEREIGNISSE", offset: 0, rotors: "IV I V", reflector: "B" },
        (o) => { const r = (o as { results: { position: string; steckers: string; decrypt: string }[] }).results.find((x) => x.position === "RHA"); return !!r && r.steckers.split(" ").filter(Boolean).every((p) => "AQ BM CX EL FT KZ".includes(p)) && r.decrypt.startsWith("KEINEBESONDERE"); },
      ],
      [{ ciphertext: "", crib: "" }, { stops: 0, results: [] }],
      [{ ciphertext: "ABC", crib: "X" }, () => fails(() => bombe({ ciphertext: "ABCDE", crib: "XBZ" })) && fails(() => bombe({ ciphertext: "ABC", crib: "XYZW" }))],
    ],
  }),
  tool({
    id: "colossus", name: "Colossus", group: "crypto",
    summary: "Colossus-style count against Lorenz SZ40/42 ciphertext (ITA2 in Bletchley notation): for every start of the chosen χ wheels, count dots of ΔZ ⊕ Δχ (e.g. the 1+2 break-in ΔZ1⊕ΔZ2⊕Δχ1⊕Δχ2). Ranked by how far the count is from half the length (σ); the true setting stands out.",
    in: [
      { name: "ciphertext", kind: "long", hint: "ITA2 letters / 9 3 4 5 8 for null, space, CR, LF, figs, letters" },
      { name: "wheels", kind: "choice", options: PAIRS, value: "1+2" },
      ...CHI_DEFAULT.map((p, b) => ({ name: `chi${b + 1}`, label: `χ${b + 1} pattern (${CHI_LEN[b]})`, value: p })),
      { name: "top", kind: "number", label: "Show top", value: 10 },
      { name: "threshold", kind: "number", label: "Only |σ| at least", value: 0 },
    ],
    run: (i) => colossus(i),
    tests: [
      [{ ciphertext: DEMO_CT, wheels: "1+2", top: 3 }, (o) => { const r = (o as { results: { setting: Record<string, number>; sigma: number }[] }).results[0]; return r.setting["χ1"] === 12 && r.setting["χ2"] === 20 && Math.abs(r.sigma) > 5; }],
      [{ ciphertext: DEMO_CT, wheels: "1", top: 1 }, (o) => JSON.stringify((o as { results: { setting: unknown }[] }).results[0].setting) === '{"χ1":12}'],
      [{ ciphertext: "ABCDEF", wheels: "1", top: 2, threshold: 99 }, { letters: 6, expected: 2.5, results: [] }],
      [{ ciphertext: "" }, { letters: 0, results: [] }],
      [{ ciphertext: "AB" }, () => fails(() => colossus({ ciphertext: "A" })) && fails(() => colossus({ ciphertext: "HELLO!" })) && fails(() => colossus({ ciphertext: "ABCD", chi1: "x.x" })) && fails(() => colossus({ ciphertext: "ABCD", wheels: "1+1" }))],
    ],
  }),
];
