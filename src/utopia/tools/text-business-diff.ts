import { lines, tool, type Field, type Inputs, type Tool } from "./kit";
import { ibanValid } from "./text-business-biz";

// Diffs (Myers' O(ND) algorithm) and PII redaction.
type Op<T> = ["=" | "-" | "+", T];
/** Shortest edit script between two sequences. Each step keeps only its band of diagonals, so memory is O(D²), not O(N·D). */
export function myers<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean = (x, y) => x === y): Op<T>[] {
  const n = a.length, m = b.length, trace: Int32Array[] = [];
  const pick = (d: number, k: number) => { const P = trace[d - 1], at = (kk: number) => P[kk + d - 1]; return k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1; };
  search: for (let d = 0; d <= n + m; d++) {
    const V = new Int32Array(2 * d + 1); // V[k + d] = furthest x on diagonal k after d edits
    for (let k = -d; k <= d; k += 2) {
      let x = d === 0 ? 0 : pick(d, k) === k + 1 ? trace[d - 1][k + d] : trace[d - 1][k + d - 2] + 1, y = x - k;
      while (x < n && y < m && eq(a[x], b[y])) x++, y++;
      V[k + d] = x;
      if (x >= n && y >= m) { trace.push(V); break search; }
    }
    trace.push(V);
  }
  const out: Op<T>[] = [];
  let x = n, y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const k = x - y, pk = pick(d, k), px = trace[d - 1][pk + d - 1], py = px - pk;
    while (x > px && y > py) out.push(["=", a[--x]]), y--;
    if (pk === k + 1) out.push(["+", b[--y]]);
    else out.push(["-", a[--x]]);
  }
  while (x > 0) out.push(["=", a[--x]]);
  return out.reverse();
}

const body = (s: string) => lines(s.replace(/\r?\n$/, ""));
/** GNU-style unified diff with 3 lines of context. */
export function unified(a: string, b: string, la = "a", lb = "b", ctx = 3) {
  const A = a === "" ? [] : body(a), B = b === "" ? [] : body(b), ops = myers(A, B), ch = ops.flatMap((o, k) => (o[0] === "=" ? [] : [k]));
  if (!ch.length) return "No differences.";
  const groups: [number, number][] = [];
  for (const c of ch) { const g = groups[groups.length - 1]; if (g && c - g[1] <= 2 * ctx) g[1] = c; else groups.push([c, c]); }
  const range = (start: number, count: number) => (count === 1 ? `${start + 1}` : `${count ? start + 1 : start},${count}`);
  const out = [`--- ${la}`, `+++ ${lb}`];
  for (const [s, e] of groups) {
    const from = Math.max(0, s - ctx), to = Math.min(ops.length - 1, e + ctx), before = ops.slice(0, from), part = ops.slice(from, to + 1);
    const os = before.filter((o) => o[0] !== "+").length, ns = before.filter((o) => o[0] !== "-").length;
    out.push(`@@ -${range(os, part.filter((o) => o[0] !== "+").length)} +${range(ns, part.filter((o) => o[0] !== "-").length)} @@`, ...part.map(([t, l]) => `${t === "=" ? " " : t}${l}`));
  }
  return out.join("\n");
}

// Structural diff: JSON by path; anything else token by token, so re-indentation and spacing don't count as changes.
const show = (v: unknown) => JSON.stringify(v);
function jsonDiff(a: unknown, b: unknown, path = "$", out: string[] = []) {
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
  if (obj(a) && obj(b) && Array.isArray(a) === Array.isArray(b)) {
    const keys = Array.isArray(a) ? Array.from({ length: Math.max(a.length, (b as unknown as unknown[]).length) }, (_, i) => String(i)) : [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const p = Array.isArray(a) ? `${path}[${k}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${show(k)}]`;
      if (!(k in b)) out.push(`- ${p}: ${show(a[k as keyof typeof a])}`);
      else if (!(k in a)) out.push(`+ ${p}: ${show(b[k as keyof typeof b])}`);
      else jsonDiff(a[k as keyof typeof a], b[k as keyof typeof b], p, out);
    }
  } else if (show(a) !== show(b)) out.push(`~ ${path}: ${show(a)} → ${show(b)}`);
  return out;
}
const parseJson = (s: string) => { try { return { ok: true, v: JSON.parse(s) as unknown }; } catch { return { ok: false, v: undefined }; } };
function structural(a: string, b: string, display: string) {
  const ja = parseJson(a), jb = parseJson(b);
  if (ja.ok && jb.ok) return jsonDiff(ja.v, jb.v).join("\n") || "No differences (only formatting changed).";
  if (display === "inline") {
    const tok = (s: string) => s.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [], ops = myers(tok(a), tok(b));
    if (ops.every((o) => o[0] === "=")) return "No differences (only formatting changed).";
    const out: string[] = [];
    for (let k = 0; k < ops.length; ) {
      const t = ops[k][0], run: string[] = [];
      while (k < ops.length && ops[k][0] === t) run.push(ops[k++][1]);
      out.push(t === "=" ? run.join(" ") : t === "-" ? `[-${run.join(" ")}-]` : `{+${run.join(" ")}+}`);
    }
    return out.join(" ");
  }
  const norm = (s: string) => body(s).map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean), ops = myers(norm(a), norm(b));
  if (ops.every((o) => o[0] === "=")) return "No differences (only formatting changed).";
  const rows: [string, string, string][] = [];
  for (let k = 0; k < ops.length; ) {
    if (ops[k][0] === "=") { if (display === "side-by-side-show-both") rows.push([ops[k][1], " ", ops[k][1]]); k++; continue; }
    const del: string[] = [], ins: string[] = [];
    while (k < ops.length && ops[k][0] !== "=") (ops[k][0] === "-" ? del : ins).push(ops[k++][1]);
    for (let j = 0; j < Math.max(del.length, ins.length); j++) rows.push([del[j] ?? "", del[j] === undefined ? ">" : ins[j] === undefined ? "<" : "|", ins[j] ?? ""]);
  }
  const w = Math.min(60, Math.max(...rows.map((r) => r[0].length)));
  return rows.map(([l, m, r]) => `${l.padEnd(w)} ${m} ${r}`.trimEnd()).join("\n");
}

// Redaction: each kind is found, validated (Luhn for cards, mod-97 for IBANs) and masked.
const luhn = (d: string) => { let s = 0; for (let i = 0; i < d.length; i++) { let x = +d[d.length - 1 - i]; if (i % 2) x = x * 2 > 9 ? x * 2 - 9 : x * 2; s += x; } return s % 10 === 0; };
const KINDS: Record<string, [RegExp, (m: string) => string | false]> = {
  email: [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, (m) => m],
  iban: [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{1,4}){2,8}\b/g, (m) => { const g = m.split(" "); for (let k = g.length; k >= 2; k--) if (ibanValid(g.slice(0, k).join(""))) return g.slice(0, k).join(" "); return false; }],
  card: [/\b\d(?:[ -]?\d){12,18}\b/g, (m) => (luhn(m.replace(/\D/g, "")) ? m : false)],
  ssn: [/\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g, (m) => m],
  ipv4: [/\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g, (m) => m],
  phone: [/\+?\(?\d[\d\s().-]{5,}\d/g, (m) => { const n = m.replace(/\D/g, "").length; return n >= 7 && n <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(m.trim()) ? m : false; }],
};
export function redact(s: string, kinds: string[], style: string, find = "") {
  const mask = (label: string, m: string) => (style === "block" ? m.replace(/\S/g, "█") : `[${label.toUpperCase()}]`);
  let out = s;
  for (const k of Object.keys(KINDS)) {
    if (!kinds.includes(k)) continue;
    const [re, ok] = KINDS[k];
    out = out.replace(re, (m) => { const hit = ok(m); return hit === false ? m : mask(k, hit) + m.slice(hit.length); });
  }
  if (find.trim()) out = out.replace(new RegExp(find.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => mask("redacted", m));
  return out;
}

const TWO: Field[] = [{ name: "a", label: "Original", kind: "long" }, { name: "b", label: "Changed", kind: "long" }];
const S = (i: Inputs, k: string) => String(i[k] ?? "");

export const tools: Tool[] = [
  tool({
    id: "text.diff", name: "Diff Two Texts", summary: "Show what changed between two texts as a unified diff.", group: "text", in: TWO,
    run: (i) => unified(S(i, "a"), S(i, "b")),
    tests: [
      [{ a: "a\nb\nc", b: "a\nB\nc" }, "--- a\n+++ b\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c"],
      [{ a: "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n14\n15", b: "1\n2\nthree\n4\n5\n6\n7\n8\n9\n10\n11\n12\n13\n15\n16\n" }, "--- a\n+++ b\n@@ -1,6 +1,6 @@\n 1\n 2\n-3\n+three\n 4\n 5\n 6\n@@ -11,5 +11,5 @@\n 11\n 12\n 13\n-14\n 15\n+16"],
      [{ a: "", b: "new" }, "--- a\n+++ b\n@@ -0,0 +1 @@\n+new"],
      [{ a: "same\n", b: "same" }, "No differences."],
    ],
  }),
  tool({
    id: "text.diff-structural", name: "Structural Diff", summary: "Compare two JSON documents by path, or code/text token by token, ignoring formatting-only changes.", group: "dev",
    in: [...TWO, { name: "display", kind: "choice", options: ["inline", "side-by-side", "side-by-side-show-both"], value: "inline" }],
    run: (i) => structural(S(i, "a"), S(i, "b"), String(i.display ?? "inline")),
    tests: [
      [{ a: '{"a":1,"b":[1,2],"c":{"d":true},"e f":0}', b: '{\n  "e f": 0,\n  "a": 2,\n  "b": [1, 2, 3],\n  "c": {}\n}' }, "~ $.a: 1 → 2\n+ $.b[2]: 3\n- $.c.d: true"],
      [{ a: "let x = 1;\nfoo( a,b )", b: "let  x = 2;\n  foo(a, b)", display: "inline" }, "let x = [-1-] {+2+} ; foo ( a , b )"],
      [{ a: "a\nb   c\nd\ne", b: "  a\nb c\nD", display: "side-by-side-show-both" }, "a     a\nb c   b c\nd   | D\ne   <"],
      [{ a: "if (x) {\n  y();\n}", b: "if (x) { y(); }", display: "inline" }, "No differences (only formatting changed)."],
    ],
  }),
  tool({
    id: "text.redact", name: "Redact Text (PII)", summary: "Mask emails, phone numbers, real card numbers, US SSNs, IPv4s, IBANs and any word you choose.", group: "text",
    in: [{ name: "text", kind: "long" }, { name: "kinds", value: "all", hint: "all, or e.g. email,phone,card,ssn,ipv4,iban" }, { name: "style", kind: "choice", options: ["label", "block"], value: "label" }, { name: "find", label: "Also hide this word/phrase" }],
    run: (i) => { const k = S(i, "kinds").toLowerCase().split(/[\s,]+/).filter(Boolean); return redact(S(i, "text"), !k.length || k.includes("all") ? Object.keys(KINDS) : k, String(i.style ?? "label"), S(i, "find")); },
    tests: [
      [{ text: "Mail a.b@c.co, card 4111 1111 1111 1111, not 4111 1111 1111 1112, ssn 123-45-6789, ip 10.0.0.1, iban GB82 WEST 1234 5698 7654 32 NOW, call +1 (555) 123-4567. Ask Bob.", kinds: "all", find: "bob" },
        "Mail [EMAIL], card [CARD], not 4111 1111 1111 1112, ssn [SSN], ip [IPV4], iban [IBAN] NOW, call [PHONE]. Ask [REDACTED]."],
      [{ text: "x@y.io 555-123-4567", kinds: "email", style: "block" }, "██████ 555-123-4567"],
    ],
  }),
];
