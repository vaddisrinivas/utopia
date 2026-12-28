// Fuzzing the code that reads untrusted input: the app-file parser, check(), the expression engine, signatures and sync blobs.
// SECURITY.md counts a crafted file that hangs or crashes Utopia as a vulnerability, so every property here has a time cap:
// a case that takes longer than CAP fails, as does a throw that isn't the documented Error. More runs: FC_RUNS=20000 npx vitest run test/fuzz.test.ts
// A failure prints fast-check's seed and the shrunk input: turn it into a fixed case in test/fuzz-regressions.test.ts, then fix the source.
import { compile } from "../scripts/lib/catalog";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { evaluate, formatString, ROOT_SCOPE, type EvalContext } from "@utopia/a2ui/expressions";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { utopiaFunctions } from "@utopia/runtime/functions";
import { keygen, sign, verify } from "@utopia/spec/sign";
import { canon } from "@utopia/util/json";
import { open, seal, space2 } from "@utopia/runtime/session/sync";
import { parseText } from "@utopia/blocks/yaml";

const runs = Number(process.env.FC_RUNS) || 300;
const slow = Math.max(20, Math.round(runs / 5)); // ed25519 and AES-GCM cost real time per case
vi.setConfig({ testTimeout: 300_000 }); // a property over many cases
const CAP = Number(process.env.FUZZ_CAP_MS) || 2500; // one case, on a loaded runner: real work is a few ms; a hang is forever. 2500: spec 2 adds one compile pass, and the 250 MB case took 1.9 s on CI

/** Runs `f`, fails if it used more than the cap in CPU time (not wall time: a loaded machine must not fail it). A true infinite loop can't be interrupted here, so CI's job timeout is the backstop. */
class OverCap extends Error {}
export function capped<T>(f: () => T, ms = CAP): T {
  const t0 = process.cpuUsage(), out = f(), { user, system } = process.cpuUsage(t0), took = (user + system) / 1000;
  if (took > ms) throw new OverCap(`took ${took.toFixed(0)} ms of CPU (cap ${ms} ms)`);
  return out;
}
/** `f` may throw an Error (a refusal) but not run over the cap or throw a non-Error. */
const must = (f: () => unknown) => { try { capped(f); } catch (e) { if (e instanceof OverCap || !(e instanceof Error)) throw e; } };

// -- inputs ------------------------------------------------------------------------------------------------------------------------------
const apps = ["notes", "action-items", "habit-tracker", "budget", "recipes"].flatMap((id) => { try { return [compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))) as Record<string, unknown>]; } catch { return []; } });
const hostile = fc.oneof(
  fc.jsonValue(), fc.string({ maxLength: 20 }), fc.constantFrom(null, true, 0, -1, 1e308, "__proto__", "constructor", "${", "/", "~", "", "a".repeat(10_000)),
  fc.record({ "@path": fc.jsonValue() }), fc.record({ "@call": fc.string(), args: fc.jsonValue() }),
);
/** An app file with a few of its values swapped for hostile ones (paths are picked by index, so shrinking stays small). */
const paths = (v: unknown, at: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] => {
  out.push(at);
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) paths(x, [...at, Array.isArray(v) ? Number(k) : k], out);
  return out;
};
const mutated = fc.tuple(fc.constantFrom(...apps), fc.array(fc.tuple(fc.nat(100_000), hostile), { minLength: 1, maxLength: 4 })).map(([app, edits]) => {
  const copy = structuredClone(app), all = paths(copy).filter((p) => p.length);
  for (const [i, v] of edits) {
    const p = all[i % all.length], parent = p.slice(0, -1).reduce<any>((o, k) => o?.[k], copy);
    if (parent && typeof parent === "object") parent[p[p.length - 1]] = v;
  }
  return copy;
});
const nested = (depth: number, leaf: unknown = 1): unknown => { let v = leaf; for (let i = 0; i < depth; i++) v = { a: v }; return v; };

describe("the app-file parser", () => {
  beforeAll(() => void vi.spyOn(process, "emitWarning").mockImplementation(() => {})); // yaml warns about each unknown !tag the fuzzer makes up
  it("returns a value or throws a plain Error for any text, within the cap", () => fc.assert(fc.property(fc.oneof(fc.string(), fc.string({ unit: "binary" }), fc.json(), fc.stringMatching(/^[\][{}:,&*!|>'"%@`#?\- a-z0-9\n]{0,200}$/)), (s) => must(() => parseText(s))), { numRuns: runs * 3 }));
  it("refuses YAML alias bombs and deep nesting without hanging", () => {
    const bomb = ["a: &a [x,x,x,x,x,x,x,x,x,x]", ...Array.from({ length: 12 }, (_, i) => `${"bcdefghijklm"[i]}: &${"bcdefghijklm"[i]} [${Array(10).fill(`*${"abcdefghijkl"[i]}`).join(",")}]`)].join("\n");
    expect(() => capped(() => parseText(bomb))).toThrow(/Not JSON or YAML/);
    for (const depth of [100, 5_000, 100_000]) must(() => parseText("[".repeat(depth) + "]".repeat(depth)));
    must(() => parseText("a: ".repeat(2000) + "1"));
    must(() => parseText(`{${'"a":'.repeat(50_000)}1}`));
  });
});

describe("check()", () => {
  const sane = (input: unknown, system = false) => { const out = capped(() => check(input, system)); expect(Array.isArray(out) && out.every((x) => typeof x === "string")).toBe(true); return out; };
  it("never throws and never hangs, for any JSON", () => fc.assert(fc.property(fc.anything(), fc.boolean(), (v, system) => void sane(v, system)), { numRuns: runs * 3 }));
  it("never throws or hangs on a catalog app with a few values swapped", () => fc.assert(fc.property(mutated, (app) => void sane(app)), { numRuns: runs }));
  it("never accepts what it reports as a problem, and parsePackage agrees", () => fc.assert(fc.property(mutated, (app) => {
    const problems = sane(app);
    if (problems.length) expect(() => parsePackage(app)).toThrow(); else expect(parsePackage(app)).toBe(app);
  }), { numRuns: runs }));
  it("copes with oversized and deeply nested files", () => {
    const base = structuredClone(apps[0]);
    for (const d of [5_000, 20_000]) // too deep to canonicalise or sign: refused up front
      expect(sane({ ...base, utopia: { ...(base.utopia as object), data: nested(d) } })).toEqual([expect.stringMatching(/nested more than/)]);
    sane({ ...base, messages: Array.from({ length: 5_000 }, () => ({ createSurface: { surfaceId: "s", catalogId: "x" } })) });
    sane({ ...base, utopia: { ...(base.utopia as object), id: "a".repeat(100_000) + "!" } });
    sane({ ...base, utopia: { ...(base.utopia as object), actions: Object.fromEntries(Array.from({ length: 5_000 }, (_, i) => [`a${i}`, [{ set: "/x", to: i }]])) } });
    sane({ ...base, utopia: { ...(base.utopia as object), hosts: Array(50_000).fill("a".repeat(5_000) + ".com") } });
  });
});

describe("the expression engine", () => {
  const ctx = (data: unknown): EvalContext => ({ data, scope: ROOT_SCOPE, functions: utopiaFunctions, userActivation: true });
  const names = Object.keys(utopiaFunctions);
  const value: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
    leaf: fc.oneof(fc.jsonValue(), fc.string({ maxLength: 12 }), fc.double(), fc.constantFrom(-1, 0, 1e9, "^(a+)+$", "", "/", "/a/b/0", "${", "__proto__")),
    node: fc.oneof(
      { depthSize: "small", maxDepth: 6 },
      tie("leaf"),
      fc.array(tie("node"), { maxLength: 4 }),
      fc.dictionary(fc.constantFrom("a", "b", "@@x", "list", "id"), tie("node"), { maxKeys: 3 }),
      fc.record({ "@path": fc.oneof(fc.constantFrom("/a", "a", "/list/0", "../x", "/__proto__", "//", "/".repeat(40)), fc.string({ maxLength: 8 })) }),
      fc.record({ "@call": fc.oneof(fc.constantFrom(...names, "@index", "constructor", "toString", "__proto__"), fc.string({ maxLength: 6 })), args: fc.dictionary(fc.constantFrom("list", "where", "field", "value", "n", "by", "desc", "search", "of", "id", "key", "a", "b", "format", "pattern", "text"), tie("node"), { maxKeys: 4 }) }),
    ),
  })).node;
  const data = { a: 1, b: "x", list: [{ id: 1, name: "n", at: 5 }, { id: 2, name: "m", at: 1 }], $t: { k: "{x}" } };
  const sane = must;
  it("evaluates any expression tree to a value or a refusal, within the cap", () => fc.assert(fc.property(value, (v) => sane(() => evaluate(v, ctx(data)))), { numRuns: runs * 3 }));
  it("keeps every function call within the budget, however the tree is nested", () => {
    let v: unknown = 1;
    for (let i = 0; i < 100; i++) v = { "@call": "take", args: { list: v, n: 1 } };
    expect(() => capped(() => evaluate(v, ctx(data)))).toThrow(/too deep|budget/);
    const wide = { "@call": "take", args: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, { "@call": "first", args: { value: [i] } }])) };
    expect(() => capped(() => evaluate(wide, ctx(data)))).toThrow(/budget/);
  });
  const piece = fc.constantFrom("${", "}", "\\${", "'", '"', "(", ")", ",", ":", " ", "a", "/a", "list", "count(list: ${/list})", "t(key: 'k', x: 1)", "@index(offset: 1)", "\\", "{", "é");
  it("formats any template to text or a refusal, within the cap", () => fc.assert(fc.property(fc.oneof(fc.array(piece, { maxLength: 30 }).map((p) => p.join("")), fc.string({ maxLength: 60 })), (t) => sane(() => formatString(t, ctx(data)))), { numRuns: runs * 3 }));
  it("copes with long and unbalanced templates", () => {
    for (const t of ["${".repeat(4000), "${" + "(".repeat(4000), `\${${"count(list: ".repeat(500)}x${")".repeat(500)}}`, "'".repeat(8000), "${a".repeat(2000), `\${f(${"a: 'x', ".repeat(1000)}})}`, "\\".repeat(8000)]) sane(() => formatString(t, ctx(data)));
    expect(() => formatString("x".repeat(9000), ctx(data))).toThrow(/too long/);
  });
  it("is not made to hang by a regex a file supplies", () => {
    const evil = "a".repeat(40) + "!";
    for (const pattern of ["^(a+)+$", "(a|aa)+$", "(a*)*b"]) for (const fn of Object.keys(utopiaFunctions)) sane(() => evaluate({ "@call": fn, args: { value: evil, text: evil, search: evil, pattern, where: pattern, list: [{ name: evil }], field: "name" } }, ctx(data)));
  });
});

describe("signatures", () => {
  const key = keygen();
  const json: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(fc.string({ maxLength: 6 }), fc.jsonValue(), { maxKeys: 6 });
  it("sign then verify holds for any object, whatever order its keys are in", () => fc.assert(fc.property(json, (v) => {
    const signed = sign(v, key.secret), reordered = { signature: signed.signature, ...Object.fromEntries(Object.entries(v).reverse()) };
    expect(verify(signed)).toBe(key.key);
    expect(verify(reordered)).toBe(key.key);
    expect(canon(v)).toBe(canon(Object.fromEntries(Object.entries(v).reverse())));
  }), { numRuns: slow }));
  it("any change after signing fails verification", () => fc.assert(fc.property(json, fc.string({ minLength: 1, maxLength: 6 }), fc.jsonValue(), (v, k, x) => {
    const signed = sign(v, key.secret), changed = { ...signed, [k]: x };
    fc.pre(k !== "signature" && canon(changed[k]) !== canon(v[k]));
    expect(verify(changed)).toBe(false);
  }), { numRuns: slow }));
  it("a signature by another key, or a damaged one, never verifies and never throws", () => fc.assert(fc.property(json, fc.anything(), (v, junk) => {
    const other = keygen(), signed = sign(v, key.secret);
    expect(verify({ ...signed, signature: { ...signed.signature, key: other.key } })).toBe(false);
    capped(() => verify({ ...v, signature: junk } as never));
    capped(() => verify({ ...v, signature: { key: junk, sig: junk } } as never));
  }), { numRuns: slow }));
  it("verify survives hostile values", () => { for (const d of [100, 3_000, 50_000]) expect(capped(() => verify({ signature: { key: "aa", sig: "bb" }, ...(nested(d) as object) }))).toBe(false); expect(canon({ a: undefined, b: 1 })).toBe('{"b":1}'); });
});

describe("sync blobs", () => {
  const { key, id } = space2("fuzz-fuzz-fuzz-fuzz");
  const hex = fc.stringMatching(/^[0-9a-f]{0,200}$/);
  const json = fc.jsonValue() as fc.Arbitrary<never>;
  it("a sealed value opens only under the same space and revision", () => fc.assert(fc.property(json, fc.nat(1000), fc.constantFrom(false, true, "share" as const), (v, rev, kind) => {
    const blob = seal(key, v, id, rev, kind);
    expect(open(key, blob, id, rev)).toEqual(JSON.parse(JSON.stringify(v)));
    expect(() => open(key, blob, id, rev + 1)).toThrow();
    expect(() => open(key, blob, id + "x", rev)).toThrow();
    expect(() => open(space2("other-other-other-other").key, blob, id, rev)).toThrow();
  }), { numRuns: slow }));
  it("garbage and flipped bits throw a plain Error, never hang", () => fc.assert(fc.property(fc.oneof(fc.string(), hex, hex.map((h) => "75743400" + h), hex.map((h) => "75743300" + h), hex.map((h) => "75743900" + h)), fc.nat(1000), (blob, rev) => must(() => open(key, blob, id, rev))), { numRuns: slow * 3 }));
  it("a damaged blob never opens as something else", () => fc.assert(fc.property(json, fc.nat(), (v, at) => {
    const blob = seal(key, v, id, 7, true), i = 8 + (at % (blob.length - 8)), flipped = blob.slice(0, i) + (blob[i] === "0" ? "1" : "0") + blob.slice(i + 1);
    expect(() => open(key, flipped, id, 7)).toThrow();
  }), { numRuns: slow }));
});
