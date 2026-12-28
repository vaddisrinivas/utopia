// Spec-first generation: the model fills a small family spec (family, fields, seed rows), a JSON Schema made from the zod shape below holds it,
// and the family generator (packages/ai/family.ts compose, the one that makes the catalog apps) expands it into the full app. No second generator.
// Apps no family covers (family "none": games, 3D, AR, anything that is not a list of one kind of item) fall back to full-JSON generation.
import { amountText } from "@utopia/util/decimal";
import { z } from "zod";
import { complete, compose, families, type Variant } from "./family";
import { autofix } from "./autofix";
import { check, type UtopiaPackage } from "@utopia/runtime/package";
import { extractJson } from "./extract";
import { shortlist } from "./shortlist";
import { explainSpec } from "./specmsg";
import vocab from "@utopia/spec/vocabulary.json";
import appSpec from "@utopia/spec/app-spec.schema.json";
import type { AI } from "./ai";
export { families };


// Strict-schema friendly (every key required, no unions of shapes): unused values are "" or [] or null.
const FieldSpec = z.strictObject({
  key: z.string().describe("camelCase data key"), label: z.string(),
  type: z.enum(vocab.fieldTypes as [string, ...string[]]) as z.ZodType<"text" | "longtext" | "number" | "choice" | "bool" | "date">,
  options: z.array(z.string()).describe("the choices when type is choice, else []"),
  unit: z.string().describe('unit shown after a number, e.g. "$" or "min"; "" if none'),
  min: z.number().nullable(), max: z.number().nullable(),
});
export const specSchema = (fams: string[] = families()) => z.strictObject({
  family: z.enum(["none", ...fams] as [string, ...string[]]).describe('the family closest to this app, or "none" for a game, 3D, AR or anything that is not a list, log, checklist or counter of one kind of item'),
  id: z.string().describe("kebab-case id"), name: z.string().describe("short app name"), icon: z.string().describe("a Material Design Icons name"), color: z.string().describe("#rrggbb"),
  category: z.string(), desc: z.string().describe("one line"), item: z.string().describe("one entry, singular, lowercase"), items: z.string().describe("many entries, plural, lowercase"),
  kind: z.enum(vocab.kinds as ["list", "counter", "checklist", "log"]),
  fields: z.array(FieldSpec).min(1).max(10).describe("the first text field is the entry's title"),
  seed: z.array(z.array(z.string())).max(4).describe("2-3 sample rows; each row has one string per field, in field order (numbers and dates as text, bool as true or false)"),
});
export type Spec = z.infer<ReturnType<typeof specSchema>>;
export const specJsonSchema = (fams?: string[]) => z.toJSONSchema(specSchema(fams)) as Record<string, unknown>;

/** The published schema (packages/spec/app-spec.schema.json) cut to the given families plus none: the structured-output schema for one request.
 * Every provider wants an object at the root (OpenAI strict json_schema, Anthropic tool input_schema, Gemini, Chrome), so the spec sits under `spec` and
 * `oneOf` becomes `anyOf` (strict modes accept anyOf, not oneOf). `$id`/`$schema` are dropped. Read the reply with `unwrapSpec`. */
export const specSchemaFor = (fams: string[] = families()): Record<string, unknown> => {
  const keep = new Set(["none", ...fams]);
  return { type: "object", additionalProperties: false, required: ["spec"], properties: { spec: { anyOf: appSpec.oneOf.filter((b) => keep.has(b.title)) } } };
};
/** The spec out of a structured reply: wrapped as `{spec}` by specSchemaFor, or bare (a model that ignored the schema). */
export const unwrapSpec = (raw: unknown): unknown => (raw && typeof raw === "object" && "spec" in raw ? (raw as { spec: unknown }).spec : raw);

/** A field key the vocabulary knows under another name becomes the canonical name (when the type fits and the name is free). */
const canon = (key: string, type: string, taken: Set<string>) => {
  const n = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "");
  const g = vocab.names.find((x) => [x.name, ...x.synonyms].some((w) => n(w) === n(key)));
  return g && g.type === type && !taken.has(g.name) ? g.name : key;
};

/** The spec as the generator's input; the return type ties the zod shape to familygen's `Variant`, so a change there fails typecheck here. */
export function toVariant(s: Spec): Variant {
  const taken = new Set(s.fields.map((f) => f.key)), keys = new Map<string, string>();
  for (const f of s.fields) { const k = canon(f.key, f.type, taken); if (k !== f.key) { keys.set(f.key, k); taken.add(k); } }
  const fields = s.fields.map((f) => ({ key: keys.get(f.key) ?? f.key, label: f.label, type: f.type, ...(f.type === "choice" && f.options.length ? { options: f.options } : {}), ...(f.unit ? { unit: f.unit } : {}), ...(f.min != null ? { min: f.min } : {}), ...(f.max != null ? { max: f.max } : {}) }));
  const cell = (v: string, t: string) => (t === "number" ? Number(amountText(v) ?? 0) : t === "bool" ? v === "true" : v);
  const seed = s.seed.map((row) => Object.fromEntries(fields.map((f, i) => [f.key, cell(row[i] ?? "", f.type)])));
  return complete({ family: s.family, id: s.id, name: s.name, icon: s.icon, color: s.color, category: s.category, desc: s.desc, item: s.item, items: s.items, kind: s.kind, fields, seed }, undefined, true);
}

export const SPEC_SYSTEM = (fams: string[] = families()) => `You describe a Utopia app as a small spec; a generator builds the whole app from it. Reply with the JSON spec only.
Families (the generator's templates): ${fams.join(", ")}. Pick the one closest to the app. Use "none" when the app is not a list, log, checklist or counter of one kind of item (a game, 3D or AR scene, a calculator, a multi-screen tool): then no spec is used.
Fields: the first text field is the title of each entry; add number fields for amounts or counts, date for when, choice for a fixed set, bool for done/not. Keep 3-7 fields that the description names. Give 2-3 realistic seed rows.`;

export type Cand = { pkg: UtopiaPackage; spec?: Spec; fixes: string[]; renders: boolean; played: boolean; ms: number };
export type SpecResult = { pkg: UtopiaPackage; fixes: string[]; /** the spec the app was built from, kept so a follow-up edits it instead of rewriting the app */ spec?: Spec; /** every candidate's cost in time and what it scored, when best-of-N ran */ cands?: Omit<Cand, "pkg">[] } | { none: true } | { cancelled: true } | { error: string };
export type SpecOptions = { /** shown the model's spec before anything is built; returns the (edited) spec to build, or null to stop (the result is then `cancelled`) */ confirm?: (spec: Spec) => Promise<Spec | null>; /** candidates generated in parallel, the best kept (default 1) */ n?: number; /** the model picks among the 3 families whose words best match the description, plus none (default off) */ shortlist?: boolean;
  /** notes on what the scripted add / edit / run did; empty = ok */ probe?: (pkg: UtopiaPackage) => Promise<string[]>; /** does the app draw */ render?: (pkg: UtopiaPackage) => Promise<boolean> };

/** The winner among checked candidates: draws, then plays (add/edit/run ok), then fewest autofixes, then shortest. Deterministic; ties keep the earlier one. */
export const pickBest = (cs: Cand[]): Cand => [...cs].sort((a, b) => +b.renders - +a.renders || +b.played - +a.played || a.fixes.length - b.fixes.length || JSON.stringify(a.pkg).length - JSON.stringify(b.pkg).length)[0];

/** One structured call (plus one retry with the error), then compose → autofix → check. */
/** Candidate 0 asks plainly; the others get a fixed different nudge and a higher temperature, so best-of-N picks among different apps, not copies. */
export const HINTS = ["", "Prefer the simplest app: fewer fields, the family that fits most plainly.", "Prefer a fuller app: more fields that the description implies, richer seed rows.", "Prefer the second-closest family if it fits about as well."];
const hintFor = (k: number, fams: string[]) => (k === 0 ? "" : k % HINTS.length === 3 && fams[1] ? `Consider the family "${fams[1]}".` : HINTS[k % HINTS.length]);
async function one(ai: AI, description: string, fams: string[], k = 0, confirm?: SpecOptions["confirm"]): Promise<{ pkg: UtopiaPackage; fixes: string[]; spec: Spec } | { none: true } | { cancelled: true } | { error: string }> {
  const schema = specSchemaFor(fams), zs = specSchema(fams);
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await ai.reply([{ role: "user", content: `${description}${hintFor(k, fams) ? `\n\n${hintFor(k, fams)}` : ""}${last ? `\n\nYour last spec failed: ${last}\nFix it.` : ""}` }], "low", SPEC_SYSTEM(fams), schema, k ? 0.7 : undefined);
      const raw = unwrapSpec(extractJson(text)), plain = explainSpec(raw);
      if (plain.length) { last = plain.join(" "); continue; }
      let spec = zs.parse(raw);
      if (spec.family === "none") return { none: true };
      if (confirm) { const c = await confirm(spec); if (!c) return { cancelled: true }; spec = c; }
      const fixed = autofix(compose(toVariant(spec)));
      const problems = check(fixed.pkg, false, true);
      if (!problems.length) return { pkg: fixed.pkg, fixes: fixed.fixes, spec };
      last = problems.slice(0, 3).join("; ");
    } catch (e) { last = (e as Error).message.slice(0, 300); if (/credit|quota|billing|unauthor/i.test(last)) throw e; }
  }
  return { error: last };
}

/** `n` candidates in parallel, the best by `pickBest`. `none` (all candidates say so) or `error` means: use full-JSON generation. */
export async function specFirst(ai: AI, description: string, fams = families(), o: SpecOptions = {}): Promise<SpecResult> {
  const f = o.shortlist ? shortlist(description) : fams;
  const rs = await Promise.all(Array.from({ length: Math.max(1, o.n ?? 1) }, async (_, k) => {
    const t0 = Date.now(), r = await one(ai, description, o.shortlist ? f : shortlist(description), k, o.confirm);
    if (!("pkg" in r)) return r;
    return { ...r, renders: o.render ? await o.render(r.pkg).catch(() => false) : true, played: o.probe ? (await o.probe(r.pkg).catch(() => ["probe failed"])).length === 0 : true, ms: Date.now() - t0 } as Cand;
  }));
  const good = rs.filter((r): r is Cand => "pkg" in r && "renders" in r);
  if (good.length) { const b = pickBest(good); return { pkg: b.pkg, fixes: b.fixes, spec: b.spec, ...(good.length > 1 ? { cands: good.map((c) => ({ fixes: c.fixes, renders: c.renders, played: c.played, ms: c.ms })) } : {}) }; }
  return rs.find((r) => "cancelled" in r) ?? rs.find((r) => "none" in r) ?? rs[0];
}
