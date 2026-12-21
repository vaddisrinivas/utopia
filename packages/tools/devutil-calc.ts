import { UserError } from "@utopia/util/say";
import type { Tool } from "./kit";
import { bool, ch, gcd, long, money, N, need, nf, pick, r2, randInt, S, shuffle, T, txt } from "./devutil-lib";

// ================= Expression evaluator (bc -l style + scientific) =================
type Env = { vars: Record<string, number>; deg: boolean };
const FUN: Record<string, (env: Env, ...a: number[]) => number> = {
  sqrt: (_, x) => Math.sqrt(x), cbrt: (_, x) => Math.cbrt(x), abs: (_, x) => Math.abs(x), exp: (_, x) => Math.exp(x), e: (_, x) => Math.exp(x),
  ln: (_, x) => Math.log(x), l: (_, x) => Math.log(x), log: (_, x, b) => (b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b)), log10: (_, x) => Math.log10(x), log2: (_, x) => Math.log2(x),
  sin: (v, x) => Math.sin(v.deg ? (x * Math.PI) / 180 : x), cos: (v, x) => Math.cos(v.deg ? (x * Math.PI) / 180 : x), tan: (v, x) => Math.tan(v.deg ? (x * Math.PI) / 180 : x),
  s: (_, x) => Math.sin(x), c: (_, x) => Math.cos(x), a: (_, x) => Math.atan(x),
  asin: (v, x) => Math.asin(x) * (v.deg ? 180 / Math.PI : 1), acos: (v, x) => Math.acos(x) * (v.deg ? 180 / Math.PI : 1), atan: (v, x) => Math.atan(x) * (v.deg ? 180 / Math.PI : 1),
  atan2: (v, y, x) => Math.atan2(y, x) * (v.deg ? 180 / Math.PI : 1), sinh: (_, x) => Math.sinh(x), cosh: (_, x) => Math.cosh(x), tanh: (_, x) => Math.tanh(x),
  floor: (_, x) => Math.floor(x), ceil: (_, x) => Math.ceil(x), round: (_, x, d = 0) => Math.round(x * 10 ** d) / 10 ** d, trunc: (_, x) => Math.trunc(x), sign: (_, x) => Math.sign(x),
  min: (_, ...a) => Math.min(...a), max: (_, ...a) => Math.max(...a), pow: (_, x, y) => x ** y, hypot: (_, ...a) => Math.hypot(...a), mod: (_, x, y) => x - y * Math.floor(x / y),
  fact: (_, x) => fact(x), ncr: (_, n, k) => Math.round(fact(n) / (fact(k) * fact(n - k))), npr: (_, n, k) => Math.round(fact(n) / fact(n - k)), gcd: (_, a, b) => Number(gcd(BigInt(Math.round(a)), BigInt(Math.round(b)))),
  lcm: (_, a, b) => Math.abs(a * b) / Number(gcd(BigInt(Math.round(a)), BigInt(Math.round(b)))), rand: () => Math.random(),
};
const CONST: Record<string, number> = { pi: Math.PI, π: Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, inf: Infinity };
const fact = (x: number): number => { if (x < 0 || !Number.isInteger(x)) return gamma(x + 1); let r = 1; for (let i = 2; i <= x; i++) r *= i; return r; };
const gamma = (z: number): number => { // Lanczos approximation
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5; return Math.sqrt(2 * Math.PI) * t ** (z + 0.5) * Math.exp(-t) * x;
};
const tokenize = (s: string) => {
  const out: string[] = [], re = /\s*(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[A-Za-z_π][A-Za-z_0-9]*|\*\*|[-+*/^%(),!=×÷])/gy;
  let m: RegExpExecArray | null, p = 0;
  while (p < s.length && (m = re.exec(s))) (out.push(m[1] === "**" ? "^" : m[1] === "×" ? "*" : m[1] === "÷" ? "/" : m[1]), (p = re.lastIndex));
  if (s.slice(p).trim()) throw new Error(`Unexpected "${s.slice(p).trim()[0]}"`);
  return out;
};
/** Pratt parser: + - * / % ^ (right-assoc), unary ±, postfix !, implicit multiplication (2pi, 3(4)). */
export const evaluate = (src: string, env: Env = { vars: {}, deg: false }) => {
  const t = tokenize(src); let i = 0;
  const peek = () => t[i], next = () => t[i++], expect = (x: string) => { if (t[i++] !== x) throw new Error(`Expected "${x}"`); };
  const BP: Record<string, number> = { "+": 10, "-": 10, "*": 20, "/": 20, "%": 20, "^": 30 };
  const prefix = (): number => {
    const k = next();
    if (k === undefined) throw new UserError("Incomplete expression");
    if (k === "-") return -expr(25); if (k === "+") return expr(25);
    if (k === "(") { const v = expr(0); expect(")"); return v; }
    if (/^[\d.]/.test(k)) return Number(k);
    if (/^[A-Za-z_π]/.test(k)) {
      const name = k.toLowerCase();
      if (peek() === "(" && FUN[name]) { next(); const args: number[] = []; if (peek() !== ")") do args.push(expr(0)); while (peek() === "," && next()); expect(")"); return FUN[name](env, ...args); }
      if (k in env.vars) return env.vars[k];
      if (name in CONST) return CONST[name];
      throw new UserError("{m}", { m: `Unknown name "${k}"` });
    }
    throw new Error(`Unexpected "${k}"`);
  };
  const expr = (rbp: number): number => {
    let left = prefix();
    for (;;) {
      const op = peek();
      if (op === "!") { next(); left = fact(left); continue; }
      if (op !== undefined && (op === "(" || /^[\d.A-Za-z_π]/.test(op)) && 20 > rbp) { left *= expr(20); continue; } // implicit ×
      const bp = BP[op as string]; if (bp === undefined || bp <= rbp) break;
      next();
      const right = expr(op === "^" ? bp - 1 : bp);
      left = op === "+" ? left + right : op === "-" ? left - right : op === "*" ? left * right : op === "/" ? left / right : op === "%" ? left % right : left ** right;
    }
    return left;
  };
  const v = expr(0); if (i < t.length) throw new Error(`Unexpected "${t[i]}"`);
  return v;
};
/** Clean float display: 12 significant digits, no trailing zeros. */
export const fmtNum = (x: number, sig = 12) => (Number.isInteger(x) && Math.abs(x) < 1e21 ? String(x) : !Number.isFinite(x) ? String(x) : String(Number(x.toPrecision(sig))));

// ================= Units =================
type U = [cat: string, factor: number | [(x: number) => number, (x: number) => number], names: string];
const U_LIST: U[] = [
  ["length", 1, "m meter meters metre metres"], ["length", 1000, "km kilometer kilometers kilometre kilometres"], ["length", 0.01, "cm centimeter centimeters"], ["length", 0.001, "mm millimeter millimeters"], ["length", 1e-6, "um µm micron microns micrometer"], ["length", 1e-9, "nm nanometer nanometers"],
  ["length", 0.0254, "in inch inches \""], ["length", 0.3048, "ft foot feet '"], ["length", 0.9144, "yd yard yards"], ["length", 1609.344, "mi mile miles"], ["length", 1852, "nmi nauticalmile nauticalmiles"], ["length", 149597870700, "au"], ["length", 9460730472580800, "ly lightyear lightyears"], ["length", 3.0856775814913673e16, "pc parsec parsecs"],
  ["mass", 1, "kg kilogram kilograms kilo kilos"], ["mass", 0.001, "g gram grams"], ["mass", 1e-6, "mg milligram milligrams"], ["mass", 1e-9, "ug µg microgram micrograms mcg"], ["mass", 1000, "t tonne tonnes metricton"], ["mass", 0.45359237, "lb lbs pound pounds"],
  ["mass", 0.028349523125, "oz ounce ounces"], ["mass", 6.35029318, "st stone stones"], ["mass", 907.18474, "ton tons shortton"], ["mass", 1016.0469088, "longton"], ["mass", 0.0002, "ct carat carats"], ["mass", 6.479891e-5, "gr grain grains"],
  ["volume", 0.001, "l L liter liters litre litres"], ["volume", 1e-6, "ml mL milliliter milliliters millilitre cc cm3"], ["volume", 1e-5, "cl cL centiliter"], ["volume", 1e-4, "dl dL deciliter"], ["volume", 1, "m3 cubicmeter cubicmeters"],
  ["volume", 0.003785411784, "gal gallon gallons usgal"], ["volume", 0.000946352946, "qt quart quarts"], ["volume", 0.000473176473, "pt pint pints"], ["volume", 0.0002365882365, "cup cups"], ["volume", 2.95735295625e-5, "floz fl_oz fluidounce fluidounces"],
  ["volume", 1.478676478125e-5, "tbsp tablespoon tablespoons"], ["volume", 4.92892159375e-6, "tsp teaspoon teaspoons"], ["volume", 0.00454609, "impgal ukgal imperialgallon"], ["volume", 0.00056826125, "imppt ukpint"], ["volume", 1.6387064e-5, "in3 cuin"], ["volume", 0.028316846592, "ft3 cuft"], ["volume", 0.158987294928, "bbl barrel barrels"],
  ["area", 1, "m2 sqm"], ["area", 1e6, "km2 sqkm"], ["area", 1e-4, "cm2"], ["area", 1e-6, "mm2"], ["area", 1e4, "ha hectare hectares"], ["area", 4046.8564224, "ac acre acres"], ["area", 0.09290304, "ft2 sqft"], ["area", 0.00064516, "in2 sqin"], ["area", 0.83612736, "yd2 sqyd"], ["area", 2589988.110336, "mi2 sqmi"],
  ["speed", 1, "m/s mps"], ["speed", 1 / 3.6, "km/h kmh kph"], ["speed", 0.44704, "mph mi/h"], ["speed", 1852 / 3600, "kn kt knot knots"], ["speed", 0.3048, "ft/s fps"],
  ["time", 1, "s sec secs second seconds"], ["time", 0.001, "ms millisecond milliseconds"], ["time", 1e-6, "us µs microsecond microseconds"], ["time", 1e-9, "ns nanosecond nanoseconds"], ["time", 60, "min mins minute minutes"], ["time", 3600, "h hr hrs hour hours"],
  ["time", 86400, "d day days"], ["time", 604800, "wk week weeks"], ["time", 2629746, "mo month months"], ["time", 31556952, "yr year years"],
  ["data", 1, "bit bits b"], ["data", 8, "B byte bytes"], ["data", 8e3, "kB KB kilobyte kilobytes"], ["data", 8e6, "MB megabyte megabytes"], ["data", 8e9, "GB gigabyte gigabytes"], ["data", 8e12, "TB terabyte terabytes"], ["data", 8e15, "PB petabyte petabytes"],
  ["data", 8192, "KiB kibibyte"], ["data", 8 * 2 ** 20, "MiB mebibyte"], ["data", 8 * 2 ** 30, "GiB gibibyte"], ["data", 8 * 2 ** 40, "TiB tebibyte"], ["data", 8 * 2 ** 50, "PiB pebibyte"], ["data", 1e3, "kbit kb kbps"], ["data", 1e6, "Mbit Mb Mbps"], ["data", 1e9, "Gbit Gb Gbps"], ["data", 1024, "Kibit"], ["data", 2 ** 20, "Mibit"],
  ["pressure", 1, "Pa pascal pascals"], ["pressure", 1000, "kPa"], ["pressure", 1e6, "MPa"], ["pressure", 100, "hPa mbar millibar"], ["pressure", 1e5, "bar bars"], ["pressure", 101325, "atm atmosphere atmospheres"], ["pressure", 6894.757293168, "psi"], ["pressure", 133.322387415, "mmHg"], ["pressure", 3386.389, "inHg"], ["pressure", 101325 / 760, "torr Torr"],
  ["energy", 1, "J joule joules"], ["energy", 1000, "kJ kilojoule kilojoules"], ["energy", 1e6, "MJ megajoule"], ["energy", 4.184, "cal calorie calories"], ["energy", 4184, "kcal Cal kilocalorie kilocalories"], ["energy", 3600, "Wh"], ["energy", 3.6e6, "kWh"], ["energy", 3.6e9, "MWh"],
  ["energy", 1.602176634e-19, "eV electronvolt"], ["energy", 1055.05585262, "BTU btu"], ["energy", 1.3558179483314004, "ftlb ft-lb ft_lbf"], ["energy", 1e-7, "erg"], ["energy", 105480400, "therm therms"],
  ["power", 1, "W watt watts"], ["power", 1000, "kW kilowatt kilowatts"], ["power", 1e6, "MW megawatt"], ["power", 0.001, "mW milliwatt"], ["power", 745.69987158227022, "hp horsepower"], ["power", 735.49875, "PS metrichp"], ["power", 0.29307107017, "BTU/h btuh"],
  ["frequency", 1, "Hz hertz"], ["frequency", 1e3, "kHz"], ["frequency", 1e6, "MHz"], ["frequency", 1e9, "GHz"], ["frequency", 1 / 60, "rpm"],
  ["angle", 1, "rad radian radians"], ["angle", Math.PI / 180, "deg degree degrees °"], ["angle", Math.PI / 200, "grad gon"], ["angle", Math.PI / 10800, "arcmin"], ["angle", Math.PI / 648000, "arcsec"], ["angle", 2 * Math.PI, "turn turns rev"],
  ["force", 1, "N newton newtons"], ["force", 1000, "kN"], ["force", 4.4482216152605, "lbf"], ["force", 9.80665, "kgf"], ["force", 1e-5, "dyn dyne"],
  ["temperature", [(x) => x, (x) => x], "C °C celsius degC"], ["temperature", [(x) => ((x - 32) * 5) / 9, (x) => (x * 9) / 5 + 32], "F °F fahrenheit degF"], ["temperature", [(x) => x - 273.15, (x) => x + 273.15], "K kelvin"], ["temperature", [(x) => ((x - 491.67) * 5) / 9, (x) => (x * 9) / 5 + 491.67], "R rankine"],
  ["fuel", 1, "km/L kmpl"], ["fuel", 1.609344 / 3.785411784, "mpg usmpg"], ["fuel", 1.609344 / 4.54609, "ukmpg impmpg"], ["fuel", [(x) => 100 / x, (x) => 100 / x], "L/100km l/100km"],
];
const UNITS = new Map<string, { cat: string; f: U[1]; name: string }>();
for (const [cat, f, names] of U_LIST) for (const n of names.split(" ")) UNITS.set(n, { cat, f, name: names.split(" ")[0] });
export const unit = (u: string) => { const k = u.trim().replace(/\s+/g, ""); const hit = UNITS.get(k) ?? UNITS.get(k.toLowerCase()) ?? [...UNITS].find(([n]) => n.toLowerCase() === k.toLowerCase())?.[1]; if (!hit) throw new UserError("{m}", { m: `Unknown unit "${u}"` }); return hit; };
const toBase = (x: number, f: U[1]) => (typeof f === "number" ? x * f : f[0](x)), fromBase = (x: number, f: U[1]) => (typeof f === "number" ? x / f : f[1](x));
export const convert = (x: number, from: string, to: string) => { const a = unit(from), b = unit(to); if (a.cat !== b.cat) throw new UserError("Can't convert {a0} to {a1}", { a0: a.cat, a1: b.cat }); return fromBase(toBase(x, a.f), b.f); };
const qty = (s: string) => { const m = s.trim().match(/^([-+]?[\d.,]*\d(?:e[-+]?\d+)?)\s*(.+)$/i); if (!m) throw new UserError("{m}", { m: `Write a quantity like "10 km"` }); return { x: Number(m[1].replace(/,/g, "")), u: m[2].trim() }; };

// ================= Exact fractions =================
type Q = [bigint, bigint];
const qn = ([a, b]: Q): Q => { if (b === 0n) throw new UserError("Division by zero"); const g = gcd(a, b) || 1n, s = b < 0n ? -1n : 1n; return [(s * a) / g, (s * b) / g]; };
const qOf = (s: string): Q => { const [w, f = ""] = s.split("."); return qn([BigInt(w + f || "0"), 10n ** BigInt(f.length)]); };
const fracEval = (src: string) => {
  const t = src.replace(/(\d+)\s+(\d+)\/(\d+)/g, "($1+$2/$3)").match(/\d+(?:\.\d+)?|[-+*/^()]/g) ?? []; let i = 0; // "1 1/2" = mixed number
  const atom = (): Q => { const k = t[i++]; if (k === "(") { const v = sum(); if (t[i++] !== ")") throw new UserError('Expected ")"'); return v; } if (k === "-") { const v = atom(); return [-v[0], v[1]]; } if (k === undefined || !/\d/.test(k)) throw new UserError("{m}", { m: `Unexpected "${k ?? "end"}"` }); return qOf(k); };
  const pow = (): Q => { const b = atom(); if (t[i] !== "^") return b; i++; const e = atom(); if (e[1] !== 1n) throw new UserError("Powers must be whole numbers"); const n = e[0] < 0n ? -e[0] : e[0]; const r = qn([b[0] ** n, b[1] ** n]); return e[0] < 0n ? qn([r[1], r[0]]) : r; };
  const prod = (): Q => { let a = pow(); while (t[i] === "*" || t[i] === "/") { const o = t[i++], b = pow(); a = qn(o === "*" ? [a[0] * b[0], a[1] * b[1]] : [a[0] * b[1], a[1] * b[0]]); } return a; };
  const sum = (): Q => { let a = prod(); while (t[i] === "+" || t[i] === "-") { const o = t[i++], b = prod(); a = qn([a[0] * b[1] + (o === "+" ? 1n : -1n) * b[0] * a[1], a[1] * b[1]]); } return a; };
  const v = sum(); if (i < t.length) throw new UserError("{m}", { m: `Unexpected "${t[i]}"` }); return v;
};

// ================= Stats helpers =================
const nums = (s: unknown) => S(s).split(/[\s,;]+/).filter(Boolean).map((x) => { const n = Number(x); if (!Number.isFinite(n)) throw new UserError("{m}", { m: `"${x}" isn't a number` }); return n; });
const FIRST = "Ada Alan Alice Amara Ana Arjun Ava Ben Bianca Carlos Chen Chloe Daniel Dara Diego Elena Eli Emma Ethan Fatima Felix Freya Gabriel Grace Hana Hugo Imani Isaac Ivy Jack Jade Javier Jonah Kai Kenji Lara Leo Lena Liam Lucia Maya Mateo Mei Mila Nadia Noah Nora Omar Olivia Oscar Priya Quinn Rafael Rosa Ruby Sam Sara Sofia Tariq Theo Uma Victor Wen Willa Xavier Yara Yusuf Zara Zoe".split(" ");
const LAST = "Adams Ahmed Alvarez Andersen Bauer Becker Bianchi Brown Chen Costa Cruz Diaz Dubois Evans Fischer Garcia Gonzalez Gupta Hansen Haddad Ito Ivanova Jensen Johnson Kaur Khan Kim Kowalski Larsen Lee Lopez Martin Meyer Moreau Murphy Nakamura Nguyen Novak Okafor Olsen Park Patel Perez Petrov Quinn Reyes Rossi Santos Schmidt Silva Singh Smith Sato Tanaka Taylor Torres Tran Walker Wang Weber Williams Wong Yamamoto Young Zhang".split(" ");

const BMI_CAT = (b: number) => (b < 18.5 ? "Underweight" : b < 25 ? "Healthy weight" : b < 30 ? "Overweight" : b < 35 ? "Obesity class I" : b < 40 ? "Obesity class II" : "Obesity class III");
const ACT: Record<string, number> = { "sedentary": 1.2, "light (1-3 days/week)": 1.375, "moderate (3-5 days/week)": 1.55, "active (6-7 days/week)": 1.725, "very active (physical job)": 1.9 };
const PER: Record<string, (h: number, w: number) => number> = { hour: () => 1, day: (h) => h / 5, week: (h) => h, month: (h, w) => (h * w) / 12, year: (h, w) => h * w };
const paceStr = (secPer: number) => { const r = Math.round(secPer); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`; };
const hms = (s: number) => { const r = Math.round(s); return `${Math.floor(r / 3600)}:${String(Math.floor((r % 3600) / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`; };
const parseClock = (v: unknown) => { const p = S(v).trim().split(":").map(Number); if (p.some((x) => !Number.isFinite(x))) throw new UserError("Write times like 1:23:45 or 25:30"); return p.reduce((a, x) => a * 60 + x, 0); };

export const tools: Tool[] = [
  T("util.calc", "Calculator (bc)", "number", "Evaluate arithmetic: + - * / ^ %, sqrt(), and bc's s() c() a() l() e() plus ln, log, trig, n!, pi, e.", [txt("expr", "sqrt(2) * 4 a(1)"), nf("scale", 20, { label: "Decimal places (max 20)" })],
    (i) => { const v = evaluate(S(i.expr)), sc = Math.min(20, Math.max(0, N(i.scale, 20))); return Number.isInteger(v) ? String(v) : v.toFixed(Math.min(sc, 16)).replace(/\.?0+$/, ""); },
    [[{ expr: "4*a(1)", scale: 10 }, "3.1415926536"], [{ expr: "2^10 % 1000" }, "24"], [{ expr: "2^3^2" }, "512"], [{ expr: "-3^2" }, "-9"], [{ expr: "l(e(2))", scale: 6 }, "2"], [{ expr: "5! / (2(3))" }, "20"], [{ expr: "10/4" }, "2.5"]]),
  T("calc", "Calc", "number", "Scientific calculator with variables: one expression per line, x = … to assign, deg/rad mode.", [long("lines", "r = 2\npi r^2\nsin(30)"), ch("angles", ["deg", "rad"])],
    (i) => {
      const env: Env = { vars: {}, deg: S(i.angles, "deg") === "deg" };
      return S(i.lines).split(/\n|;/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
        const m = l.match(/^([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/);
        if (m) { const v = evaluate(m[2], env); env.vars[m[1]] = v; env.vars.ans = v; return `${m[1]} = ${fmtNum(v)}`; }
        const v = evaluate(l, env); env.vars.ans = v; return `${l} = ${fmtNum(v)}`;
      }).join("\n");
    },
    [[{ lines: "r = 2\npi r^2\nsin(30)", angles: "deg" }, "r = 2\npi r^2 = 12.5663706144\nsin(30) = 0.5"], [{ lines: "x = 3; ans * 2; atan2(1, 1)", angles: "rad" }, "x = 3\nans * 2 = 6\natan2(1, 1) = 0.785398163397"],
      [{ lines: "ncr(52, 5)\n0.1 + 0.2\n1e3 / 8" }, "ncr(52, 5) = 2598960\n0.1 + 0.2 = 0.3\n1e3 / 8 = 125"]]),
  T("util.units", "Unit Converter", "number", "Convert between units of length, mass, volume, area, speed, time, data, pressure, energy, power, angle, force, temperature and fuel economy.", [txt("value", "10 km"), txt("to", "mi", { hint: "leave empty for every unit of that kind" })],
    (i) => {
      const { x, u } = qty(S(i.value)), from = unit(u), to = S(i.to).trim();
      if (to) return `${fmtNum(x)} ${u} = ${fmtNum(convert(x, u, to), 10)} ${to}`;
      return [...new Set(U_LIST.filter((r) => r[0] === from.cat).map((r) => r[2].split(" ")[0]))].map((n) => `${fmtNum(convert(x, u, n), 10)} ${n}`).join("\n");
    },
    [[{ value: "10 km", to: "mi" }, "10 km = 6.213711922 mi"], [{ value: "98.6 °F", to: "C" }, "98.6 °F = 37 C"], [{ value: "1 GiB", to: "MB" }, "1 GiB = 1073.741824 MB"], [{ value: "30 mpg", to: "L/100km" }, "30 mpg = 7.840486111 L/100km"],
      [{ value: "1 acre", to: "m2" }, "1 acre = 4046.856422 m2"], [{ value: "1 ft", to: "" }, (o) => String(o).split("\n").includes("0.3048 m") && String(o).split("\n").includes("12 in")]]),
  T("temperature-converter", "Temperature Converter", "number", "Celsius, Fahrenheit, Kelvin and Rankine.", [nf("value", 100), ch("from", ["C", "F", "K", "R"])],
    (i) => { const x = need(i.value, "Value"), f = S(i.from, "C"); return Object.fromEntries(["C", "F", "K", "R"].map((u) => [u, r2(convert(x, f, u), 2)])); },
    [[{ value: 100, from: "C" }, { C: 100, F: 212, K: 373.15, R: 671.67 }], [{ value: -40, from: "F" }, { C: -40, F: -40, K: 233.15, R: 419.67 }], [{ value: 0, from: "K" }, { C: -273.15, F: -459.67, K: 0, R: 0 }]]),
  T("util.bytes-human", "Bytes to Human Units", "number", "A byte count as KiB/MiB/GiB (binary) or kB/MB/GB (decimal).", [txt("bytes", "1536"), ch("to", ["iec-i", "si"], "iec-i", { hint: "iec-i = KiB, si = kB" })],
    (i) => {
      const b = need(S(i.bytes).replace(/\s*b(ytes)?$/i, ""), "Bytes"), si = S(i.to) === "si", k = si ? 1000 : 1024, u = si ? ["B", "kB", "MB", "GB", "TB", "PB", "EB"] : ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
      let e = 0, x = Math.abs(b); while (x >= k && e < u.length - 1) (x /= k), e++;
      return `${b < 0 ? "-" : ""}${e ? fmtNum(Number(x.toFixed(x < 10 ? 2 : x < 100 ? 1 : 0))) : x} ${u[e]}`;
    },
    [[{ bytes: "1536", to: "iec-i" }, "1.5 KiB"], [{ bytes: "1500000", to: "si" }, "1.5 MB"], [{ bytes: "1023" }, "1023 B"], [{ bytes: "5368709120" }, "5 GiB"], [{ bytes: "123456789", to: "si" }, "123 MB"]]),
  T("calc.compound-interest", "Compound Interest", "business", "Future value with periodic compounding and an optional contribution each period.", [nf("principal", 1000), nf("rate", 5, { label: "Annual rate %" }), nf("years", 10), nf("per_year", 12, { label: "Compounds per year" }), nf("contribution", 0, { label: "Contribution per period" })],
    (i) => {
      const P = N(i.principal), r = N(i.rate) / 100, n = Math.max(1, N(i.per_year, 12)), t = N(i.years), C = N(i.contribution), g = (1 + r / n) ** (n * t);
      const fv = P * g + (r ? C * ((g - 1) / (r / n)) : C * n * t), paid = P + C * n * t;
      return { futureValue: money(fv), totalContributed: money(paid), interestEarned: money(fv - paid), effectiveAnnualRate: r2(((1 + r / n) ** n - 1) * 100, 4) };
    },
    [[{ principal: 1000, rate: 5, years: 10, per_year: 12 }, { futureValue: 1647.01, totalContributed: 1000, interestEarned: 647.01, effectiveAnnualRate: 5.1162 }], [{ principal: 1000, rate: 5, years: 10, per_year: 12, contribution: 100 }, { futureValue: 17175.24, totalContributed: 13000, interestEarned: 4175.24, effectiveAnnualRate: 5.1162 }],
      [{ principal: 500, rate: 0, years: 2, per_year: 12, contribution: 10 }, { futureValue: 740, totalContributed: 740, interestEarned: 0, effectiveAnnualRate: 0 }]]),
  T("calc.loan", "Loan / EMI / Mortgage Payment", "business", "Monthly payment, total interest and an optional amortization schedule for a fixed-rate loan.", [nf("principal", 200000), nf("rate", 6, { label: "Annual rate %" }), nf("months", 360), ch("schedule", ["no", "yes"])],
    (i) => {
      const P = need(i.principal, "Principal"), n = Math.max(1, N(i.months, 360)), r = N(i.rate) / 1200, pay = r ? (P * r) / (1 - (1 + r) ** -n) : P / n;
      const out: Record<string, unknown> = { monthlyPayment: money(pay), totalPaid: money(pay * n), totalInterest: money(pay * n - P) };
      if (S(i.schedule) === "yes") { let bal = P; out.schedule = Array.from({ length: n }, (_, k) => { const int = bal * r, prin = k === n - 1 ? bal : pay - int; bal -= prin; return `${k + 1}: interest ${money(int).toFixed(2)}, principal ${money(prin).toFixed(2)}, balance ${Math.abs(money(bal)).toFixed(2)}`; }); }
      return out;
    },
    [[{ principal: 200000, rate: 6, months: 360 }, { monthlyPayment: 1199.1, totalPaid: 431676.38, totalInterest: 231676.38 }],
      [{ principal: 1000, rate: 12, months: 3, schedule: "yes" }, { monthlyPayment: 340.02, totalPaid: 1020.07, totalInterest: 20.07, schedule: ["1: interest 10.00, principal 330.02, balance 669.98", "2: interest 6.70, principal 333.32, balance 336.66", "3: interest 3.37, principal 336.66, balance 0.00"] }],
      [{ principal: 1200, rate: 0, months: 12 }, { monthlyPayment: 100, totalPaid: 1200, totalInterest: 0 }]]),
  T("calc.percentage", "Percentage Calculator", "number", "a% of b; a is what % of b; % change from a to b.", [ch("mode", ["of", "is-what-percent", "change"]), nf("a", 15), nf("b", 200)],
    (i) => { const a = need(i.a, "a"), b = need(i.b, "b"), m = S(i.mode, "of"); return m === "of" ? `${fmtNum(a)}% of ${fmtNum(b)} = ${fmtNum((a / 100) * b)}` : m === "change" ? `${fmtNum(a)} → ${fmtNum(b)}: ${b >= a ? "+" : ""}${fmtNum(r2(((b - a) / Math.abs(a)) * 100, 4))}%` : `${fmtNum(a)} is ${fmtNum(r2((a / b) * 100, 4))}% of ${fmtNum(b)}`; },
    [[{ mode: "of", a: 15, b: 200 }, "15% of 200 = 30"], [{ mode: "is-what-percent", a: 30, b: 120 }, "30 is 25% of 120"], [{ mode: "change", a: 80, b: 60 }, "80 → 60: -25%"], [{ mode: "change", a: 3, b: 4 }, "3 → 4: +33.3333%"]]),
  T("simple-interest", "Simple Interest", "business", "Interest and total for simple (non-compounding) interest.", [nf("principal", 10000), nf("rate", 5, { label: "Annual rate %" }), nf("years", 3)],
    (i) => { const p = N(i.principal), int = (p * N(i.rate) * N(i.years)) / 100; return { interest: money(int), total: money(p + int) }; },
    [[{ principal: 10000, rate: 5, years: 3 }, { interest: 1500, total: 11500 }], [{ principal: 2500, rate: 3.5, years: 0.5 }, { interest: 43.75, total: 2543.75 }]]),
  T("sip-calculator", "SIP Calculator", "business", "Future value of a monthly investment (SIP) at an expected annual return.", [nf("monthly", 5000), nf("rate", 12, { label: "Expected annual return %" }), nf("years", 10)],
    (i) => { const m = N(i.monthly), n = N(i.years) * 12, r = N(i.rate) / 1200, fv = r ? m * (((1 + r) ** n - 1) / r) * (1 + r) : m * n; return { futureValue: money(fv), invested: money(m * n), gains: money(fv - m * n) }; },
    [[{ monthly: 5000, rate: 12, years: 10 }, { futureValue: 1161695.38, invested: 600000, gains: 561695.38 }]]),
  T("cagr-calculator", "CAGR Calculator", "business", "Compound annual growth rate between a start and end value.", [nf("start", 10000), nf("end", 20000), nf("years", 5)],
    (i) => { const s = need(i.start, "Start"), e = need(i.end, "End"), y = need(i.years, "Years"); if (s <= 0 || y <= 0) throw new UserError("Start and years must be positive"); return { cagrPercent: r2(((e / s) ** (1 / y) - 1) * 100, 4), totalGrowthPercent: r2((e / s - 1) * 100, 2) }; },
    [[{ start: 10000, end: 20000, years: 5 }, { cagrPercent: 14.8698, totalGrowthPercent: 100 }], [{ start: 100, end: 81, years: 2 }, { cagrPercent: -10, totalGrowthPercent: -19 }]]),
  T("roi-calculator", "ROI Calculator", "business", "Return on investment, gain, and annualized return.", [nf("invested", 1000), nf("returned", 1500), nf("years", 2)],
    (i) => { const a = need(i.invested, "Invested"), b = need(i.returned, "Returned"), y = N(i.years, 0); return { gain: money(b - a), roiPercent: r2(((b - a) / a) * 100, 2), ...(y > 0 && { annualizedPercent: r2(((b / a) ** (1 / y) - 1) * 100, 2) }) }; },
    [[{ invested: 1000, returned: 1500, years: 2 }, { gain: 500, roiPercent: 50, annualizedPercent: 22.47 }], [{ invested: 200, returned: 150 }, { gain: -50, roiPercent: -25 }]]),
  T("rule-of-72", "Rule of 72", "business", "Years for money to double at a given rate: the rule of 72 and the exact answer.", [nf("rate", 8, { label: "Annual rate %" })],
    (i) => { const r = need(i.rate, "Rate"); if (r <= 0) throw new UserError("Rate must be positive"); return { ruleOf72: r2(72 / r, 2), exact: r2(Math.log(2) / Math.log(1 + r / 100), 2) }; },
    [[{ rate: 8 }, { ruleOf72: 9, exact: 9.01 }], [{ rate: 1 }, { ruleOf72: 72, exact: 69.66 }]]),
  T("inflation-calculator", "Inflation Calculator", "business", "What an amount will cost after years of inflation, and what it will be worth.", [nf("amount", 100), nf("rate", 3, { label: "Inflation % per year" }), nf("years", 10)],
    (i) => { const a = N(i.amount), g = (1 + N(i.rate) / 100) ** N(i.years); return { futureCost: money(a * g), purchasingPower: money(a / g), cumulativeInflationPercent: r2((g - 1) * 100, 2) }; },
    [[{ amount: 100, rate: 3, years: 10 }, { futureCost: 134.39, purchasingPower: 74.41, cumulativeInflationPercent: 34.39 }]]),
  T("savings-goal", "Savings Goal Calculator", "business", "Monthly saving needed to reach a goal, given what you have and an interest rate.", [nf("goal", 50000), nf("current", 5000, { label: "Already saved" }), nf("rate", 5, { label: "Annual interest %" }), nf("years", 10)],
    (i) => {
      const g = N(i.goal), c = N(i.current), n = N(i.years) * 12, r = N(i.rate) / 1200; if (n <= 0) throw new UserError("Years must be positive");
      const grown = c * (1 + r) ** n, m = Math.max(0, r ? ((g - grown) * r) / ((1 + r) ** n - 1) : (g - c) / n);
      return { monthly: money(m), totalDeposits: money(m * n), interestEarned: money(g > grown ? g - c - m * n : grown - c) };
    },
    [[{ goal: 50000, current: 5000, rate: 5, years: 10 }, { monthly: 268.96, totalDeposits: 32275.38, interestEarned: 12724.62 }], [{ goal: 1200, current: 0, rate: 0, years: 1 }, { monthly: 100, totalDeposits: 1200, interestEarned: 0 }]]),
  T("salary-calculator", "Hourly ↔ Annual Salary", "business", "Convert pay between hourly, daily, weekly, monthly and yearly.", [nf("amount", 25), ch("per", ["hour", "day", "week", "month", "year"]), nf("hours_per_week", 40), nf("weeks_per_year", 52)],
    (i) => { const h = N(i.hours_per_week, 40), w = N(i.weeks_per_year, 52), hourly = N(i.amount) / PER[S(i.per, "hour")](h, w); return Object.fromEntries(Object.keys(PER).map((k) => [k, money(hourly * PER[k](h, w))])); },
    [[{ amount: 25, per: "hour" }, { hour: 25, day: 200, week: 1000, month: 4333.33, year: 52000 }], [{ amount: 60000, per: "year", hours_per_week: 37.5, weeks_per_year: 48 }, { hour: 33.33, day: 250, week: 1250, month: 5000, year: 60000 }]]),
  T("freelance-rate-calculator", "Freelance Rate Calculator", "business", "The hourly and day rate to charge for a target take-home income.", [nf("income", 60000, { label: "Take-home income per year" }), nf("expenses", 6000, { label: "Business expenses per year" }), nf("tax", 25, { label: "Tax %" }), nf("billable_hours", 25, { label: "Billable hours per week" }), nf("weeks_off", 6, { label: "Weeks off per year" })],
    (i) => {
      const tax = N(i.tax) / 100; if (tax >= 1) throw new UserError("Tax must be under 100%");
      const gross = (N(i.income) + N(i.expenses)) / (1 - tax), hours = N(i.billable_hours, 25) * (52 - N(i.weeks_off)); if (hours <= 0) throw new UserError("No billable hours left");
      return { grossRevenueNeeded: money(gross), billableHoursPerYear: hours, hourlyRate: money(gross / hours), dayRate: money((gross / hours) * 8) };
    },
    [[{ income: 60000, expenses: 6000, tax: 25, billable_hours: 25, weeks_off: 6 }, { grossRevenueNeeded: 88000, billableHoursPerYear: 1150, hourlyRate: 76.52, dayRate: 612.17 }]]),
  T("discount-calculator", "Discount Calculator", "business", "Price after a discount (and an optional extra discount and sales tax).", [nf("price", 80), nf("discount", 25, { label: "Discount %" }), nf("extra", 0, { label: "Extra discount %" }), nf("tax", 0, { label: "Sales tax %" })],
    (i) => { const p = N(i.price), after = p * (1 - N(i.discount) / 100) * (1 - N(i.extra) / 100), total = after * (1 + N(i.tax) / 100); return { finalPrice: money(total), youSave: money(p - after), effectiveDiscountPercent: r2((1 - after / p) * 100, 2) }; },
    [[{ price: 80, discount: 25 }, { finalPrice: 60, youSave: 20, effectiveDiscountPercent: 25 }], [{ price: 100, discount: 20, extra: 10, tax: 8 }, { finalPrice: 77.76, youSave: 28, effectiveDiscountPercent: 28 }]]),
  T("tip-calculator", "Tip Calculator", "business", "Tip, total and each person's share.", [nf("bill", 84.5), nf("tip", 18, { label: "Tip %" }), nf("people", 1)],
    (i) => { const b = N(i.bill), tip = (b * N(i.tip, 15)) / 100, p = Math.max(1, N(i.people, 1)); return { tip: money(tip), total: money(b + tip), perPerson: money((b + tip) / p) }; },
    [[{ bill: 84.5, tip: 18, people: 1 }, { tip: 15.21, total: 99.71, perPerson: 99.71 }], [{ bill: 120, tip: 20, people: 4 }, { tip: 24, total: 144, perPerson: 36 }]]),
  T("split-bill", "Split Bill Calculator", "business", "Split a bill with tax and tip; shares are rounded to the cent and add up exactly.", [nf("total", 100), nf("people", 3), nf("tip", 0, { label: "Tip %" }), nf("tax", 0, { label: "Tax %" })],
    (i) => {
      const p = Math.max(1, Math.floor(N(i.people, 2))), cents = Math.round(N(i.total) * (1 + N(i.tax) / 100) * (1 + N(i.tip) / 100) * 100), base = Math.floor(cents / p), extra = cents - base * p;
      return { grandTotal: cents / 100, shares: Array.from({ length: p }, (_, k) => (base + (k < extra ? 1 : 0)) / 100) };
    },
    [[{ total: 100, people: 3 }, { grandTotal: 100, shares: [33.34, 33.33, 33.33] }], [{ total: 80, people: 2, tip: 15, tax: 10 }, { grandTotal: 101.2, shares: [50.6, 50.6] }]]),
  T("unit-price", "Unit Price Comparison", "business", "Which pack is the better deal: one option per line, like \"3.49 for 500 g\".", [long("options", "3.49 for 500 g\n5.99 for 1 kg\n0.99 for 100 g")],
    (i) => {
      const rows = S(i.options).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
        const m = l.match(/^\$?([\d.,]+)\s*(?:for|\/|per|@)?\s*([\d.,]+)\s*([^\d\s].*)$/i); if (!m) throw new UserError("{m}", { m: `Write each option like "3.49 for 500 g": ${l}` });
        const price = Number(m[1].replace(/,/g, "")), q = Number(m[2].replace(/,/g, "")), u = m[3].trim(), isCount = /^(x|pcs?|pieces?|items?|units?|ct|count|pack|rolls?|sheets?|each)$/i.test(u);
        const kind = isCount ? "count" : unit(u).cat, base = isCount ? q : convert(q, u, kind === "mass" ? "kg" : kind === "volume" ? "L" : kind === "length" ? "m" : u);
        return { l, price, kind, per: price / base, unit: isCount ? "each" : kind === "mass" ? "kg" : kind === "volume" ? "L" : kind === "length" ? "m" : u };
      });
      if (new Set(rows.map((r) => r.kind)).size > 1) throw new UserError("Compare like with like (all weights, all volumes or all counts)");
      const best = Math.min(...rows.map((r) => r.per));
      return rows.map((r) => `${r.l}: ${r.per.toFixed(r.per < 1 ? 4 : 2)} per ${r.unit}${r.per === best ? "  ← best" : `  (+${Math.round((r.per / best - 1) * 100)}%)`}`).join("\n");
    },
    [[{ options: "3.49 for 500 g\n5.99 for 1 kg\n0.99 for 100 g" }, "3.49 for 500 g: 6.98 per kg  (+17%)\n5.99 for 1 kg: 5.99 per kg  ← best\n0.99 for 100 g: 9.90 per kg  (+65%)"],
      [{ options: "12 for 24 rolls\n5 for 8 rolls" }, "12 for 24 rolls: 0.5000 per each  ← best\n5 for 8 rolls: 0.6250 per each  (+25%)"]]),
  T("electricity-cost-calculator", "Electricity Cost Calculator", "business", "Energy use and running cost of an appliance.", [nf("watts", 1500), nf("hours_per_day", 3), nf("price", 0.15, { label: "Price per kWh" }), nf("days", 30)],
    (i) => { const kwh = (N(i.watts) * N(i.hours_per_day)) / 1000, p = N(i.price); return { kWhPerDay: r2(kwh, 3), costPerDay: money(kwh * p), costForPeriod: money(kwh * p * N(i.days, 30)), costPerYear: money(kwh * p * 365) }; },
    [[{ watts: 1500, hours_per_day: 3, price: 0.15, days: 30 }, { kWhPerDay: 4.5, costPerDay: 0.68, costForPeriod: 20.25, costPerYear: 246.38 }]]),
  T("fuel-cost-calculator", "Fuel Cost Calculator", "business", "Fuel used and cost of a trip.", [nf("distance", 300), ch("distance_unit", ["km", "mi"]), nf("economy", 7, { label: "Fuel economy" }), ch("economy_unit", ["L/100km", "mpg", "ukmpg", "km/L"]), nf("price", 1.8, { label: "Fuel price per litre" })],
    (i) => {
      const km = convert(N(i.distance), S(i.distance_unit, "km"), "km"), l100 = convert(need(i.economy, "Economy"), S(i.economy_unit, "L/100km"), "L/100km"), litres = (km * l100) / 100;
      return { litres: r2(litres, 2), usGallons: r2(litres / 3.785411784, 2), cost: money(litres * N(i.price)), costPerKm: r2((litres * N(i.price)) / km, 3) };
    },
    [[{ distance: 300, distance_unit: "km", economy: 7, economy_unit: "L/100km", price: 1.8 }, { litres: 21, usGallons: 5.55, cost: 37.8, costPerKm: 0.126 }], [{ distance: 100, distance_unit: "mi", economy: 30, economy_unit: "mpg", price: 1 }, { litres: 12.62, usGallons: 3.33, cost: 12.62, costPerKm: 0.078 }]]),
  T("pace-calculator", "Running Pace Calculator", "time", "Pace from distance and time, finish time from pace, or distance from time and pace.", [ch("find", ["pace", "time", "distance"]), nf("distance", 10), ch("unit", ["km", "mi"]), txt("time", "50:00", { hint: "h:mm:ss" }), txt("pace", "5:00", { hint: "min:sec per unit" })],
    (i) => {
      const f = S(i.find, "pace"), u = S(i.unit, "km"), other = u === "km" ? "mi" : "km", k = convert(1, other, u);
      let d = N(i.distance), t = 0, p = 0;
      if (f === "pace") (t = parseClock(i.time)), (p = t / d);
      else if (f === "time") (p = parseClock(i.pace)), (t = p * d);
      else (t = parseClock(i.time)), (p = parseClock(i.pace)), (d = t / p);
      return { distance: `${r2(d, 3)} ${u}`, time: hms(t), pace: `${paceStr(p)} /${u}`, [`pacePer${other}`]: `${paceStr(p * k)} /${other}`, speed: `${r2((d / t) * 3600, 2)} ${u}/h` };
    },
    [[{ find: "pace", distance: 10, unit: "km", time: "50:00" }, { distance: "10 km", time: "0:50:00", pace: "5:00 /km", pacePermi: "8:03 /mi", speed: "12 km/h" }],
      [{ find: "time", distance: 26.2188, unit: "mi", pace: "8:00" }, { distance: "26.219 mi", time: "3:29:45", pace: "8:00 /mi", pacePerkm: "4:58 /km", speed: "7.5 mi/h" }], [{ find: "distance", unit: "km", time: "1:00:00", pace: "6:00" }, { distance: "10 km", time: "1:00:00", pace: "6:00 /km", pacePermi: "9:39 /mi", speed: "10 km/h" }]]),
  T("bmi-calculator", "BMI Calculator", "number", "Body-mass index, its WHO category and the healthy weight range for your height.", [nf("weight", 70), nf("height", 175), ch("units", ["metric (kg, cm)", "imperial (lb, in)"])],
    (i) => {
      const imp = S(i.units).startsWith("imperial"), kg = imp ? N(i.weight) * 0.45359237 : N(i.weight), m = (imp ? N(i.height) * 2.54 : N(i.height)) / 100; if (m <= 0 || kg <= 0) throw new UserError("Enter weight and height");
      const b = kg / m ** 2, lo = 18.5 * m * m, hi = 24.9 * m * m, w = (x: number) => (imp ? `${r2(x / 0.45359237, 1)} lb` : `${r2(x, 1)} kg`);
      return { bmi: r2(b, 1), category: BMI_CAT(b), healthyRange: `${w(lo)} – ${w(hi)}` };
    },
    [[{ weight: 70, height: 175 }, { bmi: 22.9, category: "Healthy weight", healthyRange: "56.7 kg – 76.3 kg" }], [{ weight: 220, height: 70, units: "imperial (lb, in)" }, { bmi: 31.6, category: "Obesity class I", healthyRange: "128.9 lb – 173.5 lb" }]]),
  T("calorie-calculator", "Calorie Calculator (TDEE)", "number", "Daily calorie needs (Mifflin–St Jeor BMR × activity), with targets to lose or gain.", [ch("sex", ["female", "male"]), nf("age", 30), nf("weight", 70, { label: "Weight (kg)" }), nf("height", 170, { label: "Height (cm)" }), ch("activity", Object.keys(ACT), "moderate (3-5 days/week)")],
    (i) => {
      const bmr = 10 * N(i.weight) + 6.25 * N(i.height) - 5 * N(i.age) + (S(i.sex) === "male" ? 5 : -161), tdee = bmr * (ACT[S(i.activity, "moderate (3-5 days/week)")] ?? 1.55);
      return { bmr: Math.round(bmr), maintain: Math.round(tdee), mildLoss: Math.round(tdee - 250), loss: Math.round(tdee - 500), gain: Math.round(tdee + 500) };
    },
    [[{ sex: "male", age: 30, weight: 80, height: 180, activity: "sedentary" }, { bmr: 1780, maintain: 2136, mildLoss: 1886, loss: 1636, gain: 2636 }], [{ sex: "female", age: 40, weight: 60, height: 165, activity: "moderate (3-5 days/week)" }, { bmr: 1270, maintain: 1969, mildLoss: 1719, loss: 1469, gain: 2469 }]]),
  T("average-calculator", "Average Calculator", "number", "Mean, median, mode, range, standard deviation and more for a list of numbers.", [long("numbers", "4 8 15 16 23 42")],
    (i) => {
      const a = nums(i.numbers); if (!a.length) throw new UserError("Enter some numbers");
      const n = a.length, s = [...a].sort((x, y) => x - y), sum = a.reduce((x, y) => x + y, 0), mean = sum / n, ss = a.reduce((x, y) => x + (y - mean) ** 2, 0);
      const counts = new Map<number, number>(); a.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1)); const top = Math.max(...counts.values());
      return { count: n, sum: fmtNum(sum), mean: fmtNum(mean), median: fmtNum(n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2), mode: top > 1 ? [...counts].filter(([, c]) => c === top).map(([x]) => x) : "none", min: s[0], max: s[n - 1], range: fmtNum(s[n - 1] - s[0]),
        stdDevPopulation: fmtNum(Math.sqrt(ss / n), 8), stdDevSample: n > 1 ? fmtNum(Math.sqrt(ss / (n - 1)), 8) : "n/a", ...(s[0] > 0 && { geometricMean: fmtNum(Math.exp(a.reduce((x, y) => x + Math.log(y), 0) / n), 8), harmonicMean: fmtNum(n / a.reduce((x, y) => x + 1 / y, 0), 8) }) };
    },
    [[{ numbers: "4 8 15 16 23 42" }, { count: 6, sum: "108", mean: "18", median: "15.5", mode: "none", min: 4, max: 42, range: "38", stdDevPopulation: "12.315302", stdDevSample: "13.490738", geometricMean: "13.965497", harmonicMean: "10.499524" }],
      [{ numbers: "2, 2, -3, 5" }, { count: 4, sum: "6", mean: "1.5", median: "2", mode: [2], min: -3, max: 5, range: "8", stdDevPopulation: "2.8722813", stdDevSample: "3.3166248" }]]),
  T("weighted-average", "Weighted Average", "number", "Weighted mean of value/weight pairs, one per line (e.g. grades and credits).", [long("pairs", "90 3\n80 4\n70 2")],
    (i) => {
      const rows = S(i.pairs).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const p = l.split(/[\s,;:x×*]+/).map(Number); if (p.length !== 2 || p.some((x) => !Number.isFinite(x))) throw new UserError("{m}", { m: `Write "value weight" per line: ${l}` }); return p; });
      const w = rows.reduce((a, [, x]) => a + x, 0); if (!w) throw new UserError("Weights add up to zero");
      return { weightedAverage: fmtNum(r2(rows.reduce((a, [v, x]) => a + v * x, 0) / w, 6)), totalWeight: w, plainAverage: fmtNum(r2(rows.reduce((a, [v]) => a + v, 0) / rows.length, 6)) };
    },
    [[{ pairs: "90 3\n80 4\n70 2" }, { weightedAverage: "81.111111", totalWeight: 9, plainAverage: "80" }], [{ pairs: "4.0, 0.5\n3.0, 0.5" }, { weightedAverage: "3.5", totalWeight: 1, plainAverage: "3.5" }]]),
  T("factorial-calculator", "Factorial Calculator", "number", "Exact n! for any n up to 10,000, with digit count and trailing zeros.", [nf("n", 20)],
    (i) => {
      const n = N(i.n, 0); if (!Number.isInteger(n) || n < 0 || n > 10000) throw new UserError("n must be a whole number from 0 to 10,000");
      let f = 1n; for (let k = 2n; k <= BigInt(n); k++) f *= k;
      let z = 0; for (let p = 5; p <= n; p *= 5) z += Math.floor(n / p);
      const s = f.toString(); return { factorial: s.length > 2000 ? `${s.slice(0, 40)}…${s.slice(-40)}` : s, digits: s.length, trailingZeros: z };
    },
    [[{ n: 20 }, { factorial: "2432902008176640000", digits: 19, trailingZeros: 4 }], [{ n: 0 }, { factorial: "1", digits: 1, trailingZeros: 0 }], [{ n: 1000 }, (o) => (o as { digits: number; trailingZeros: number }).digits === 2568 && (o as { trailingZeros: number }).trailingZeros === 249]]),
  T("fraction-calculator", "Fraction Calculator", "number", "Exact arithmetic on fractions and mixed numbers: 1/2 + 3/4, 2 1/3 * 3/7, (1/2)^3.", [txt("expr", "1/2 + 3/4")],
    (i) => {
      const [a, b] = fracEval(S(i.expr)), whole = a / b, rem = (a < 0n ? -a : a) % b;
      return { fraction: b === 1n ? `${a}` : `${a}/${b}`, mixed: b === 1n || whole === 0n ? (b === 1n ? `${a}` : `${a}/${b}`) : `${whole} ${rem}/${b}`, decimal: fmtNum(Number(a) / Number(b)) };
    },
    [[{ expr: "1/2 + 3/4" }, { fraction: "5/4", mixed: "1 1/4", decimal: "1.25" }], [{ expr: "2 1/3 * 3/7" }, { fraction: "1", mixed: "1", decimal: "1" }], [{ expr: "-(1/3) - 1/6" }, { fraction: "-1/2", mixed: "-1/2", decimal: "-0.5" }], [{ expr: "(2/3)^-2 + 0.25" }, { fraction: "5/2", mixed: "2 1/2", decimal: "2.5" }]]),
  T("gcd-lcm", "GCD & LCM Calculator", "number", "Greatest common divisor and least common multiple of whole numbers of any size.", [txt("numbers", "12, 18, 30")],
    (i) => {
      const a = S(i.numbers).split(/[\s,;]+/).filter(Boolean).map((x) => { if (!/^-?\d+$/.test(x)) throw new UserError("{m}", { m: `"${x}" isn't a whole number` }); return BigInt(x); }); if (a.length < 2) throw new UserError("Enter at least two numbers");
      const g = a.reduce((x, y) => gcd(x, y)), l = a.reduce((x, y) => (x === 0n || y === 0n ? 0n : ((x < 0n ? -x : x) / gcd(x, y)) * (y < 0n ? -y : y)));
      return { gcd: g.toString(), lcm: l.toString() };
    },
    [[{ numbers: "12, 18, 30" }, { gcd: "6", lcm: "180" }], [{ numbers: "1071 462" }, { gcd: "21", lcm: "23562" }], [{ numbers: "123456789012345678901234567890 987654321098765432109876543210" }, { gcd: "9000000000900000000090", lcm: "13548070124980948012498094801236261410" }]]),
  T("proportion-calculator", "Proportion Calculator", "number", "Solve a/b = c/x for x (rule of three).", [nf("a", 3), nf("b", 9), nf("c", 5)],
    (i) => { const a = need(i.a, "a"); if (!a) throw new UserError("a can't be zero"); const x = (need(i.b, "b") * need(i.c, "c")) / a; return `${fmtNum(a)}/${fmtNum(N(i.b))} = ${fmtNum(N(i.c))}/x → x = ${fmtNum(x)}`; },
    [[{ a: 3, b: 9, c: 5 }, "3/9 = 5/x → x = 15"], [{ a: 4, b: 10, c: 7 }, "4/10 = 7/x → x = 17.5"]]),
  T("quadratic-solver", "Quadratic Equation Solver", "number", "Roots (real or complex), discriminant and vertex of ax² + bx + c = 0.", [nf("a", 1), nf("b", -3), nf("c", 2)],
    (i) => {
      const a = need(i.a, "a"), b = need(i.b, "b"), c = need(i.c, "c");
      if (!a) { if (!b) throw new UserError("Not an equation in x"); return { roots: [fmtNum(-c / b)], note: "linear (a = 0)" }; }
      const d = b * b - 4 * a * c, v = { x: fmtNum(-b / (2 * a)), y: fmtNum(c - (b * b) / (4 * a)) };
      if (d >= 0) { const q = -(b + Math.sign(b || 1) * Math.sqrt(d)) / 2, r1 = q / a, r2_ = q ? c / q : -r1; return { discriminant: fmtNum(d), roots: [...new Set([r1, r2_].sort((x, y) => x - y).map((x) => fmtNum(x + 0)))], vertex: v }; } // stable form
      const re = fmtNum(-b / (2 * a)), im = fmtNum(Math.sqrt(-d) / (2 * Math.abs(a)));
      return { discriminant: fmtNum(d), roots: [`${re} - ${im}i`, `${re} + ${im}i`], vertex: v };
    },
    [[{ a: 1, b: -3, c: 2 }, { discriminant: "1", roots: ["1", "2"], vertex: { x: "1.5", y: "-0.25" } }], [{ a: 1, b: 2, c: 5 }, { discriminant: "-16", roots: ["-1 - 2i", "-1 + 2i"], vertex: { x: "-1", y: "4" } }], [{ a: 1, b: -2, c: 1 }, { discriminant: "0", roots: ["1"], vertex: { x: "1", y: "0" } }], [{ a: 0, b: 2, c: -4 }, { roots: ["2"], note: "linear (a = 0)" }]]),
  T("ratio-calculator", "Ratio Calculator", "number", "Simplify a ratio (1920:1080 → 16:9) and scale it to a new first or second value.", [txt("ratio", "1920:1080"), nf("scale_a", undefined, { label: "New first value" }), nf("scale_b", undefined, { label: "New second value" })],
    (i) => {
      const p = S(i.ratio).split(/[:/x×,\s]+/).filter(Boolean).map(Number); if (p.length !== 2 || p.some((x) => !(x > 0))) throw new UserError("Write a ratio like 16:9");
      const k = 10 ** Math.max(...p.map((x) => (String(x).split(".")[1] ?? "").length)), g = Number(gcd(BigInt(Math.round(p[0] * k)), BigInt(Math.round(p[1] * k))));
      const out: Record<string, unknown> = { simplified: `${Math.round(p[0] * k) / g}:${Math.round(p[1] * k) / g}`, decimal: fmtNum(r2(p[0] / p[1], 6)) };
      if (Number.isFinite(N(i.scale_a, NaN))) out.scaled = `${fmtNum(N(i.scale_a))}:${fmtNum(r2((N(i.scale_a) * p[1]) / p[0], 4))}`;
      else if (Number.isFinite(N(i.scale_b, NaN))) out.scaled = `${fmtNum(r2((N(i.scale_b) * p[0]) / p[1], 4))}:${fmtNum(N(i.scale_b))}`;
      return out;
    },
    [[{ ratio: "1920:1080" }, { simplified: "16:9", decimal: "1.777778" }], [{ ratio: "16:9", scale_a: 1280 }, { simplified: "16:9", decimal: "1.777778", scaled: "1280:720" }], [{ ratio: "1.5:2.25", scale_b: 9 }, { simplified: "2:3", decimal: "0.666667", scaled: "6:9" }]]),
  T("resolution-calculator", "Resolution Calculator", "design", "Megapixels, aspect ratio, standard name and pixel density of a screen or image size.", [nf("width", 3840), nf("height", 2160), nf("diagonal", 27, { label: "Diagonal (inches, optional)" })],
    (i) => {
      const w = need(i.width, "Width"), h = need(i.height, "Height"), g = Number(gcd(BigInt(Math.round(w)), BigInt(Math.round(h)))), d = N(i.diagonal, 0);
      const NAMES: Record<string, string> = { "640x480": "VGA", "1280x720": "HD (720p)", "1366x768": "WXGA", "1920x1080": "Full HD (1080p)", "2560x1440": "QHD (1440p)", "3440x1440": "UWQHD", "3840x2160": "4K UHD", "4096x2160": "DCI 4K", "5120x2880": "5K", "7680x4320": "8K UHD" };
      const ppi = d > 0 ? Math.hypot(w, h) / d : 0;
      return { megapixels: r2((w * h) / 1e6, 2), aspectRatio: `${w / g}:${h / g}`, name: NAMES[`${w}x${h}`] ?? "—", pixels: w * h, ...(d > 0 && { ppi: r2(ppi, 1), dotPitchMm: r2(25.4 / ppi, 4), widthInches: r2((d * w) / Math.hypot(w, h), 2), heightInches: r2((d * h) / Math.hypot(w, h), 2) }) };
    },
    [[{ width: 3840, height: 2160, diagonal: 27 }, { megapixels: 8.29, aspectRatio: "16:9", name: "4K UHD", pixels: 8294400, ppi: 163.2, dotPitchMm: 0.1557, widthInches: 23.53, heightInches: 13.24 }], [{ width: 1080, height: 1350 }, { megapixels: 1.46, aspectRatio: "4:5", name: "—", pixels: 1458000 }]]),
  T("util.dice", "Roll Dice", "number", "Roll N dice with S sides (or write dice notation like 3d6+2).", [nf("count", 2), nf("sides", 6), txt("notation", "", { hint: "optional, e.g. 4d6+1" })],
    (i) => {
      const m = S(i.notation).trim().toLowerCase().match(/^(\d*)d(\d+)\s*([+-]\s*\d+)?$/);
      if (S(i.notation).trim() && !m) throw new UserError("Write dice like 3d6 or 2d20+5");
      const n = m ? Number(m[1] || 1) : N(i.count, 1), s = m ? Number(m[2]) : N(i.sides, 6), mod = m?.[3] ? Number(m[3].replace(/\s/g, "")) : 0;
      if (n < 1 || n > 1000 || s < 2 || s > 1e6) throw new UserError("1–1000 dice with 2+ sides");
      const rolls = Array.from({ length: n }, () => randInt(s) + 1);
      return { rolls, total: rolls.reduce((a, b) => a + b, 0) + mod, ...(mod && { modifier: mod }) };
    },
    [[{ count: 1000, sides: 6 }, (o) => { const r = (o as { rolls: number[] }).rolls; return r.length === 1000 && r.every((x) => x >= 1 && x <= 6) && new Set(r).size === 6; }], [{ notation: "3d4+10" }, (o) => { const x = o as { rolls: number[]; total: number; modifier: number }; return x.rolls.length === 3 && x.modifier === 10 && x.total === x.rolls.reduce((a, b) => a + b) + 10; }]]),
  T("util.random-number", "Random Integers", "number", "N random integers in [min, max], optionally without repeats.", [nf("min", 1), nf("max", 100), nf("count", 1), bool("unique", false, { label: "No repeats" })],
    (i) => {
      const lo = Math.ceil(N(i.min, 1)), hi = Math.floor(N(i.max, 100)), n = Math.min(10000, Math.max(1, N(i.count, 1))), span = hi - lo + 1;
      if (span < 1) throw new UserError("max must be ≥ min"); if (i.unique && n > span) throw new UserError("Only {a0} distinct numbers in that range", { a0: span });
      if (span > 2 ** 32) throw new UserError("Range too large");
      if (!i.unique) return Array.from({ length: n }, () => lo + randInt(span)).join("\n");
      const seen = new Set<number>(); while (seen.size < n) seen.add(lo + randInt(span)); return [...seen].join("\n");
    },
    [[{ min: 1, max: 10, count: 10, unique: true }, (o) => String(o).split("\n").map(Number).sort((a, b) => a - b).join() === "1,2,3,4,5,6,7,8,9,10"], [{ min: -5, max: -3, count: 300 }, (o) => String(o).split("\n").every((x) => +x >= -5 && +x <= -3)]]),
  T("random-name", "Random Name Generator", "text", "Random full names from a varied, international list.", [nf("count", 5)],
    (i) => shuffle(Array.from({ length: Math.min(200, Math.max(1, N(i.count, 5))) }, () => `${pick(FIRST)} ${pick(LAST)}`)).join("\n"),
    [[{ count: 20 }, (o) => String(o).split("\n").length === 20 && String(o).split("\n").every((n) => FIRST.includes(n.split(" ")[0]) && LAST.includes(n.split(" ")[1]))]]),
];
