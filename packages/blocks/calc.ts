// A calculated field's formula ("round(qty * rate, 2)") as the calls the runtime already runs (ADR 0077, IN1). Numbers, field names, + - * / < > ==, ( ) and the functions below.
import { call } from "./levels";

const OP: Record<string, string> = { "+": "add", "-": "sub", "*": "mul", "/": "div", "<": "lt", ">": "gt", "==": "eq" };
/** The functions a formula may call, and the names of their arguments in the order written. */
const FN: Record<string, string[]> = { round: ["value", "digits"], if: ["condition", "then", "else"], percent: ["value", "total"], and: ["values"], not: ["value"], gt: ["a", "b"], lt: ["a", "b"], eq: ["a", "b"] };
const LEVEL = [["<", ">", "=="], ["+", "-"], ["*", "/"]];

/** The formula as a call tree; `ref(name)` says what a field name is (its value path, or its own formula). Throws a plain Error saying what is wrong. */
export function calc(src: string, ref: (name: string) => unknown): unknown {
  const t = src.match(/\d+\.?\d*|[A-Za-z_]\w*|==|[-+*/()<>,]/g) ?? [];
  if (t.join("") !== src.replace(/\s+/g, "")) throw new Error(`formula "${src}" has something I can't read; use numbers, field names, + - * / < > == and round(), if()`);
  let i = 0;
  const eat = (x: string) => (t[i] === x ? (i++, true) : false), need = (x: string) => { if (!eat(x)) throw new Error(`formula "${src}": expected ${x}`); };
  const level = (n: number): unknown => {
    if (n === LEVEL.length) return atom();
    let a = level(n + 1);
    for (let o = t[i]; LEVEL[n].includes(o); o = t[i]) { i++; a = call(OP[o], { a, b: level(n + 1) }); }
    return a;
  };
  const atom = (): unknown => {
    const x = t[i++];
    if (x === undefined) throw new Error(`formula "${src}" ends too soon`);
    if (x === "(") { const v = level(0); need(")"); return v; }
    if (x === "-") return call("sub", { a: 0, b: atom() });
    if (/^\d/.test(x)) return Number(x);
    if (!eat("(")) return ref(x);
    const names = FN[x];
    if (!names) throw new Error(`formula "${src}": unknown function ${x}; use ${Object.keys(FN).join(", ")}`);
    const args: unknown[] = [];
    if (!eat(")")) { do args.push(level(0)); while (eat(",")); need(")"); }
    return call(x, x === "and" ? { values: args } : Object.fromEntries(args.map((a, k) => [names[k], a])));
  };
  const out = level(0);
  if (i < t.length) throw new Error(`formula "${src}": unexpected ${t[i]}`);
  return out;
}
