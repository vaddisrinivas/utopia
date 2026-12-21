import { UserError } from "@utopia/util/say";
import DisassembleX86 from "cyberchef/src/core/operations/DisassembleX86.mjs";
import { tool, type Tool } from "./kit";
import { runOp } from "./chef-a-f-lib";

// x86 is CyberChef's Disassemble x86 (Apache-2.0, vendored in the cyberchef package); ARM / Thumb is our own table-driven decoder
// (the only library, Capstone, needs fs). Immediates print as unsigned hex unless sign-extended; branch targets are absolute.



const hx = (n: number | bigint) => "0x" + n.toString(16);
const h2 = (n: number) => n.toString(16).padStart(2, "0");
const parseHex = (s: string) => {
  const t = String(s ?? "").replace(/0x/gi, "").replace(/[\s,;:]/g, "");
  if (/[^0-9a-f]/i.test(t)) throw new UserError("Input must be hex bytes, e.g. 55 48 89 e5");
  if (t.length % 2) throw new UserError("Odd number of hex digits");
  return Uint8Array.from({ length: t.length / 2 }, (_, i) => parseInt(t.slice(i * 2, i * 2 + 2), 16));
};
const parseAddr = (s: unknown) => {
  const t = String(s ?? "").trim().replace(/^0x/i, "") || "0";
  if (!/^[0-9a-f]+$/i.test(t)) throw new UserError("Start address must be hex, e.g. 0x401000");
  return BigInt("0x" + t);
};
const row = (addr: bigint, b: Uint8Array, text: string, w: number) =>
  `${addr.toString(16).padStart(8, "0")}  ${Array.from(b, h2).join(" ").padEnd(w)}  ${text}`;

const split = (s: string) => s.split(" ");
const x86 = (b: Uint8Array, bits: number, start: bigint) =>
  String(runOp(DisassembleX86, Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""), { "Bit mode": String(bits), "Code Segment (CS)": "0", "Offset (IP)": start.toString(16).padStart(8, "0") })).replace(/\r/g, "").trim();

// ---------------------------------------------------------------- ARM

const RN = split("r0 r1 r2 r3 r4 r5 r6 r7 r8 r9 r10 r11 r12 sp lr pc");
const COND = [...split("eq ne hs lo mi pl vs vc hi ls ge lt gt le"), "", ""];
const DP = split("and eor sub rsb add adc sbc rsc tst teq cmp cmn orr mov bic mvn");
const SH = split("lsl lsr asr ror");
const BARRIER: Record<number, string> = { 15: "sy", 14: "st", 13: "ld", 11: "ish", 10: "ishst", 9: "ishld", 7: "nsh", 6: "nshst", 5: "nshld", 3: "osh", 2: "oshst", 1: "oshld" };
const rlist = (m: number) => `{${RN.filter((_, i) => (m >> i) & 1).join(", ")}}`;
const bits = (w: number, hi: number, lo: number) => (w >>> lo) & ((1 << (hi - lo + 1)) - 1);
const sext = (v: number, n: number) => (v << (32 - n)) >> (32 - n);
const tgt = (a: bigint, off: number) => hx(BigInt.asUintN(32, a + BigInt(off)));
const ror32 = (v: number, r: number) => (r ? ((v >>> r) | (v << (32 - r))) >>> 0 : v);
// Rotated 8-bit immediate; a non-canonical rotation prints as "#imm8, #rot" so it round-trips.
const modImm = (w: number) => {
  const imm8 = w & 0xff, rot = bits(w, 11, 8) * 2, v = ror32(imm8, rot);
  let r = 0;
  while (r < 32 && ror32(v, (32 - r) & 31) > 255) r += 2;
  return r === rot ? `#${v | 0}` : `#${imm8}, #${rot}`;
};
const shImm = (t: number, n: number) => (t === 0 && n === 0 ? "" : t === 3 && n === 0 ? ", rrx" : `, ${SH[t]} #${n || 32}`);
// Load/store address: [rn, #±imm]{!} or post-indexed [rn], #±imm; off is "#imm"/"reg…" text, neg = subtract.
const addr = (rn: number, P: number, W: number, off: string, neg: boolean, zero: boolean) =>
  P ? (zero && !neg && !W ? `[${RN[rn]}]` : `[${RN[rn]}, ${off.replace(/^#?/, (m) => m + (neg ? "-" : ""))}]${W ? "!" : ""}`)
    : `[${RN[rn]}], ${off.replace(/^#?/, (m) => m + (neg ? "-" : ""))}`;

function a32(w: number, pc: bigint): string {
  const c = w >>> 28, cs = COND[c], rd = RN[bits(w, 15, 12)], rn = RN[bits(w, 19, 16)], rm = RN[w & 15], rs = RN[bits(w, 11, 8)];
  const S = (w >> 20) & 1, op1 = bits(w, 27, 25);
  if (c === 15) {
    if (w >>> 25 === 0x7d) return `blx ${tgt(pc, 8 + (sext(w & 0xffffff, 24) << 2) + (((w >> 24) & 1) << 1))}`;
    if (w === 0xf57ff01f) return "clrex";
    if (w >>> 8 === 0xf57ff0) {
      const k = bits(w, 7, 4), o = w & 15, n = { 4: "dsb", 5: "dmb", 6: "isb" }[k];
      if (n) return `${n} ${BARRIER[o] ?? "#" + o}`;
    }
    if (((w & 0xff30f000) >>> 0) === 0xf510f000) { const i = w & 0xfff; return `${(w >> 22) & 1 ? "pld" : "pldw"} ${addr(bits(w, 19, 16), 1, 0, "#" + i, !((w >> 23) & 1), i === 0)}`; }
    if (((w & 0xfffffdff) >>> 0) === 0xf1010000) return `setend ${(w >> 9) & 1 ? "be" : "le"}`;
    return "";
  }
  if (op1 === 0 || (op1 === 1 && (w & 0x01900000) === 0x01000000)) {
    // multiply, sync, extra loads, misc, move-immediate
    if (op1 === 0 && (w & 0x0f0000f0) === 0x00000090) {
      const o = bits(w, 23, 21), s = S ? "s" : "";
      if (o === 0) return `mul${s}${cs} ${rn}, ${rm}, ${rs}`;
      if (o === 1) return `mla${s}${cs} ${rn}, ${rm}, ${rs}, ${rd}`;
      if (o === 2 && !S) return `umaal${cs} ${rd}, ${rn}, ${rm}, ${rs}`;
      if (o === 3 && !S) return `mls${cs} ${rn}, ${rm}, ${rs}, ${rd}`;
      if (o >= 4) return `${split("umull umlal smull smlal")[o - 4]}${s}${cs} ${rd}, ${rn}, ${rm}, ${rs}`;
      return "";
    }
    if (op1 === 0 && (w & 0x0f0000f0) === 0x01000090) {
      if ((w & 0x0fb000f0) === 0x01000090) return `swp${(w >> 22) & 1 ? "b" : ""}${cs} ${rd}, ${rm}, [${rn}]`;
      const sz = ["", "d", "b", "h"][bits(w, 22, 21)], pair = sz === "d" ? `, ${RN[(bits(w, 15, 12) + 1) & 15]}` : "";
      if ((w & 0x0f900fff) === 0x01900f9f) return `ldrex${sz}${cs} ${rd}${pair}, [${rn}]`;
      if ((w & 0x0f900ff0) === 0x01800f90) return `strex${sz}${cs} ${rd}, ${rm}${sz === "d" ? ", " + RN[((w & 15) + 1) & 15] : ""}, [${rn}]`;
      return "";
    }
    if (op1 === 0 && (w & 0x90) === 0x90) {
      const kind = bits(w, 6, 5), P = (w >> 24) & 1, U = (w >> 23) & 1, I = (w >> 22) & 1, Wb = (w >> 21) & 1;
      const mn = S ? ["", "ldrh", "ldrsb", "ldrsh"][kind] : ["", "strh", "ldrd", "strd"][kind];
      if (!mn) return "";
      const d = mn.endsWith("d");
      const t = !P && Wb ? (d ? null : "t") : "";
      if (t === null) return "";
      const imm = (bits(w, 11, 8) << 4) | (w & 15);
      const off = I ? "#" + imm : rm;
      return `${mn}${t}${cs} ${rd}${d ? ", " + RN[(bits(w, 15, 12) + 1) & 15] : ""}, ${addr(bits(w, 19, 16), P, P ? Wb : 0, off, !U, I === 1 && imm === 0)}`;
    }
    if ((w & 0x01900000) === 0x01000000) {
      const o = bits(w, 22, 21), R = (w >> 22) & 1, mask = bits(w, 19, 16);
      const psr = R ? "SPSR_" + ["c", "x", "s", "f"].filter((_, i) => (mask >> i) & 1).reverse().join("")
        : ({ 8: "APSR_nzcvq", 4: "APSR_g", 12: "APSR_nzcvqg" } as Record<number, string>)[mask] ?? "CPSR_" + ["c", "x", "s", "f"].filter((_, i) => (mask >> i) & 1).reverse().join("");
      if (op1 === 1) {
        if (o & 1 && (w & 0xf000) !== 0xf000) return "";
        if (o === 0) return `movw${cs} ${rd}, #${hx((bits(w, 19, 16) << 12) | (w & 0xfff))}`;
        if (o === 2) return `movt${cs} ${rd}, #${hx((bits(w, 19, 16) << 12) | (w & 0xfff))}`;
        if (o === 1 && mask === 0) { const k = w & 0xff; return k < 5 ? split("nop yield wfe wfi sev")[k] + cs : (k & 0xf0) === 0xf0 ? `dbg${cs} #${k & 15}` : ""; }
        return mask ? `msr${cs} ${psr}, #${ror32(w & 0xff, bits(w, 11, 8) * 2)}` : "";
      }
      if ((w & 0x0fbf0fff) === 0x010f0000) return `mrs${cs} ${rd}, ${R ? "spsr" : "apsr"}`;
      if ((w & 0x0fb0fff0) === 0x0120f000 && mask) return `msr${cs} ${psr}, ${rm}`;
      if ((w & 0x0ffffff0) === 0x012fff10) return `bx${cs} ${rm}`;
      if ((w & 0x0ffffff0) === 0x012fff30) return `blx${cs} ${rm}`;
      if ((w & 0x0ffffff0) === 0x012fff20) return `bxj${cs} ${rm}`;
      if ((w & 0x0fff0ff0) === 0x016f0f10) return `clz${cs} ${rd}, ${rm}`;
      if (((w & 0xfff000f0) >>> 0) === 0xe1200070) return `bkpt #${(bits(w, 19, 8) << 4) | (w & 15)}`;
      if ((w & 0x0f900090) === 0x01000080) { // signed halfword multiplies
        const x = (w >> 5) & 1 ? "t" : "b", y = (w >> 6) & 1 ? "t" : "b";
        if (o === 0) return `smla${x}${y}${cs} ${rn}, ${rm}, ${rs}, ${rd}`;
        if (o === 1) return x === "b" ? `smlaw${y}${cs} ${rn}, ${rm}, ${rs}, ${rd}` : `smulw${y}${cs} ${rn}, ${rm}, ${rs}`;
        return o === 2 ? `smlal${x}${y}${cs} ${rd}, ${rn}, ${rm}, ${rs}` : `smul${x}${y}${cs} ${rn}, ${rm}, ${rs}`;
      }
      if ((w & 0x0f900ff0) === 0x01000050) return `${split("qadd qsub qdadd qdsub")[o]}${cs} ${rd}, ${rm}, ${rn}`;
      return "";
    }
  }
  if (op1 <= 1) {
    // data processing: imm (op1 = 1) or register / register-shifted register
    const o = bits(w, 24, 21), s = S && (o < 8 || o > 11) ? "s" : "";
    if (op1 === 0 && (w & 0x90) === 0x90) return "";
    let op2: string, shifted = "";
    if (op1) op2 = modImm(w);
    else if ((w >> 4) & 1) op2 = `${rm}, ${(shifted = SH[bits(w, 6, 5)])} ${rs}`;
    else { const t = bits(w, 6, 5), n = bits(w, 11, 7); op2 = rm + shImm(t, n); if (op2 !== rm) shifted = t === 3 && n === 0 ? "rrx" : SH[t]; }
    if (o >= 8 && o <= 11) return `${DP[o]}${cs} ${rn}, ${op2}`;
    if (o === 13 && shifted) return `${shifted}${s}${cs} ${rd}, ${op2.replace(/, (lsl|lsr|asr|ror|rrx) ?/, ", ").replace(/, $/, "")}`; // UAL: mov r0, r1, lsl #2 → lsl r0, r1, #2
    return o === 13 || o === 15 ? `${DP[o]}${s}${cs} ${rd}, ${op2}` : `${DP[o]}${s}${cs} ${rd}, ${rn}, ${op2}`;
  }
  if (op1 === 3 && (w >> 4) & 1) {
    // media
    if (((w & 0xfff000f0) >>> 0) === 0xe7f000f0) return `udf #${(bits(w, 19, 8) << 4) | (w & 15)}`;
    if ((w & 0x0fa00070) === 0x07a00050) return `${(w >> 22) & 1 ? "ubfx" : "sbfx"}${cs} ${rd}, ${rm}, #${bits(w, 11, 7)}, #${bits(w, 20, 16) + 1}`;
    if ((w & 0x0fe00070) === 0x07c00010) {
      const lsb = bits(w, 11, 7), wd = bits(w, 20, 16) - lsb + 1;
      return (w & 15) === 15 ? `bfc${cs} ${rd}, #${lsb}, #${wd}` : `bfi${cs} ${rd}, ${rm}, #${lsb}, #${wd}`;
    }
    if ((w & 0x0fd0f0f0) === 0x0710f010) return `${(w >> 21) & 1 ? "udiv" : "sdiv"}${cs} ${rn}, ${rm}, ${rs}`;
    const rv: Record<number, string> = { 0x06bf0f30: "rev", 0x06bf0fb0: "rev16", 0x06ff0fb0: "revsh", 0x06ff0f30: "rbit" };
    if (rv[w & 0x0fff0ff0]) return `${rv[w & 0x0fff0ff0]}${cs} ${rd}, ${rm}`;
    if ((w & 0x0f8000f0) === 0x06800070) {
      const base = ["sxtb16", "", "sxtb", "sxth", "uxtb16", "", "uxtb", "uxth"][bits(w, 22, 20)], rot = bits(w, 11, 10) * 8;
      if (!base) return "";
      const r = rot ? `, ror #${rot}` : "";
      return bits(w, 19, 16) === 15 ? `${base}${cs} ${rd}, ${rm}${r}` : `${base.slice(0, 3)}a${base.slice(3)}${cs} ${rd}, ${rn}, ${rm}${r}`;
    }
    return "";
  }
  if (op1 === 2 || op1 === 3) {
    // LDR/STR word & byte
    const P = (w >> 24) & 1, U = (w >> 23) & 1, Bt = (w >> 22) & 1, Wb = (w >> 21) & 1, L = S;
    if ((w & 0x0fff0fff) === 0x049d0004) return `pop${cs} {${rd}}`;
    if ((w & 0x0fff0fff) === 0x052d0004) return `push${cs} {${rd}}`;
    const mn = `${L ? "ldr" : "str"}${Bt ? "b" : ""}${!P && Wb ? "t" : ""}${cs}`;
    const imm = w & 0xfff;
    const off = op1 === 2 ? "#" + imm : rm + shImm(bits(w, 6, 5), bits(w, 11, 7));
    return `${mn} ${rd}, ${addr(bits(w, 19, 16), P, P ? Wb : 0, off, !U, op1 === 2 && imm === 0)}`;
  }
  if (op1 === 4) {
    const P = (w >> 24) & 1, U = (w >> 23) & 1, Wb = (w >> 21) & 1, mode = ["da", "", "db", "ib"][P * 2 + U], list = rlist(w & 0xffff);
    if (bits(w, 19, 16) === 13 && Wb && !((w >> 22) & 1) && (S ? mode === "" : mode === "db") && (w & 0xffff & ((w & 0xffff) - 1)))
      return `${S ? "pop" : "push"}${cs} ${list}`;
    return `${S ? "ldm" : "stm"}${mode}${cs} ${rn}${Wb ? "!" : ""}, ${list}${(w >> 22) & 1 ? " ^" : ""}`;
  }
  if (op1 === 5) return `b${(w >> 24) & 1 ? "l" : ""}${cs} ${tgt(pc, 8 + (sext(w & 0xffffff, 24) << 2))}`;
  if (op1 === 7 && (w >> 24) & 1) return `svc${cs} #${hx(w & 0xffffff)}`;
  if (op1 === 7 && (w & 0x10) && bits(w, 11, 9) !== 5) // MRC/MCR (p10/p11 are VFP: not decoded)
    return `${(w >> 20) & 1 ? "mrc" : "mcr"}${cs} p${bits(w, 11, 8)}, ${hx(bits(w, 23, 21))}, ${rd === "pc" && (w >> 20) & 1 ? "apsr_nzcv" : rd}, c${bits(w, 19, 16)}, c${w & 15}, ${hx(bits(w, 7, 5))}`.replace(/, 0x/g, ", #0x");
  return "";
}

const TALU = split("ands eors lsls lsrs asrs adcs sbcs rors tst rsbs cmp cmn orrs muls bics mvns");
const r = (n: number) => RN[n];
function t16(h: number, pc: bigint): string {
  const lo3 = h & 7, mid3 = (h >> 3) & 7, imm8 = h & 0xff, r8 = (h >> 8) & 7;
  switch (h >> 12) {
    case 0: case 1: {
      const o = (h >> 11) & 3, imm5 = (h >> 6) & 31;
      if (o < 3) return o === 0 && imm5 === 0 ? `movs ${r(lo3)}, ${r(mid3)}` : `${split("lsls lsrs asrs")[o]} ${r(lo3)}, ${r(mid3)}, #${imm5 || 32}`;
      const k = (h >> 9) & 3, x = (h >> 6) & 7;
      return `${k & 1 ? "subs" : "adds"} ${r(lo3)}, ${r(mid3)}, ${k & 2 ? "#" + x : r(x)}`;
    }
    case 2: case 3: return `${split("movs cmp adds subs")[(h >> 11) & 3]} ${r(r8)}, #${imm8}`;
    case 4:
      if ((h >> 10) === 0x10) {
        const o = (h >> 6) & 15, m = TALU[o];
        return o === 9 ? `${m} ${r(lo3)}, ${r(mid3)}, #0` : o === 13 ? `${m} ${r(lo3)}, ${r(mid3)}, ${r(lo3)}` : `${m} ${r(lo3)}, ${r(mid3)}`;
      }
      if ((h >> 10) === 0x11) {
        const o = (h >> 8) & 3, dn = (((h >> 7) & 1) << 3) | lo3, m = (h >> 3) & 15;
        if (o === 3) return `${(h >> 7) & 1 ? "blx" : "bx"} ${r(m)}`;
        if (o === 0 && m === 13) return `add ${r(dn)}, sp, ${r(dn)}`;
        return `${split("add cmp mov")[o]} ${r(dn)}, ${r(m)}`;
      }
      return `ldr ${r(r8)}, [pc, #${imm8 * 4}]`;
    case 5: return `${split("str strh strb ldrsb ldr ldrh ldrb ldrsh")[(h >> 9) & 7]} ${r(lo3)}, [${r(mid3)}, ${r((h >> 6) & 7)}]`;
    case 6: case 7: case 8: {
      const half = h >> 12 === 8, Bt = !half && (h >> 12) & 1, imm = ((h >> 6) & 31) * (half ? 2 : Bt ? 1 : 4);
      const mn = ((h >> 11) & 1 ? "ldr" : "str") + (half ? "h" : Bt ? "b" : "");
      return `${mn} ${r(lo3)}, [${r(mid3)}${imm ? ", #" + imm : ""}]`;
    }
    case 9: return `${(h >> 11) & 1 ? "ldr" : "str"} ${r(r8)}, [sp${imm8 ? ", #" + imm8 * 4 : ""}]`;
    case 10: return (h >> 11) & 1 ? `add ${r(r8)}, sp, #${imm8 * 4}` : `adr ${r(r8)}, #${imm8 * 4}`;
    case 11: {
      if ((h & 0xff00) === 0xb000) return `${(h >> 7) & 1 ? "sub" : "add"} sp, #${(h & 0x7f) * 4}`;
      if ((h & 0xf500) === 0xb100) return `${(h >> 11) & 1 ? "cbnz" : "cbz"} ${r(lo3)}, ${tgt(pc, 4 + ((((h >> 9) & 1) << 6) | (((h >> 3) & 31) << 1)))}`;
      if ((h & 0xff00) === 0xb200) return `${split("sxth sxtb uxth uxtb")[(h >> 6) & 3]} ${r(lo3)}, ${r(mid3)}`;
      if ((h & 0xfe00) === 0xb400) return `push ${rlist(imm8 | (((h >> 8) & 1) << 14))}`;
      if ((h & 0xfe00) === 0xbc00) return `pop ${rlist(imm8 | (((h >> 8) & 1) << 15))}`;
      if ((h & 0xfff7) === 0xb650) return `setend ${(h >> 3) & 1 ? "be" : "le"}`;
      if ((h & 0xffe8) === 0xb660 && (h & 7)) return `cps${(h >> 4) & 1 ? "id" : "ie"} ${["a", "i", "f"].filter((_, i) => (h >> (2 - i)) & 1).join("")}`;
      if ((h & 0xff00) === 0xba00 && ((h >> 6) & 3) !== 2) return `${split("rev rev16 - revsh")[(h >> 6) & 3]} ${r(lo3)}, ${r(mid3)}`;
      if ((h & 0xff00) === 0xbe00) return `bkpt #${hx(imm8)}`;
      if ((h & 0xff00) === 0xbf00) {
        const fc = (h >> 4) & 15, mask = h & 15;
        if (!mask) return split("nop yield wfe wfi sev")[fc] ?? "";
        if (fc === 15) return "";
        let suf = "";
        for (let i = 3; mask & ((1 << i) - 1); i--) suf += ((mask >> i) & 1) === (fc & 1) ? "t" : "e";
        return `it${suf} ${COND[fc] || "al"}`;
      }
      return "";
    }
    case 12: {
      const L = (h >> 11) & 1, wb = !L || !((imm8 >> r8) & 1);
      return imm8 ? `${L ? "ldm" : "stm"} ${r(r8)}${wb ? "!" : ""}, ${rlist(imm8)}` : "";
    }
    case 13: {
      const c = (h >> 8) & 15;
      return c === 14 ? `udf #${imm8}` : c === 15 ? `svc #${imm8}` : `b${COND[c]} ${tgt(pc, 4 + (sext(imm8, 8) << 1))}`;
    }
    case 14: return h & 0x800 ? "" : `b ${tgt(pc, 4 + (sext(h & 0x7ff, 11) << 1))}`;
  }
  return "";
}
// Thumb-2: only BL/BLX/B.W/Bcc.W and PUSH.W/POP.W; other 32-bit encodings print as .inst.w.
function t32(h1: number, h2: number, pc: bigint): string {
  if (h1 === 0xe92d && !(h2 & 0xa000)) return `push.w ${rlist(h2)}`;
  if (h1 === 0xe8bd && !(h2 & 0x2000)) return `pop.w ${rlist(h2)}`;
  if ((h1 & 0xf800) !== 0xf000 || !(h2 & 0x8000)) return "";
  const S = (h1 >> 10) & 1, J1 = (h2 >> 13) & 1, J2 = (h2 >> 11) & 1, imm11 = h2 & 0x7ff;
  if (h2 & 0x1000 || (h2 & 0xd000) === 0xc000) {
    const off = sext((S << 24) | ((1 ^ J1 ^ S) << 23) | ((1 ^ J2 ^ S) << 22) | ((h1 & 0x3ff) << 12) | (imm11 << 1), 25);
    if ((h2 & 0xd000) === 0xd000) return `bl ${tgt(pc, 4 + off)}`;
    if ((h2 & 0xd000) === 0xc000) return h2 & 1 ? "" : `blx ${tgt(pc & ~3n, 4 + off)}`;
    return `b.w ${tgt(pc, 4 + off)}`;
  }
  const c = (h1 >> 6) & 15;
  if ((h2 & 0xd000) !== 0x8000 || c >= 14) return "";
  return `b${COND[c]}.w ${tgt(pc, 4 + sext((S << 20) | (J2 << 19) | (J1 << 18) | ((h1 & 0x3f) << 12) | (imm11 << 1), 21))}`;
}

const runArm = (b: Uint8Array, thumb: boolean, big: boolean, start: bigint) => {
  const out: string[] = [];
  const half = (p: number) => (big ? (b[p] << 8) | b[p + 1] : b[p] | (b[p + 1] << 8));
  const emit = (p: number, n: number, t: string) => out.push(row(start + BigInt(p), b.subarray(p, p + n), t, 11));
  let p = 0;
  if (!thumb)
    for (; p + 4 <= b.length; p += 4) {
      const w = (big ? (half(p) << 16) | half(p + 2) : half(p) | (half(p + 2) << 16)) >>> 0;
      emit(p, 4, a32(w, start + BigInt(p)) || `.word 0x${w.toString(16).padStart(8, "0")}`);
    }
  else
    while (p + 2 <= b.length) {
      const h = half(p), pc = start + BigInt(p);
      if (h >> 11 >= 0x1d) {
        if (p + 4 > b.length) break;
        const h2w = half(p + 2);
        emit(p, 4, t32(h, h2w, pc) || `.inst.w 0x${(((h << 16) | h2w) >>> 0).toString(16)}`);
        p += 4;
      } else (emit(p, 2, t16(h, pc) || `.short 0x${h.toString(16).padStart(4, "0")}`), (p += 2));
    }
  if (thumb && p + 2 <= b.length) (emit(p, 2, `.short 0x${half(p).toString(16).padStart(4, "0")}`), (p += 2));
  for (; p < b.length; p++) emit(p, 1, `.byte 0x${h2(b[p])}`);
  return out.join("\n");
};

const L = (...rows: string[]) => rows.join("\n");
const hexIn = { name: "hex", label: "Hex bytes", kind: "long" as const, hint: "Machine code as hex, e.g. 55 48 89 e5" };
const addrIn = { name: "address", label: "Start address (hex)", value: "0" };

export const tools: Tool[] = [
  tool({
    id: "disassemble-x86", name: "Disassemble x86", group: "dev",
    summary: "Turn x86 / x86-64 machine code (hex) into Intel-syntax assembly.",
    in: [hexIn, { name: "mode", label: "Mode", kind: "choice", options: ["64-bit", "32-bit", "16-bit"], value: "64-bit" }, addrIn],
    run: (i) => x86(parseHex(i.hex), parseInt(String(i.mode ?? "64")) || 64, parseAddr(i.address)),
    tests: [
      [{ hex: "55 48 89 e5 48 83 ec 10 89 7d fc 8b 45 fc 0f af c0 48 8d 05 10 00 00 00 c9 c3", mode: "64-bit" }, L(
        "0000000000000000 55                              PUSH RBP",
        "0000000000000001 4889E5                          MOV RBP,RSP",
        "0000000000000004 4883EC10                        SUB RSP,0000000000000010",
        "0000000000000008 897DFC                          MOV DWORD PTR [RBP-04],EDI",
        "000000000000000B 8B45FC                          MOV EAX,DWORD PTR [RBP-04]",
        "000000000000000E 0FAFC0                          IMUL EAX,EAX",
        "0000000000000011 488D0510000000                  LEA RAX,[0000000000000028]",
        "0000000000000018 C9                              LEAVE",
        "0000000000000019 C3                              RET")],
      [{ hex: "8b448b10 e800000000 75fe 64a130000000 f00fb10a", mode: "32-bit", address: "0x401000" }, L(
        "00401000 8B448B10                        MOV EAX,DWORD PTR [EBX+ECX*4+10]",
        "00401004 E800000000                      CALL 00401009",
        "00401009 75FE                            JNE 00401009",
        "0040100B 64A130000000                    MOV EAX,DWORD PTR FS:[00000030]",
        "00401011 F00FB10A                        LOCK CMPXCHG DWORD PTR [EDX],ECX")],
      // rep prefix, movabs imm64, unknown byte (VEX), truncated REX at the end
      [{ hex: "f3 48 ab 48 b8 ef cd ab 89 67 45 23 01 c4 0f 05 48", mode: "64-bit" }, L(
        "0000000000000000 F348AB                          REP  STOS QWORD PTR [RDI],RAX",
        "0000000000000003 48B8EFCDAB8967452301            MOV RAX,0123456789ABCDEF",
        "000000000000000D C40F0548                        VPERMIL2PS YMM8,YMM15,YMMWORD PTR [R8],YMM0,00")],
      [{ hex: "f2 0f 10 44 24 08 66 0f ef c0 dd 45 f8 d9 c9 0f 1f 44 00 00 0f 94 c0", mode: "64-bit" }, L(
        "0000000000000000 F20F10442408                    MOVSD XMM0,MMWORD PTR [RSP+08]",
        "0000000000000006 660FEFC0                        PXOR XMM0,XMM0",
        "000000000000000A DD45F8                          FLD QWORD PTR [RBP-08]",
        "000000000000000D D9C9                            FXCH ST(1)",
        "000000000000000F 0F1F440000                      NOP DWORD PTR [RAX+RAX+00]",
        "0000000000000014 0F94C0                          SETE AL")],
      [{ hex: "b8 01 00 cd 21 8b 46 fe eb fe", mode: "16-bit", address: "100" }, L(
        "0000:0100 B80100                          MOV AX,0001",
        "0000:0103 CD21                            INT 21",
        "0000:0105 8B46FE                          MOV AX,WORD PTR [BP-02]",
        "0000:0108 EBFE                            JMP 0108")],
    ],
  }),
  tool({
    id: "disassemble-arm", name: "Disassemble ARM", group: "dev",
    summary: "Turn 32-bit ARM (A32) or Thumb machine code (hex) into assembly.",
    in: [hexIn, { name: "mode", label: "Instruction set", kind: "choice", options: ["ARM", "Thumb"], value: "ARM" },
      { name: "endian", label: "Byte order", kind: "choice", options: ["little", "big"], value: "little" }, addrIn],
    run: (i) => runArm(parseHex(i.hex), String(i.mode ?? "ARM") === "Thumb", String(i.endian ?? "little") === "big", parseAddr(i.address)),
    tests: [
      [{ hex: "10402de9 0040a0e1 040091e5 400000eb 000050e3 0100a003 8211a0e1 1080bde8 1eff2fe1" }, L(
        "00000000  10 40 2d e9  push {r4, lr}",
        "00000004  00 40 a0 e1  mov r4, r0",
        "00000008  04 00 91 e5  ldr r0, [r1, #4]",
        "0000000c  40 00 00 eb  bl 0x114",
        "00000010  00 00 50 e3  cmp r0, #0",
        "00000014  01 00 a0 03  moveq r0, #1",
        "00000018  82 11 a0 e1  lsl r1, r2, #3",
        "0000001c  10 80 bd e8  pop {r4, pc}",
        "00000020  1e ff 2f e1  bx lr")],
      [{ hex: "920381e0 913220e0 d82060e1 f210d2e0 340201e3 cd0b4ae3 0100901f 00000fe1 121f6fe1 0e0030e9 910f82e1 053184e7 520381e0" }, L(
        "00000000  92 03 81 e0  umull r0, r1, r2, r3",
        "00000004  91 32 20 e0  mla r0, r1, r2, r3",
        "00000008  d8 20 60 e1  ldrd r2, r3, [r0, #-8]!",
        "0000000c  f2 10 d2 e0  ldrsh r1, [r2], #2",
        "00000010  34 02 01 e3  movw r0, #0x1234",
        "00000014  cd 0b 4a e3  movt r0, #0xabcd",
        "00000018  01 00 90 1f  svcne #0x900001",
        "0000001c  00 00 0f e1  mrs r0, apsr",
        "00000020  12 1f 6f e1  clz r1, r2",
        "00000024  0e 00 30 e9  ldmdb r0!, {r1, r2, r3}",
        "00000028  91 0f 82 e1  strex r0, r1, [r2]",
        "0000002c  05 31 84 e7  str r3, [r4, r5, lsl #2]",
        "00000030  52 03 81 e0  add r0, r1, r2, asr r3")],
      [{ hex: "80b5 0120 8818 029b 00f020f8 00b1 00bf 80bd 7047", mode: "Thumb" }, L(
        "00000000  80 b5        push {r7, lr}",
        "00000002  01 20        movs r0, #1",
        "00000004  88 18        adds r0, r1, r2",
        "00000006  02 9b        ldr r3, [sp, #8]",
        "00000008  00 f0 20 f8  bl 0x4c",
        "0000000c  00 b1        cbz r0, 0x10",
        "0000000e  00 bf        nop",
        "00000010  80 bd        pop {r7, pc}",
        "00000012  70 47        bx lr")],
      // big-endian, unknown word, trailing partial bytes
      [{ hex: "e92d4010 eb000040 ffffffff e1 2f", endian: "big", address: "0x8000" }, L(
        "00008000  e9 2d 40 10  push {r4, lr}",
        "00008004  eb 00 00 40  bl 0x810c",
        "00008008  ff ff ff ff  .word 0xffffffff",
        "0000800c  e1           .byte 0xe1",
        "0000800d  2f           .byte 0x2f")],
      // Thumb: hints, IT, a lone first half of a 32-bit instruction
      [{ hex: "00bf 30bf 18bf 00f0", mode: "Thumb" }, L(
        "00000000  00 bf        nop",
        "00000002  30 bf        wfi",
        "00000004  18 bf        it ne",
        "00000006  00 f0        .short 0xf000")],
    ],
  }),
];
