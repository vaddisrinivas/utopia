import { getAt, resolvePath } from "./pointer";

/** Collection scope chain. `base` is the pointer of the current template item; `index` its position. */
export type Scope = Readonly<{ base: readonly string[]; index?: number; parent?: Scope }>;
export const ROOT_SCOPE: Scope = { base: [] };

export type Host = { openUrl?: (url: string) => void | Promise<void> };

export type A2uiFunction = {
  returnType: "string" | "number" | "boolean" | "validationResult" | "void" | "any";
  requiresUserActivation?: boolean;
  run(args: Record<string, unknown>, ctx: EvalContext): unknown;
};

export type EvalContext = Readonly<{
  data: unknown;
  scope: Scope;
  functions: Readonly<Record<string, A2uiFunction>>;
  userActivation?: boolean;
  host?: Host;
  locale?: string;
}>;

export class ExpressionError extends Error {
  readonly code = "EXPRESSION_ERROR";
}

const MAX_DEPTH = 24;
const MAX_CALLS = 256;

type Budget = { calls: number };
const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Evaluate a DynamicValue: literal, `{"@path"}` binding, `{"@call"}` function call, or nested structures. */
export function evaluate(value: unknown, ctx: EvalContext): unknown {
  return evalNode(value, ctx, 0, { calls: 0 });
}

/** Evaluate, returning `undefined` instead of throwing (progressive rendering). */
export function tryEvaluate(value: unknown, ctx: EvalContext): unknown {
  try {
    return evaluate(value, ctx);
  } catch {
    return undefined;
  }
}

export function readPath(path: string, ctx: EvalContext): unknown {
  const segments = resolvePath(path, ctx.scope.base);
  if (!segments) throw new ExpressionError(`Invalid path "${path}"`);
  return getAt(ctx.data, segments);
}

function evalNode(value: unknown, ctx: EvalContext, depth: number, budget: Budget): unknown {
  if (depth > MAX_DEPTH) throw new ExpressionError("Expression too deep");
  if (Array.isArray(value)) return value.map((v) => evalNode(v, ctx, depth + 1, budget));
  if (!isPlainObject(value)) return value;
  if ("@path" in value) {
    if (typeof value["@path"] !== "string") throw new ExpressionError("@path must be a string");
    return readPath(value["@path"], ctx);
  }
  if ("@call" in value) {
    const name = value["@call"];
    if (typeof name !== "string") throw new ExpressionError("@call must be a string");
    const rawArgs = isPlainObject(value.args) ? value.args : {};
    const args: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawArgs)) args[k] = evalNode(v, ctx, depth + 1, budget);
    return callFunction(name, args, ctx, budget);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k.startsWith("@@") ? k.slice(1) : k] = evalNode(v, ctx, depth + 1, budget);
  return out;
}

export function callFunction(name: string, args: Record<string, unknown>, ctx: EvalContext, budget: Budget = { calls: 0 }): unknown {
  if (++budget.calls > MAX_CALLS) throw new ExpressionError("Function call budget exceeded");
  if (name === "@index") return currentIndex(ctx.scope) + (typeof args.offset === "number" ? args.offset : 0);
  const fn = Object.prototype.hasOwnProperty.call(ctx.functions, name) ? ctx.functions[name] : undefined;
  if (!fn) throw new ExpressionError(`Unknown function ${name}`);
  if (fn.requiresUserActivation && !ctx.userActivation) throw new ExpressionError(`${name} requires user activation`);
  return fn.run(args, ctx);
}

function currentIndex(scope: Scope | undefined): number {
  for (let s = scope; s; s = s.parent) if (typeof s.index === "number") return s.index;
  throw new ExpressionError("@index used outside a list template");
}

/** Spec coercion of any resolved value to boolean (DynamicBoolean). */
export function toBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (isPlainObject(value) && typeof value.valid === "boolean") return value.valid;
  if (typeof value === "string") return value.toLowerCase() === "true";
  if (typeof value === "number") return value !== 0;
  return false;
}

/** Spec type conversion for interpolation. */
export function toDisplayString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------
// formatString: `${/abs/path}`, `${relative}`, `${fn(arg: 'lit', other: ${/path})}`, `\${` escapes.

type Expr = { kind: "path"; path: string } | { kind: "call"; name: string; args: Record<string, Expr | string | number | boolean> };

export function formatString(template: string, ctx: EvalContext): string {
  if (template.length > 8192) throw new ExpressionError("formatString template too long");
  let out = "";
  let i = 0;
  const budget = { calls: 0 };
  while (i < template.length) {
    if (template.startsWith("\\${", i)) {
      out += "${";
      i += 3;
    } else if (template.startsWith("${", i)) {
      const end = matchBrace(template, i + 2);
      out += toDisplayString(evalExpr(parseExpr(template.slice(i + 2, end).trim()), ctx, budget));
      i = end + 1;
    } else out += template[i++];
  }
  return out;
}

/** Index of the `}` that closes an interpolation starting at `start`, honoring nesting and quotes. */
function matchBrace(s: string, start: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) return i;
      depth--;
    }
  }
  throw new ExpressionError("Unterminated ${ in formatString");
}

function parseExpr(text: string): Expr {
  const call = /^(@?[\p{L}_][\p{L}\p{N}_]*)\s*\(([\s\S]*)\)$/u.exec(text);
  if (!call) return { kind: "path", path: text };
  const args: Record<string, Expr | string | number | boolean> = {};
  for (const part of splitArgs(call[2])) {
    const m = /^([\p{L}_][\p{L}\p{N}_]*)\s*:\s*([\s\S]+)$/u.exec(part);
    if (!m) throw new ExpressionError(`Invalid argument "${part}"`);
    args[m[1]] = parseArgValue(m[2].trim());
  }
  return { kind: "call", name: call[1], args };
}

function parseArgValue(raw: string): Expr | string | number | boolean {
  if (raw.startsWith("${") && raw.endsWith("}")) return parseExpr(raw.slice(2, -1).trim());
  if (/^'.*'$|^".*"$/s.test(raw)) return raw.slice(1, -1).replace(/\\(.)/g, "$1");
  if (raw === "true" || raw === "false") return raw === "true";
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  throw new ExpressionError(`Invalid argument value "${raw}"`);
}

function splitArgs(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "{" || c === "(") depth++;
    else if (c === "}" || c === ")") depth--;
    else if (c === "," && depth === 0) {
      parts.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = s.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}

function evalExpr(expr: Expr | string | number | boolean, ctx: EvalContext, budget: Budget): unknown {
  if (typeof expr !== "object") return expr;
  if (expr.kind === "path") return readPath(expr.path, ctx);
  const args: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(expr.args)) args[k] = evalExpr(v, ctx, budget);
  return callFunction(expr.name, args, ctx, budget);
}
