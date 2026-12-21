import { UserError } from "@utopia/util/say";
import BombeOp from "cyberchef/src/core/operations/Bombe.mjs";
import EnigmaOp from "cyberchef/src/core/operations/Enigma.mjs";
import { args } from "./cc";
import { tool, type Tool } from "./kit";

// Enigma and the Bombe are CyberChef's ops (Apache-2.0); the glue maps our "rotors / rings / positions" text onto their arguments.
// The Colossus count against Lorenz has no library and stays ours.

const A = 65, S = (v: unknown, d = "") => (v === undefined || v === null ? d : String(v)), N = (v: unknown, d: number) => (v === "" || v === undefined || v === null || isNaN(Number(v)) ? d : Number(v));
const nums = (s: string) => Array.from(s, (c) => c.charCodeAt(0) - A);
const abc = (a: number[]) => String.fromCharCode(...a.map((n) => n + A));
const letters = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, "");
const fails = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

const enigmaOp = new (EnigmaOp as new () => { run(t: string, a: unknown[]): string; args: unknown[] })();
type Opt = { name: string; value: string };
const argList = (a: number) => (enigmaOp.args[a] as { value: Opt[] }).value;
const REFLECTORS: Record<string, string> = Object.fromEntries(argList(13).map((r: { name: string; value: string }) => [r.name.replace(" Thin", "-thin"), r.value]));
const WIRING = new Map<string, string>([...argList(4), ...argList(1)].map((r) => [r.name.toUpperCase(), r.value]));

/** "I II III" or "Beta II IV I", left to right. 3 rotors with a wide reflector (M3), 4 with Beta/Gamma + a thin one (M4). */
function parseRotors(s: string, reflector: string) {
  const names = s.toUpperCase().split(/[\s,-]+/).filter(Boolean);
  for (const n of names) if (!WIRING.has(n)) throw new UserError("{m}", { m: `Unknown rotor "${n}" (use I–VIII, Beta, Gamma)` });
  if (!REFLECTORS[reflector]) throw new UserError("{m}", { m: `Unknown reflector "${reflector}"` });
  const thin = reflector.endsWith("thin"), fourth = (n: string) => n === "BETA" || n === "GAMMA";
  if (names.length === 3 ? names.some(fourth) || thin : names.length !== 4 || !fourth(names[0]) || names.slice(1).some(fourth) || !thin)
    throw new UserError("Use three of I–VIII with reflector B/C (M3), or Beta/Gamma plus three of I–VIII with B-thin/C-thin (M4)");
  if (new Set(names).size !== names.length) throw new UserError("Each rotor can only be used once");
  return names;
}
/** "AAA", "A A A" or "1 1 1" → letters. */
function parseSetting(s: string, n: number, what: string) {
  const t = s.trim();
  if (!t) return "A".repeat(n);
  const v = /\d/.test(t) ? t.split(/[^0-9]+/).filter(Boolean).map((x) => Number(x) - 1) : nums(letters(t));
  if (v.length !== n || v.some((x) => x < 0 || x > 25)) throw new UserError("{a0} needs {a1} letters (A–Z) or numbers (1–26)", { a0: what, a1: n });
  return abc(v);
}
const SLOTS = ["Left-most (4th) rotor", "Left-hand rotor", "Middle rotor", "Right-hand rotor"];
const bombeOp = new (BombeOp as new () => { run(t: string, a: unknown[]): { result: [string, string, string][] }; args: unknown[] })();

export const enigma = (i: { text?: string; rotors?: string; reflector?: string; rings?: string; positions?: string; plugboard?: string; strip?: boolean }) => {
  const reflector = S(i.reflector, "B"), rotors = parseRotors(S(i.rotors, "I II III"), reflector), off = SLOTS.length - rotors.length;
  const ring = parseSetting(S(i.rings), rotors.length, "Ring settings"), pos = parseSetting(S(i.positions), rotors.length, "Start positions");
  const a: Record<string, unknown> = { Model: rotors.length === 4 ? "4-rotor" : "3-rotor", Reflector: REFLECTORS[reflector], Plugboard: S(i.plugboard).toUpperCase().replace(/[^A-Z]+/g, " ").trim(), "Strict output": false };
  rotors.forEach((r, k) => { const s = SLOTS[off + k].replace(" (4th)", ""); a[SLOTS[off + k]] = WIRING.get(r); a[`${s} ring setting`] = ring[k]; a[`${s} initial value`] = pos[k]; });
  return enigmaOp.run(i.strip !== false ? letters(S(i.text)) : S(i.text), args(enigmaOp as never, a));
};

// Published traffic, used as tests.
const BARBAROSSA = { rotors: "II IV V", reflector: "B", rings: "BUL", positions: "BLA", plugboard: "AV BS CG DL FU HZ IN KM OW RX" };
const BARBAROSSA_CT = "EDPUD NRGYS ZRCXN UYTPO MRMBO FKTBZ REZKM LXLVE FGUEY SIOZV EQMIK UBPMM YLKLT TDEIS MDICA GYKUA CTCDO MOHWX MUUIA UBSTS LRNBZ SZWNR FXWFY SSXJZ VIJHI DISHP RKLKA YUPAD TXQSP INQMA TLPBM PSIWG HCLHA ZQSSV WLFSG FSIAH WARLV SZOTA ERGCU YWMDZ VASDS EGKAH PZWOM LPRIX MSAFX JNTIA UNPZH QTSSN WJOUP JDFOD EYYDO MZEON LWGSA UXJDH EMNJN XYRUR KDOYJ";
const BARBAROSSA_PT = "AUFKLXABTEILUNGXVONXKURTINOWAXKURTINOWAXNORDWESTLXSEBEZXSEBEZXUAFFLIEGERSTRASZERIQTUNGXDUBROWKIXDUBROWKIXOPOTSCHKAXOPOTSCHKAXUMXEINSAQTDREINULLXUHRANGETRETENXANGRIFFXINFXRGTX";
const U534 = { rotors: "Beta II IV I", reflector: "B-thin", rings: "AAAV", positions: "VJNA", plugboard: "AT BL DF GJ HM NW OP QY RZ VX" };
const U534_CT = "NCZW VUSX PNYM INHZ XMQX SFWX WLKJ AHSH NMCO CCAK UQPM KCSM HKSE INJU SBLK IOSX CKUB HMLL XCSJ USRR DVKO HULX WCCB GVLI YXEO AHXR HKKF VDRE WEZL XOBA FGYU JQUK GRTV UKAM EURB VEKS UHHV OYHA BCJW MAKL FKLM YFVN RIZR VVRT KOFD ANJM OLBG FFLE OPRG TFLV RHOW OPBE KVWM UQFM PWPA RMFH AGKX IIBG";
const U534_PT = "VONVONJLOOKSJHFFTTTEINSEINSDREIZWOYYQNNSNEUNINHALTXXBEIANGRIFFUNTERWASSERGEDRUECKTYWABOSXLETZTERGEGNERSTANDNULACHTDREINULUHRMARQUANTONJOTANEUNACHTSEYHSDREIYZWOZWONULGRADYACHTSMYSTOSSENACHXEKNSVIERMBFAELLTYNNNNNNOOOVIERYSICHTEINSNULL";

/** CyberChef's Bombe (rings AAA, start positions as the stop's rotor letters, plugboard deduced); `stops` counts every stop, `results` the first `max`. */
export function bombe(i: { ciphertext?: string; crib?: string; offset?: number; rotors?: string; reflector?: string; max?: number }) {
  const ct = letters(S(i.ciphertext)), crib = letters(S(i.crib)), off = N(i.offset, 0), max = N(i.max, 20);
  if (!ct || crib.length < 2) return { stops: 0, results: [] };
  const reflector = S(i.reflector, "B"), rotors = parseRotors(S(i.rotors, "I II III"), reflector);
  if (rotors.length !== 3) throw new UserError("The Bombe here takes three rotors and reflector B or C");
  if (off < 0 || off + crib.length > ct.length) throw new UserError("The crib must fit inside the ciphertext at that offset");
  for (let j = 0; j < crib.length; j++) if (crib[j] === ct[off + j]) throw new UserError("Crib can't sit there: Enigma never enciphers a letter to itself ({a0} at {a1})", { a0: crib[j], a1: off + j + 1 });
  const a = { Model: "3-rotor", Reflector: REFLECTORS[reflector], Crib: crib, "Crib offset": off, ...Object.fromEntries(rotors.map((r, k) => [SLOTS[k + 1], WIRING.get(r)])) };
  const stops = bombeOp.run(ct, args(bombeOp as never, a)).result;
  return { stops: stops.length, results: stops.slice(0, max).map(([position, steckers, decrypt]) => ({ position, steckers: steckers.split(" ").filter((p) => p[0] !== p[1]).join(" "), decrypt })) };
}

// ── Lorenz SZ40/42 and Colossus ────────────────────────────────────────────────
// ITA2 in Bletchley notation: / null, 9 space, 3 CR, 4 LF, 5 figures, 8 letters. Bit k-1 is impulse k.
const ITA2 = "/T3O9HNM4LRGIPCVEZDBSYFXAWJ5UQK8";
const CHI_LEN = [41, 31, 29, 26, 23], PSI_LEN = [43, 47, 51, 53, 59];
const CHI_DEFAULT = ["x.x....x.x.x..x.x.xx.xxx.x..xx.xxx...xx.x", "x.xx...xxxx..xxx...x..xxx.x..x.", "xxx...xxxx.x...x.x.x.x.x..x..", "...xxx...xxxx.x...xxx..xxx", "x....xx..x.xx.xxxx..x.x"];
const pattern = (s: string, len: number, what: string) => {
  const t = s.replace(/\s/g, "").replace(/[x×1]/gi, "x").replace(/[.•0]/g, ".");
  if (t.length !== len || /[^x.]/.test(t)) throw new UserError("{a0} needs {a1} marks of x (cross) or . (dot)", { a0: what, a1: len });
  return Array.from(t, (c) => (c === "x" ? 1 : 0));
};
const ita2Text = (a: number[]) => a.map((v) => ITA2[v]).join("");
const ita2 = (s: string) => Array.from(s.toUpperCase().replace(/\s/g, ""), (c) => { const v = ITA2.indexOf(c); if (v < 0) throw new UserError("{m}", { m: `"${c}" isn't ITA2 in Bletchley notation (A–Z / 3 4 5 8 9)` }); return v; });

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
  if (z.length < 2) throw new UserError("Need at least two letters of ciphertext");
  if (!which.length || which.length > 2 || which.some((w) => !(w >= 0 && w < 5)) || which[0] === which[1]) throw new UserError("Wheels: one of {a0}", { a0: PAIRS.join(", ") });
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
