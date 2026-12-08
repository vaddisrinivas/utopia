import { tool, type Tool } from "./kit";

// Own table-driven disassemblers: x86 (16/32/64-bit, Intel syntax) and ARM (A32 + Thumb-16, BL/B.W from Thumb-2).
// Immediates print as unsigned hex unless sign-extended (then signed). Jump/branch targets print as absolute addresses.

const hx = (n: number | bigint) => "0x" + n.toString(16);
const shx = (n: number) => (n < 0 ? "-" + hx(-n) : hx(n));
const h2 = (n: number) => n.toString(16).padStart(2, "0");
const parseHex = (s: string) => {
  const t = String(s ?? "").replace(/0x/gi, "").replace(/[\s,;:]/g, "");
  if (/[^0-9a-f]/i.test(t)) throw new Error("Input must be hex bytes, e.g. 55 48 89 e5");
  if (t.length % 2) throw new Error("Odd number of hex digits");
  return Uint8Array.from({ length: t.length / 2 }, (_, i) => parseInt(t.slice(i * 2, i * 2 + 2), 16));
};
const parseAddr = (s: unknown) => {
  const t = String(s ?? "").trim().replace(/^0x/i, "") || "0";
  if (!/^[0-9a-f]+$/i.test(t)) throw new Error("Start address must be hex, e.g. 0x401000");
  return BigInt("0x" + t);
};
const row = (addr: bigint, b: Uint8Array, text: string, w: number) =>
  `${addr.toString(16).padStart(8, "0")}  ${Array.from(b, h2).join(" ").padEnd(w)}  ${text}`;
class Bad extends Error {}
const bad = () => { throw new Bad(); };

// ---------------------------------------------------------------- x86

const split = (s: string) => s.split(" ");
const R8 = split("al cl dl bl ah ch dh bh"), R8X = split("al cl dl bl spl bpl sil dil r8b r9b r10b r11b r12b r13b r14b r15b");
const R16 = split("ax cx dx bx sp bp si di r8w r9w r10w r11w r12w r13w r14w r15w");
const R32 = split("eax ecx edx ebx esp ebp esi edi r8d r9d r10d r11d r12d r13d r14d r15d");
const R64 = split("rax rcx rdx rbx rsp rbp rsi rdi r8 r9 r10 r11 r12 r13 r14 r15");
const SEG = split("es cs ss ds fs gs");
const SEGP: Record<number, string> = { 0x26: "es", 0x2e: "cs", 0x36: "ss", 0x3e: "ds", 0x64: "fs", 0x65: "gs" };
const CC = split("o no b ae e ne be a s ns p np l ge le g");
const PTR: Record<number, string> = { 8: "byte", 16: "word", 32: "dword", 64: "qword", 80: "tbyte", 128: "xmmword" };
const SZ: Record<string, number> = { b: 8, w: 16, d: 32, q: 64, t: 80, x: 128 };
const MEM16 = ["bx + si", "bx + di", "bp + si", "bp + di", "si", "di", "bp", "bx"];
// Size-dependent mnemonics (index: 16/32/64-bit operand size); plain string ops just get w/d/q.
const VAR: Record<string, string[]> = {
  cwde: split("cbw cwde cdqe"), cdq: split("cwd cdq cqo"), iret: split("iret iretd iretq"), pushf: split("pushf pushfd pushfq"),
  popf: split("popf popfd popfq"), pusha: split("pusha pushad"), popa: split("popa popad"), ins: split("insw insd"), outs: split("outsw outsd"), jcxz: split("jcxz jecxz jrcxz"),
};

// Spec: "mnemonic Op,Op" — Op = <kind><size>, kinds: E modrm r/m · G modrm reg · M memory only · I imm (s = sign-extended byte)
// J rel · Z reg in opcode · A accumulator · O moffs · S seg reg · V/W/U xmm · P/Q mmx · C/D cr/dr · R gpr from r/m · X far ptr.
// Sizes: b w d q t x, v = operand size, z = 16/32, y = 32/64 (REX.W), k = operand size for regs else word.
// Lowercase operands are literal. Mnemonic flags: * invalid in 64-bit · @ defaults to 64-bit · ^ forced 64-bit · ~ size variant.
// "%Gx" = opcode extension group (by ModRM.reg; 16-entry groups use [8 + reg] when mod = 3).
const OP1: string[] = Array(256).fill("");
split("add or adc sbb and sub xor cmp").forEach((m, i) =>
  split("Eb,Gb Ev,Gv Gb,Eb Gv,Ev Ab,Ib Av,Iz").forEach((o, j) => (OP1[i * 8 + j] = `${m} ${o}`)));
for (let i = 0; i < 8; i++) {
  OP1[0x40 + i] = "inc* Zv"; OP1[0x48 + i] = "dec* Zv"; OP1[0x50 + i] = "push@ Zv"; OP1[0x58 + i] = "pop@ Zv";
  OP1[0x90 + i] = "xchg Av,Zv"; OP1[0xb0 + i] = "mov Zb,Ib"; OP1[0xb8 + i] = "mov Zv,Iv";
}
CC.forEach((c, i) => (OP1[0x70 + i] = `j${c} Jb`));
Object.assign(OP1, {
  0x06: "push* es", 0x07: "pop* es", 0x0e: "push* cs", 0x16: "push* ss", 0x17: "pop* ss", 0x1e: "push* ds", 0x1f: "pop* ds",
  0x27: "daa*", 0x2f: "das*", 0x37: "aaa*", 0x3f: "aas*", 0x60: "pusha~*", 0x61: "popa~*", 0x62: "bound* Gv,Mv",
  0x68: "push@ Iz", 0x69: "imul Gv,Ev,Iz", 0x6a: "push@ Is", 0x6b: "imul Gv,Ev,Is", 0x6c: "insb", 0x6d: "ins~", 0x6e: "outsb", 0x6f: "outs~",
  0x80: "%G1 Eb,Ib", 0x81: "%G1 Ev,Iz", 0x82: "%G1* Eb,Ib", 0x83: "%G1 Ev,Is", 0x84: "test Eb,Gb", 0x85: "test Ev,Gv",
  0x86: "xchg Eb,Gb", 0x87: "xchg Ev,Gv", 0x88: "mov Eb,Gb", 0x89: "mov Ev,Gv", 0x8a: "mov Gb,Eb", 0x8b: "mov Gv,Ev",
  0x8c: "mov Ek,Sw", 0x8d: "lea Gv,M", 0x8e: "mov Sw,Ew", 0x8f: "%G1A", 0x90: "nop",
  0x98: "cwde~", 0x99: "cdq~", 0x9a: "lcall* Xp", 0x9b: "wait", 0x9c: "pushf~@", 0x9d: "popf~@", 0x9e: "sahf", 0x9f: "lahf",
  0xa0: "mov Ab,Ob", 0xa1: "mov Av,Ov", 0xa2: "mov Ob,Ab", 0xa3: "mov Ov,Av", 0xa4: "movsb", 0xa5: "movs~", 0xa6: "cmpsb", 0xa7: "cmps~",
  0xa8: "test Ab,Ib", 0xa9: "test Av,Iz", 0xaa: "stosb", 0xab: "stos~", 0xac: "lodsb", 0xad: "lods~", 0xae: "scasb", 0xaf: "scas~",
  0xc0: "%G2 Eb,Ib", 0xc1: "%G2 Ev,Ib", 0xc2: "ret^ Iw", 0xc3: "ret^", 0xc4: "les* Gz,M", 0xc5: "lds* Gz,M", 0xc6: "%G11 Eb,Ib", 0xc7: "%G11 Ev,Iz",
  0xc8: "enter Iw,Ib", 0xc9: "leave@", 0xca: "retf Iw", 0xcb: "retf", 0xcc: "int3", 0xcd: "int Ib", 0xce: "into*", 0xcf: "iret~",
  0xd0: "%G2 Eb", 0xd1: "%G2 Ev", 0xd2: "%G2 Eb,cl", 0xd3: "%G2 Ev,cl", 0xd4: "aam* Ib", 0xd5: "aad* Ib", 0xd7: "xlatb",
  0xe0: "loopne Jb", 0xe1: "loope Jb", 0xe2: "loop Jb", 0xe3: "jcxz~ Jb", 0xe4: "in Ab,Ib", 0xe5: "in Az,Ib", 0xe6: "out Ib,Ab", 0xe7: "out Ib,Az",
  0xe8: "call^ Jz", 0xe9: "jmp^ Jz", 0xea: "ljmp* Xp", 0xeb: "jmp Jb", 0xec: "in al,dx", 0xed: "in Az,dx", 0xee: "out dx,al", 0xef: "out dx,Az",
  0xf1: "int1", 0xf4: "hlt", 0xf5: "cmc", 0xf6: "%G3b", 0xf7: "%G3v", 0xf8: "clc", 0xf9: "stc", 0xfa: "cli", 0xfb: "sti", 0xfc: "cld", 0xfd: "std",
  0xfe: "%G4", 0xff: "%G5",
});

// Two-byte (0F xx). Arrays pick by mandatory prefix: [none, 66, F3, F2].
const OP2: Record<number, string | string[]> = {
  0x00: "%G6", 0x01: "%G7", 0x02: "lar Gv,Ew", 0x03: "lsl Gv,Ew", 0x05: "syscall", 0x06: "clts", 0x07: "sysret", 0x08: "invd", 0x09: "wbinvd",
  0x0b: "ud2", 0x0d: "%GP", 0x18: "%G16", 0x1f: "nop Ev", 0x20: "mov Rm,Cd", 0x21: "mov Rm,Dd", 0x22: "mov Cd,Rm", 0x23: "mov Dd,Rm",
  0x30: "wrmsr", 0x31: "rdtsc", 0x32: "rdmsr", 0x33: "rdpmc", 0x34: "sysenter", 0x35: "sysexit", 0x77: "emms",
  0xa0: "push@ fs", 0xa1: "pop@ fs", 0xa2: "cpuid", 0xaa: "rsm", 0x37: "getsec", 0xb2: "lss Gv,M", 0xb4: "lfs Gv,M", 0xb5: "lgs Gv,M", 0xa3: "bt Ev,Gv", 0xa4: "shld Ev,Gv,Ib", 0xa5: "shld Ev,Gv,cl", 0xa8: "push@ gs", 0xa9: "pop@ gs",
  0xab: "bts Ev,Gv", 0xac: "shrd Ev,Gv,Ib", 0xad: "shrd Ev,Gv,cl", 0xae: "%G15", 0xaf: "imul Gv,Ev", 0xb0: "cmpxchg Eb,Gb", 0xb1: "cmpxchg Ev,Gv",
  0xb3: "btr Ev,Gv", 0xb6: "movzx Gv,Eb", 0xb7: "movzx Gv,Ew", 0xb8: ["", "", "popcnt Gv,Ev"], 0xb9: "ud1 Gv,Ev", 0xba: "%G8", 0xbb: "btc Ev,Gv",
  0xbc: ["bsf Gv,Ev", "bsf Gv,Ev", "tzcnt Gv,Ev", "bsf Gv,Ev"], 0xbd: ["bsr Gv,Ev", "bsr Gv,Ev", "lzcnt Gv,Ev", "bsr Gv,Ev"],
  0xbe: "movsx Gv,Eb", 0xbf: "movsx Gv,Ew", 0xc0: "xadd Eb,Gb", 0xc1: "xadd Ev,Gv", 0xc3: "movnti My,Gy", 0xc7: "%G9",
  // SSE / SSE2 basics
  0x10: ["movups Vx,Wx", "movupd Vx,Wx", "movss Vx,Wd", "movsd Vx,Wq"], 0x11: ["movups Wx,Vx", "movupd Wx,Vx", "movss Wd,Vx", "movsd Wq,Vx"],
  0x12: ["movlps Vx,Mq", "movlpd Vx,Mq", "movsldup Vx,Wx", "movddup Vx,Wq"], 0x13: ["movlps Mq,Vx", "movlpd Mq,Vx"],
  0x14: ["unpcklps Vx,Wx", "unpcklpd Vx,Wx"], 0x15: ["unpckhps Vx,Wx", "unpckhpd Vx,Wx"],
  0x16: ["movhps Vx,Mq", "movhpd Vx,Mq", "movshdup Vx,Wx"], 0x17: ["movhps Mq,Vx", "movhpd Mq,Vx"],
  0x28: ["movaps Vx,Wx", "movapd Vx,Wx"], 0x29: ["movaps Wx,Vx", "movapd Wx,Vx"], 0x2b: ["movntps Mx,Vx", "movntpd Mx,Vx"],
  0x2a: ["cvtpi2ps Vx,Qq", "cvtpi2pd Vx,Qq", "cvtsi2ss Vx,Ey", "cvtsi2sd Vx,Ey"],
  0x2c: ["cvttps2pi Pq,Wq", "cvttpd2pi Pq,Wx", "cvttss2si Gy,Wd", "cvttsd2si Gy,Wq"],
  0x2d: ["cvtps2pi Pq,Wq", "cvtpd2pi Pq,Wx", "cvtss2si Gy,Wd", "cvtsd2si Gy,Wq"],
  0x2e: ["ucomiss Vx,Wd", "ucomisd Vx,Wq"], 0x2f: ["comiss Vx,Wd", "comisd Vx,Wq"], 0x50: ["movmskps Gd,Ux", "movmskpd Gd,Ux"],
  0x52: ["rsqrtps Vx,Wx", "", "rsqrtss Vx,Wd"], 0x53: ["rcpps Vx,Wx", "", "rcpss Vx,Wd"],
  0x5a: ["cvtps2pd Vx,Wq", "cvtpd2ps Vx,Wx", "cvtss2sd Vx,Wd", "cvtsd2ss Vx,Wq"], 0x5b: ["cvtdq2ps Vx,Wx", "cvtps2dq Vx,Wx", "cvttps2dq Vx,Wx"],
  0x6e: ["movd Pq,Ey", "movd Vx,Ey"], 0x7e: ["movd Ey,Pq", "movd Ey,Vx", "movq Vx,Wq"],
  0x6f: ["movq Pq,Qq", "movdqa Vx,Wx", "movdqu Vx,Wx"], 0x7f: ["movq Qq,Pq", "movdqa Wx,Vx", "movdqu Wx,Vx"],
  0x70: ["pshufw Pq,Qq,Ib", "pshufd Vx,Wx,Ib", "pshufhw Vx,Wx,Ib", "pshuflw Vx,Wx,Ib"], 0xc6: ["shufps Vx,Wx,Ib", "shufpd Vx,Wx,Ib"],
  0xd6: ["", "movq Wq,Vx"], 0xd7: ["pmovmskb Gd,Nq", "pmovmskb Gd,Ux"], 0xe7: ["movntq Mq,Pq", "movntdq Mx,Vx"],
  0x6c: ["", "punpcklqdq Vx,Wx"], 0xc4: ["pinsrw Pq,Er,Ib", "pinsrw Vx,Er,Ib"], 0xc5: ["pextrw Gd,Nq,Ib", "pextrw Gd,Ux,Ib"],
  0xc2: ["cmpps Vx,Wx,Ib", "cmppd Vx,Wx,Ib", "cmpss Vx,Wd,Ib", "cmpsd Vx,Wq,Ib"],
  0x71: ["%G12 Nq,Ib", "%G12 Ux,Ib"], 0x72: ["%G13 Nq,Ib", "%G13 Ux,Ib"], 0x73: ["%G14 Nq,Ib", "%G14 Ux,Ib"], 0x6d: ["", "punpckhqdq Vx,Wx"],
};
CC.forEach((c, i) => { OP2[0x40 + i] = `cmov${c} Gv,Ev`; OP2[0x80 + i] = `j${c}^ Jz`; OP2[0x90 + i] = `set${c} Eb`; });
for (let i = 0; i < 8; i++) OP2[0xc8 + i] = "bswap Zy";
for (let i = 0x19; i <= 0x1e; i++) OP2[i] = "nop Ev"; // hint nops
// ps / pd / ss / sd arithmetic
Object.entries({ 0x51: "sqrt", 0x58: "add", 0x59: "mul", 0x5c: "sub", 0x5d: "min", 0x5e: "div", 0x5f: "max" }).forEach(([o, m]) =>
  (OP2[+o] = [`${m}ps Vx,Wx`, `${m}pd Vx,Wx`, `${m}ss Vx,Wd`, `${m}sd Vx,Wq`]));
Object.entries({ 0x54: "and", 0x55: "andn", 0x56: "or", 0x57: "xor" }).forEach(([o, m]) => (OP2[+o] = [`${m}ps Vx,Wx`, `${m}pd Vx,Wx`]));
// MMX / SSE2 packed integer: opcode → mnemonic, mm (none) and xmm (66) forms
const PINT = "60 punpcklbw 61 punpcklwd 62 punpckldq 63 packsswb 64 pcmpgtb 65 pcmpgtw 66 pcmpgtd 67 packuswb 68 punpckhbw 69 punpckhwd 6a punpckhdq 6b packssdw 74 pcmpeqb 75 pcmpeqw 76 pcmpeqd d1 psrlw d2 psrld d3 psrlq d4 paddq d5 pmullw d8 psubusb d9 psubusw da pminub db pand dc paddusb dd paddusw de pmaxub df pandn e0 pavgb e1 psraw e2 psrad e3 pavgw e4 pmulhuw e5 pmulhw e8 psubsb e9 psubsw ea pminsw eb por ec paddsb ed paddsw ee pmaxsw ef pxor f1 psllw f2 pslld f3 psllq f4 pmuludq f5 pmaddwd f6 psadbw f8 psubb f9 psubw fa psubd fb psubq fc paddb fd paddw fe paddd";
for (let a = split(PINT), i = 0; i < a.length; i += 2) OP2[parseInt(a[i], 16)] = [`${a[i + 1]} Pq,Q${a[i] < "63" ? "d" : "q"}`, `${a[i + 1]} Vx,Wx`];

const GRP: Record<string, string[]> = {
  G1: split("add or adc sbb and sub xor cmp"), G2: split("rol ror rcl rcr shl shr shl sar"), G1A: ["pop@ Ev"], G11: ["mov"],
  G3b: ["test Eb,Ib", "test Eb,Ib", "not Eb", "neg Eb", "mul Eb", "imul Eb", "div Eb", "idiv Eb"],
  G3v: ["test Ev,Iz", "test Ev,Iz", "not Ev", "neg Ev", "mul Ev", "imul Ev", "div Ev", "idiv Ev"],
  G4: ["inc Eb", "dec Eb"], G5: ["inc Ev", "dec Ev", "call^ Ev", "lcall M", "jmp^ Ev", "ljmp M", "push@ Ev"],
  G6: ["sldt Ew", "str Ew", "lldt Ew", "ltr Ew", "verr Ew", "verw Ew"], G7: ["sgdt M", "sidt M", "lgdt M", "lidt M", "smsw Ew", "", "lmsw Ew", "invlpg Mb"],
  G8: ["", "", "", "", "bt Ev,Ib", "bts Ev,Ib", "btr Ev,Ib", "btc Ev,Ib"],
  G9: ["", "cmpxchg8b Mq", "", "", "", "", "", "", "", "", "", "", "", "", "rdrand Ev", "rdseed Ev"],
  G15: ["fxsave M", "fxrstor M", "ldmxcsr Md", "stmxcsr Md", "xsave M", "xrstor M", "xsaveopt M", "clflush Mb", "", "", "", "", "", "lfence", "mfence", "sfence"],
  G16: [...split("prefetchnta prefetcht0 prefetcht1 prefetcht2").map((m) => m + " Mb"), ...Array(12).fill("nop Ev")],
  GP: ["prefetch Mb", "prefetchw Mb"],
  G12: [...Array(10).fill(""), "psrlw", "", "psraw", "", "psllw"], G13: [...Array(10).fill(""), "psrld", "", "psrad", "", "pslld"],
  G14: [...Array(10).fill(""), "psrlq", "psrldq Ux,Ib", "", "", "psllq", "pslldq Ux,Ib"],
};
const LOCKABLE = new Set(split("add or adc sbb and sub xor not neg inc dec xchg xadd cmpxchg cmpxchg8b cmpxchg16b bts btr btc"));
const OF01: Record<number, string> = { 0xc1: "vmcall", 0xc8: "monitor", 0xc9: "mwait", 0xca: "clac", 0xcb: "stac", 0xd0: "xgetbv", 0xd1: "xsetbv", 0xf8: "swapgs", 0xf9: "rdtscp" };

// x87 (D8–DF): memory forms by [opcode][reg], register forms built per ModRM.
const farith = (p: string, s: string) => split("add mul com comp sub subr div divr").map((m) => `${p}${m} M${s}`);
const FPU_M = [
  farith("f", "d"), ["fld Md", "", "fst Md", "fstp Md", "fldenv M", "fldcw Mw", "fnstenv M", "fnstcw Mw"],
  farith("fi", "d"), ["fild Md", "fisttp Md", "fist Md", "fistp Md", "", "fld Mt", "", "fstp Mt"],
  farith("f", "q"), ["fld Mq", "fisttp Mq", "fst Mq", "fstp Mq", "frstor M", "", "fnsave M", "fnstsw Mw"],
  farith("fi", "w"), ["fild Mw", "fisttp Mw", "fist Mw", "fistp Mw", "fbld Mt", "fild Mq", "fbstp Mt", "fistp Mq"],
];
const D9E = split("fchs fabs - - ftst fxam - - fld1 fldl2t fldl2e fldpi fldlg2 fldln2 fldz - f2xm1 fyl2x fptan fpatan fxtract fprem1 fdecstp fincstp fprem fyl2xp1 fsqrt fsincos frndint fscale fsin fcos");
// Register forms by [opcode][reg]; F = st(i) from ModRM.rm.
const FPU_R: Record<number, string[]> = {
  0xd8: ["fadd st,F", "fmul st,F", "fcom F", "fcomp F", "fsub st,F", "fsubr st,F", "fdiv st,F", "fdivr st,F"],
  0xd9: ["fld F", "fxch F"], 0xda: ["fcmovb st,F", "fcmove st,F", "fcmovbe st,F", "fcmovu st,F"],
  0xdb: ["fcmovnb st,F", "fcmovne st,F", "fcmovnbe st,F", "fcmovnu st,F", "", "fucomi st,F", "fcomi st,F"],
  0xdc: ["fadd F,st", "fmul F,st", "", "", "fsubr F,st", "fsub F,st", "fdivr F,st", "fdiv F,st"],
  0xdd: ["ffree F", "", "fst F", "fstp F", "fucom F", "fucomp F"],
  0xde: ["faddp F,st", "fmulp F,st", "", "", "fsubrp F,st", "fsubp F,st", "fdivrp F,st", "fdivp F,st"],
  0xdf: ["ffreep F", "", "", "", "", "fucomip st,F", "fcomip st,F"],
};
const FPU_SP: Record<number, string> = { 0xd9d0: "fnop", 0xdae9: "fucompp", 0xdbe2: "fnclex", 0xdbe3: "fninit", 0xded9: "fcompp", 0xdfe0: "fnstsw ax" };
const fpuReg = (op: number, m: number) =>
  (FPU_SP[(op << 8) | m] ?? (op === 0xd9 && m >= 0xe0 ? D9E[m - 0xe0].replace("-", "") : FPU_R[op][(m >> 3) & 7] ?? "")).replace(/F/g, `st(${m & 7})`);

type Mode = 16 | 32 | 64;
function x86(b: Uint8Array, at: number, mode: Mode, ip: bigint): [number, string] {
  let p = at;
  const u8 = () => (p < b.length ? b[p++] : bad());
  const u16 = () => u8() | (u8() << 8);
  const i32 = () => u16() | (u16() << 16);
  const i8 = () => (u8() << 24) >> 24, i16 = () => (u16() << 16) >> 16;
  const u64 = () => { const lo = BigInt(i32() >>> 0); return lo | (BigInt(i32() >>> 0) << 32n); };

  let opsz = false, adsz = false, rep = 0, lock = false, seg = "", rex = 0;
  for (;;) {
    const c = b[p];
    if (c === 0x66) opsz = true; else if (c === 0x67) adsz = true; else if (c === 0xf2 || c === 0xf3) rep = c; else if (c === 0xf0) lock = true;
    else if (c in SEGP) seg = SEGP[c];
    else if (mode === 64 && c >= 0x40 && c <= 0x4f) { rex = c; p++; continue; } // REX counts only right before the opcode
    else break;
    rex = 0; p++;
  }
  const W = !!(rex & 8), R = (rex & 4) << 1, X = (rex & 2) << 2, B = (rex & 1) << 3;
  const asz = mode === 64 ? (adsz ? 32 : 64) : (mode === 16) !== adsz ? 16 : 32;

  let modrm = -1, mem = "";
  const getModrm = () => {
    if (modrm >= 0) return modrm;
    modrm = u8();
    const mod = modrm >> 6, rm = modrm & 7;
    if (mod === 3) return modrm;
    const parts: string[] = [];
    let disp = 0;
    if (asz === 16) {
      if (mod === 0 && rm === 6) disp = u16(); else { parts.push(MEM16[rm]); disp = mod === 1 ? i8() : mod === 2 ? i16() : 0; }
    } else {
      const regs = asz === 64 ? R64 : R32;
      if (rm === 4) {
        const sib = u8(), idx = ((sib >> 3) & 7) | X, sc = sib >> 6;
        if ((sib & 7) === 5 && mod === 0) disp = i32(); else parts.push(regs[(sib & 7) | B]);
        if (idx !== 4) parts.push((sc ? `${1 << sc}*` : "") + regs[idx]);
      } else if (rm === 5 && mod === 0) { disp = i32(); if (mode === 64) parts.push(asz === 64 ? "rip" : "eip"); }
      else parts.push(regs[rm | B]);
      if (mod === 1) disp = i8(); else if (mod === 2) disp = i32();
    }
    const d = parts.length ? (disp ? (disp < 0 ? " - " : " + ") + hx(Math.abs(disp)) : "")
      : hx(asz === 16 ? disp & 0xffff : asz === 32 ? disp >>> 0 : BigInt.asUintN(64, BigInt(disp)));
    mem = `${seg ? seg + ":" : ""}[${parts.join(" + ")}${d}]`;
    return modrm;
  };

  // opcode → spec
  let op = u8(), two = false, spec = "", repUsed = false;
  if (op === 0x0f) {
    two = true; op = u8();
    const e = OP2[op] ?? "", alts = Array.isArray(e) ? e : [e, e];
    const i = rep === 0xf3 ? 2 : rep === 0xf2 ? 3 : opsz ? 1 : 0;
    spec = alts[i] || (i >= 2 ? alts[+opsz] ?? "" : ""); // an unused F2/F3 is ignored
    if (i >= 2 && alts[i]) repUsed = true;
    if (spec === alts[1] && spec !== alts[0]) opsz = false; // 66 was a mandatory prefix
    if (op === 0x1e && rep === 0xf3 && (b[p] === 0xfa || b[p] === 0xfb)) (spec = b[p++] === 0xfa ? "endbr64" : "endbr32"), (repUsed = true);
    else if (op === 0x01 && getModrm() >> 6 === 3) spec = OF01[modrm] ?? "";
    else if ((op === 0x12 || op === 0x16) && spec === alts[0] && getModrm() >> 6 === 3) spec = op === 0x12 ? "movhlps Vx,Ux" : "movlhps Vx,Ux";
  } else if (op >= 0xd8 && op <= 0xdf) spec = getModrm() >> 6 === 3 ? fpuReg(op, modrm) : FPU_M[op - 0xd8][(modrm >> 3) & 7];
  else if (op === 0x90) spec = B ? "xchg Av,Zv" : rep === 0xf3 ? ((repUsed = true), "pause") : "nop";
  else if (op === 0x63) spec = mode === 64 ? "movsxd Gv,Ed" : "arpl Ew,Gw";
  else spec = OP1[op];
  if (!spec) bad();

  const parse = (s: string) => { const i = s.indexOf(" "); return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i + 1)]; };
  let [mn, ops] = parse(spec), flags = "";
  const strip = () => { while (/[*@^~]$/.test(mn)) (flags += mn.slice(-1)), (mn = mn.slice(0, -1)); };
  strip();
  if (mn[0] === "%") {
    const g = GRP[mn.slice(1)], m = getModrm(), r = (m >> 3) & 7;
    const e = (g.length > 8 && m >> 6 === 3 ? g[8 + r] : g[r]) || bad();
    const [m2, o2] = parse(e); mn = m2; ops = o2 || ops; strip();
    if (mn === "cmpxchg8b" && W) (mn = "cmpxchg16b"), (ops = "Mx");
  }
  if (flags.includes("*") && mode === 64) bad();
  let osz = W ? 64 : (mode === 16) !== opsz ? 16 : 32;
  if (mode === 64 && ((flags.includes("@") && !opsz) || flags.includes("^"))) osz = 64;
  if (flags.includes("~")) {
    const k = Math.min([16, 32, 64].indexOf(mn === "jcxz" ? asz : osz), (VAR[mn] ?? "wdq").length - 1);
    mn = VAR[mn] ? VAR[mn][k] : mn + "wdq"[k];
  }
  if (mn === "movd" && W) mn = "movq";

  const list = ops ? ops.split(",") : [];
  if (list.some((o) => /^[EGMRSVWUQNPCD]/.test(o))) getModrm();
  const mod = modrm >> 6, rgf = ((modrm >> 3) & 7) | R, rmf = (modrm & 7) | B;
  const size = (c: string) => (c === "v" ? osz : c === "z" ? (osz === 16 ? 16 : 32) : c === "y" ? (W ? 64 : 32)
    : c === "k" ? (mod === 3 ? osz : 16) : c === "r" ? (mod === 3 ? 32 : 16) : c === "m" ? (mode === 64 ? 64 : 32) : SZ[c] ?? 0);
  const reg = (sz: number, n: number) => (sz === 8 ? (rex ? R8X : R8) : sz === 16 ? R16 : sz === 32 ? R32 : R64)[n];
  const ptr = (sz: number) => (sz ? PTR[sz] + " ptr " : "");
  const opnd = (o: string): string => {
    const c = o.slice(1);
    switch (o[0]) {
      case "E": return mod === 3 ? reg(size(c), rmf) : ptr(size(c)) + mem;
      case "G": return reg(size(c), rgf);
      case "R": return mod === 3 ? reg(size(c), rmf) : bad();
      case "M": return mod === 3 ? bad() : ptr(size(c)) + mem;
      case "W": return mod === 3 ? "xmm" + rmf : ptr(size(c)) + mem;
      case "V": return "xmm" + rgf;
      case "U": return mod === 3 ? "xmm" + rmf : bad();
      case "Q": return mod === 3 ? "mm" + (modrm & 7) : ptr(size(c)) + mem;
      case "N": return mod === 3 ? "mm" + (modrm & 7) : bad();
      case "P": return "mm" + ((modrm >> 3) & 7);
      case "C": return "cr" + rgf;
      case "D": return "dr" + rgf;
      case "S": return SEG[(modrm >> 3) & 7] ?? bad();
      case "Z": return reg(size(c), (op & 7) | B);
      case "A": return reg(size(c), 0);
      case "I":
        if (c === "b") return hx(u8());
        if (c === "w") return hx(u16());
        if (c === "s") return shx(i8());
        if (c === "v" && osz === 64) return (mn = "movabs"), hx(u64());
        return osz === 16 ? hx(u16()) : osz === 64 ? shx(i32()) : hx(i32() >>> 0);
      case "J": {
        const d = c === "b" ? i8() : mode !== 64 && osz === 16 ? i16() : i32();
        const t = ip + BigInt(p - at + d);
        return hx(mode === 64 ? BigInt.asUintN(64, t) : osz === 16 ? t & 0xffffn : BigInt.asUintN(32, t));
      }
      case "O": {
        const a = asz === 64 ? ((mn = "movabs"), u64()) : asz === 32 ? i32() >>> 0 : u16();
        return `${ptr(size(c))}${seg ? seg + ":" : ""}[${hx(a)}]`;
      }
      case "X": { const off = osz === 16 ? u16() : i32() >>> 0; return `${hx(u16())}:${hx(off)}`; }
      default: return o;
    }
  };
  const args = list.map(opnd);
  if (lock && (mod === 3 || modrm < 0 || !LOCKABLE.has(mn) || /^[GV]/.test(list[0]))) bad(); // LOCK needs a memory destination
  if (p - at > 15) bad();
  const str = !two && ((op >= 0x6c && op <= 0x6f) || (op >= 0xa4 && op <= 0xa7) || (op >= 0xaa && op <= 0xaf));
  const pre = (lock ? "lock " : "") + (rep && str && !repUsed ? (rep === 0xf3 ? "rep " : "repne ") : "");
  return [p - at, pre + mn + (args.length ? " " + args.join(", ") : "")];
}

const runX86 = (bytes: Uint8Array, mode: Mode, start: bigint) => {
  const out: string[] = [];
  for (let p = 0; p < bytes.length;) {
    let n = 1, t = `db 0x${h2(bytes[p])}`;
    try { [n, t] = x86(bytes, p, mode, start + BigInt(p)); } catch (e) { if (!(e instanceof Bad)) throw e; }
    out.push(row(start + BigInt(p), bytes.subarray(p, p + n), t, 20));
    p += n;
  }
  return out.join("\n");
};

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
    run: (i) => runX86(parseHex(i.hex), (parseInt(String(i.mode ?? "64")) || 64) as Mode, parseAddr(i.address)),
    tests: [
      [{ hex: "55 48 89 e5 48 83 ec 10 89 7d fc 8b 45 fc 0f af c0 48 8d 05 10 00 00 00 c9 c3", mode: "64-bit" }, L(
        "00000000  55                    push rbp",
        "00000001  48 89 e5              mov rbp, rsp",
        "00000004  48 83 ec 10           sub rsp, 0x10",
        "00000008  89 7d fc              mov dword ptr [rbp - 0x4], edi",
        "0000000b  8b 45 fc              mov eax, dword ptr [rbp - 0x4]",
        "0000000e  0f af c0              imul eax, eax",
        "00000011  48 8d 05 10 00 00 00  lea rax, [rip + 0x10]",
        "00000018  c9                    leave",
        "00000019  c3                    ret")],
      [{ hex: "8b448b10 e800000000 75fe 64a130000000 f00fb10a", mode: "32-bit", address: "0x401000" }, L(
        "00401000  8b 44 8b 10           mov eax, dword ptr [ebx + 4*ecx + 0x10]",
        "00401004  e8 00 00 00 00        call 0x401009",
        "00401009  75 fe                 jne 0x401009",
        "0040100b  64 a1 30 00 00 00     mov eax, dword ptr fs:[0x30]",
        "00401011  f0 0f b1 0a           lock cmpxchg dword ptr [edx], ecx")],
      // rep prefix, movabs imm64, unknown byte (VEX), truncated REX at the end
      [{ hex: "f3 48 ab 48 b8 ef cd ab 89 67 45 23 01 c4 0f 05 48", mode: "64-bit" }, L(
        "00000000  f3 48 ab              rep stosq",
        "00000003  48 b8 ef cd ab 89 67 45 23 01  movabs rax, 0x123456789abcdef",
        "0000000d  c4                    db 0xc4",
        "0000000e  0f 05                 syscall",
        "00000010  48                    db 0x48")],
      [{ hex: "f2 0f 10 44 24 08 66 0f ef c0 dd 45 f8 d9 c9 0f 1f 44 00 00 0f 94 c0", mode: "64-bit" }, L(
        "00000000  f2 0f 10 44 24 08     movsd xmm0, qword ptr [rsp + 0x8]",
        "00000006  66 0f ef c0           pxor xmm0, xmm0",
        "0000000a  dd 45 f8              fld qword ptr [rbp - 0x8]",
        "0000000d  d9 c9                 fxch st(1)",
        "0000000f  0f 1f 44 00 00        nop dword ptr [rax + rax]",
        "00000014  0f 94 c0              sete al")],
      [{ hex: "b8 01 00 cd 21 8b 46 fe eb fe", mode: "16-bit", address: "100" }, L(
        "00000100  b8 01 00              mov ax, 0x1",
        "00000103  cd 21                 int 0x21",
        "00000105  8b 46 fe              mov ax, word ptr [bp - 0x2]",
        "00000108  eb fe                 jmp 0x108")],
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
