// gen:test: a vitest skeleton for one contract export, so a lane starts from a test instead of writing one by hand.
//   Usage: tsx scripts/gen-test.mts <export> [--from contracts/schemas.ts] [--out test/<export>.contract.test.ts] [--stdout]
//   Input : a Zod schema exported by --from (default contracts/schemas.ts); its JSON Schema comes from z.toJSONSchema (draft-7, input side), as contracts/registry.ts does.
//   Output: a test file with one valid case (a minimal sample built from the schema, kept only if the schema accepts it), one invalid case per required
//           property (omitted) and per typed property (wrong type; kept only if the schema rejects it). Cases the generator cannot satisfy (patterns, refinements)
//           become it.todo. Generated files are skeletons: the lane adds its own behaviour cases.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { z } from "zod";

type J = Record<string, any>;
const WRONG: Record<string, unknown> = { string: 1, number: "x", integer: "x", boolean: "yes", array: "x", object: "x", null: 1 };

/** The smallest value a JSON Schema (draft-7) accepts, as far as the schema says; undefined when it cannot tell (patterns). */
export const sample = (s: J): unknown => {
  if ("const" in s) return s.const;
  if (s.enum) return s.enum[0];
  if (s.default !== undefined) return s.default;
  const pick = (a: J[]) => a.find((x) => x.type !== "null") ?? a[0];
  if (s.anyOf) return sample(pick(s.anyOf));
  if (s.oneOf) return sample(pick(s.oneOf));
  if (s.allOf) return Object.assign({}, ...s.allOf.map(sample));
  const t = Array.isArray(s.type) ? s.type.find((x: string) => x !== "null") : s.type;
  switch (t) {
    case "string": return s.pattern ? undefined : "x".repeat(s.minLength ?? 1);
    case "number": case "integer": return s.minimum ?? (s.exclusiveMinimum !== undefined ? s.exclusiveMinimum + 1 : 0);
    case "boolean": return false;
    case "null": return null;
    case "array": return Array.from({ length: s.minItems ?? 0 }, () => sample(s.items ?? {}));
    case "object": {
      const out: J = {};
      for (const k of s.required ?? []) out[k] = sample(s.properties?.[k] ?? {});
      return out;
    }
    default: return {};
  }
};

export type Case = { name: string; value: unknown };
/** Valid and invalid cases for a schema; each is checked against `accepts` so a skeleton never asserts something the schema disagrees with. */
export const cases = (json: J, accepts: (v: unknown) => boolean): { valid: Case[]; invalid: Case[]; todo: string[] } => {
  const base = sample(json) as J, valid: Case[] = [], invalid: Case[] = [], todo: string[] = [];
  if (accepts(base)) valid.push({ name: "accepts a minimal valid value", value: base }); else todo.push("accepts a minimal valid value (the generator could not build one: add it by hand)");
  if (!base || typeof base !== "object" || Array.isArray(base) || !accepts(base)) return { valid, invalid, todo };
  for (const k of json.required ?? []) { const { [k]: _, ...rest } = base; if (!accepts(rest)) invalid.push({ name: `rejects a value without "${k}"`, value: rest }); }
  for (const [k, p] of Object.entries<J>(json.properties ?? {})) {
    const t = Array.isArray(p.type) ? p.type[0] : p.type;
    if (t && t in WRONG && !p.anyOf && !Array.isArray(p.type) && !accepts({ ...base, [k]: WRONG[t] })) invalid.push({ name: `rejects "${k}" of the wrong type`, value: { ...base, [k]: WRONG[t] } });
  }
  return { valid, invalid, todo };
};

/** The test file text. */
export const render = (name: string, from: string, c: ReturnType<typeof cases>): string => [
  `import { describe, expect, it } from "vitest";`,
  `import { ${name} } from "${from}";`,
  ``,
  `// Skeleton from scripts/gen-test.mts: add the cases that are this contract's behaviour.`,
  `describe(${JSON.stringify(name)}, () => {`,
  ...c.valid.map((x) => `  it(${JSON.stringify(x.name)}, () => { expect(${name}.safeParse(${JSON.stringify(x.value)}).success).toBe(true); });`),
  ...c.invalid.map((x) => `  it(${JSON.stringify(x.name)}, () => { expect(${name}.safeParse(${JSON.stringify(x.value)}).success).toBe(false); });`),
  ...c.todo.map((x) => `  it.todo(${JSON.stringify(x)});`),
  `});`, ``,
].join("\n");

export async function main(argv: string[], root = process.cwd()): Promise<string> {
  const get = (k: string) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const name = argv[0], from = get("from") ?? "contracts/schemas.ts";
  if (!name || name.startsWith("--")) throw new Error("usage: tsx scripts/gen-test.mts <export> [--from contracts/schemas.ts] [--out <file>] [--stdout]");
  const mod = await import(pathToFileURL(resolve(root, from)).href);
  const schema = mod[name] as z.ZodType | undefined;
  if (!schema || typeof schema.safeParse !== "function") throw new Error(`${from} has no Zod export "${name}" (exports: ${Object.keys(mod).filter((k) => typeof mod[k]?.safeParse === "function").slice(0, 12).join(", ")} ...)`);
  const json = z.toJSONSchema(schema, { target: "draft-7", io: "input", unrepresentable: "any" }) as J;
  const text = render(name, `../${from.replace(/\.ts$/, "")}`, cases(json, (v) => schema.safeParse(v).success));
  if (argv.includes("--stdout")) return text;
  const out = get("out") ?? `test/${name}.contract.test.ts`;
  writeFileSync(resolve(root, out), text);
  return `wrote ${out}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).then(console.log, (e) => { console.error(e.message); process.exit(2); });
