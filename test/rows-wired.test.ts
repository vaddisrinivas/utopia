// @no-shell
// Approve and Revoke on Flows, and Remove beside a member, read their row: the row shapes come from the types of each
// `provide(...)`, so no device is seeded. A row of `one(flag)` is {} and may be read for nothing.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { unwired } from "./support/wired";

const config = ts.parseJsonConfigFileContent(ts.readConfigFile("tsconfig.json", ts.sys.readFile).config, ts.sys, ".");
const files = ts.sys.readDirectory("src/shell", [".ts", ".tsx"]).map((f) => resolve(f));
const program = ts.createProgram(files, { ...config.options, noEmit: true }), checker = program.getTypeChecker();
const ANY: object = new Proxy({}, { has: () => true, get: (_t, k) => (typeof k === "symbol" ? undefined : ANY) }); // an untyped value: cannot be checked
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x) && x !== ANY;
function merge(a: unknown, b: unknown): unknown {
  if (a === undefined || a === "x") return b ?? a;
  if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b].length ? [[...a, ...b].reduce(merge)] : [];
  if (isObject(a) && isObject(b)) return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, merge(a[k], b[k])]));
  return b === "x" || b === undefined ? a : b;
}
function sample(t: ts.Type, depth = 0): unknown {
  if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return ANY;
  if (t.flags & (ts.TypeFlags.Never | ts.TypeFlags.Undefined | ts.TypeFlags.Null)) return undefined;
  if (t.isUnion()) return t.types.map((x) => sample(x, depth)).reduce(merge, undefined);
  if (checker.isArrayType(t) || checker.isTupleType(t)) {
    const of = checker.getTypeArguments(t as ts.TypeReference).map((x) => sample(x, depth + 1)).filter((x) => x !== undefined);
    return of.length ? [of.reduce<unknown>(merge, undefined)] : [];
  }
  if (t.flags & ts.TypeFlags.NonPrimitive) return {};
  if (!(t.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) || t.getCallSignatures().length) return "x";
  const props = checker.getPropertiesOfType(t);
  if (depth > 6 || (!props.length && checker.getIndexInfosOfType(t).length)) return ANY;
  return Object.fromEntries(props.map((p) => [p.name, sample(checker.getTypeOfSymbol(p), depth + 1) ?? "x"]));
}
const state: Record<string, unknown> = {};
for (const file of program.getSourceFiles()) {
  if (!files.includes(resolve(file.fileName))) continue;
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "provide" && ts.isStringLiteralLike(n.arguments[0]!)) {
      const read = checker.getTypeAtLocation(n.arguments[2]!).getCallSignatures()[0];
      state[n.arguments[0].text] = read ? sample(read.getReturnType()) : ANY;
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
}

type Surface = { createSurface?: unknown };
const bad = (page: string) => (JSON.parse(readFileSync(`apps/system/${page}.utopia.json`, "utf8")).messages as Surface[]).flatMap((m) => (m.createSurface ? unwired(m.createSurface, state) : []));

describe("rows behind Approve, Revoke and a member's Remove", () => {
  it("Flows: the row of Approve and of Revoke has the id they send", () => {
    expect(bad("flows").filter((x) => /(approveBtn|revokeBtn): /.test(x))).toEqual([]);
  }, 300_000);
  it("an app's settings: the row of a member's Remove has what the question says", () => {
    expect(bad("appsettings").filter((x) => / manageRemove: /.test(x))).toEqual([]);
  }, 300_000);
});
