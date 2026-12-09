// CyberChef (Apache-2.0) operations as tools: one op module each (`cyberchef/src/core/operations/X.mjs`, resolved by
// metro.config.js / vitest.config.mts past the package's exports map), run with CyberChef's own Dish type conversions.
// Only ops whose imports are permissively licensed may be used (scripts/cc-licences.mts checks).
/* eslint-disable @typescript-eslint/no-explicit-any */
import "./buffer-global";
import Dish from "cyberchef/src/core/Dish.mjs";

// CyberChef's Utils adds enumerable Array.prototype methods; pdf.js (and for..in loops) refuse those: hide them.
for (const k of ["unique", "max", "min", "sum", "equals"]) { const d = Object.getOwnPropertyDescriptor(Array.prototype, k); if (d?.enumerable) Object.defineProperty(Array.prototype, k, { ...d, enumerable: false }); }

// In a page (web, the phones' DOM host) CyberChef writes to its web app's options: give it somewhere to write.
if (typeof window === "object") (window as any).app ??= { options: {}, alert: () => undefined };

type Op = new () => { run(input: any, args: any[]): any; args: any[]; inputType: string; outputType: string; presentType: string; present?(v: any, args: any[]): any };
/** Arg values by CyberChef arg name (case/space-insensitive); unnamed ones take CyberChef's defaults. */
export function args(op: InstanceType<Op>, named: Record<string, unknown> = {}) {
  const key = (s: string) => s.toLowerCase().replace(/\s/g, "");
  const by = new Map(Object.entries(named).map(([k, v]) => [key(k), v]));
  return op.args.map((a) => {
    const v = by.get(key(a.name));
    if (a.type === "toggleString") return v === undefined ? { string: a.string ?? "", option: a.option ?? a.toggleValues[0] } : typeof v === "string" ? { string: v, option: a.toggleValues[0] } : v;
    if (v !== undefined) return v;
    if (a.type === "option") return Array.isArray(a.value) ? a.value[a.defaultIndex ?? 0] : a.value;
    if (a.type === "argSelector") return Array.isArray(a.value) ? a.value[a.defaultIndex ?? 0]?.name ?? "" : a.value;
    if (a.type === "editableOption" || a.type === "editableOptionShort") return typeof a.value === "string" ? a.value : a.value[a.defaultIndex ?? 0].value;
    return a.value;
  });
}
/** Runs one op: text or bytes in, its presented output out (text, or bytes when the op returns a byte buffer). */
export async function chef(Op: Op, input: string | Uint8Array, named?: Record<string, unknown>): Promise<string | Uint8Array> {
  const op = new Op(), a = args(op, named);
  const dish = typeof input === "string" ? new Dish(input, Dish.STRING) : new Dish(input.slice().buffer, Dish.ARRAY_BUFFER);
  const out = await op.run(await dish.get(Dish.typeEnum(op.inputType)), a);
  const pres = op.present ? await op.present(out, a) : out, type = op.present ? op.presentType : op.outputType;
  if (type === "ArrayBuffer") return new Uint8Array(pres);
  if (type === "byteArray") return Uint8Array.from(pres);
  return new Dish(pres, Dish.typeEnum(type)).get(Dish.STRING) as Promise<string>;
}
