// Confirm-before-build and follow-up edits for spec-backed apps (ADR 0083). Everything here changes the spec only; compose runs after the person confirms.
// Pure functions: no model, no I/O, except `patchSpec`, which asks the model for a small validated patch.
import { z } from "zod";
import { families, specSchema, toVariant, type Spec } from "./specfirst";
import { compose } from "./family";
import { shortlist } from "./shortlist";
import { autofix } from "./autofix";
import { check, type UtopiaPackage } from "@utopia/runtime/package";
import { extractJson } from "./extract";
import type { AI } from "./ai";

export type { Spec };
type Field = Spec["fields"][number];

/** What the person is shown before anything is built: the app's name, its fields, and the screens and actions the family will give it. */
export type Plan = { name: string; family: string; fields: string[]; screens: string[]; actions: string[] };
export const plan = (s: Spec): Plan => ({
  name: s.name, family: s.family, fields: s.fields.map((f) => f.label),
  screens: [s.items, `add ${s.item}`, `${s.item} details`],
  actions: ["add", "edit", "delete", ...(s.kind === "counter" ? ["count up"] : s.kind === "checklist" ? ["check off"] : [])],
});
/** The one line the confirm screen leads with. */
export const planLine = (p: Plan) => `I'll make: ${p.name} — fields ${p.fields.join(", ")}; screens ${p.screens.join(", ")}; actions ${p.actions.join(", ")}`;

/** Fields a person often wants next; only those whose key the spec does not have yet. */
const SUGGEST: Field[] = [
  { key: "notes", label: "Notes", type: "longtext", options: [], unit: "", min: null, max: null },
  { key: "date", label: "Date", type: "date", options: [], unit: "", min: null, max: null },
  { key: "amount", label: "Amount", type: "number", options: [], unit: "", min: null, max: null },
  { key: "done", label: "Done", type: "bool", options: [], unit: "", min: null, max: null },
];
export const suggested = (s: Spec): Field[] => SUGGEST.filter((f) => !s.fields.some((g) => g.key === f.key));

const rows = (s: Spec, fields: Spec["fields"], from: Spec["fields"]) => s.seed.map((r) => fields.map((f) => { const i = from.findIndex((g) => g.key === f.key); return i < 0 ? (f.type === "bool" ? "false" : f.type === "number" ? "0" : "") : (r[i] ?? ""); }));
const withFields = (s: Spec, fields: Spec["fields"]): Spec => ({ ...s, fields, seed: rows(s, fields, s.fields) }); // seed rows follow the field order; new fields get a blank cell

/** Never drops the last field, and never the title (the first field) unless another can take its place. Unknown key: unchanged. */
export const removeField = (s: Spec, key: string): Spec => (s.fields.length < 2 || !s.fields.some((f) => f.key === key) ? s : withFields(s, s.fields.filter((f) => f.key !== key)));
export const addField = (s: Spec, f: Field): Spec => (s.fields.length >= 10 || s.fields.some((g) => g.key === f.key) ? s : withFields(s, [...s.fields, f]));
export const renameApp = (s: Spec, name: string): Spec => (name.trim() ? { ...s, name: name.trim() } : s);
/** Family must be one the generator has (or the edit is ignored). */
export const setFamily = (s: Spec, family: string, fams: string[] = families()): Spec => (fams.includes(family) ? { ...s, family } : s);

/** A follow-up request such as "add a photo field": the model fills this, nothing more. Existing fields keep their keys, so their data stays where it is. */
const Patch = z.strictObject({
  add: z.array(z.strictObject({ key: z.string(), label: z.string(), type: z.enum(["text", "longtext", "number", "choice", "bool", "date"]), options: z.array(z.string()), unit: z.string() })).max(4),
  remove: z.array(z.string()).max(4).describe("keys of existing fields to remove"),
  name: z.string().describe('a new app name, or "" to keep it'),
});
export type SpecPatch = z.infer<typeof Patch>;
export const patchJsonSchema = () => z.toJSONSchema(Patch) as Record<string, unknown>;
export function applyPatch(s: Spec, p: SpecPatch): Spec {
  const adds = p.add.map((f) => ({ ...f, min: null, max: null })), gone = p.remove.filter((k) => !adds.some((f) => f.key === k));
  let out = withFields(s, s.fields.map((f) => (p.remove.includes(f.key) && adds.find((a) => a.key === f.key)) || f)); // the same key removed and added: the new field takes its place
  for (const k of gone) out = removeField(out, k); // first, so a full spec has room
  for (const f of adds) out = addField(out, f);
  for (const k of gone) out = removeField(out, k); // the last field can go once another is there
  out = renameApp(out, p.name);
  return specSchema([s.family]).parse(out); // still a valid spec, or this throws and the caller keeps the old one
}
export const PATCH_SYSTEM = "You change a small app spec. Reply with a JSON patch only: fields to add (camelCase key, label, type, options, unit), keys of fields to remove, a new name or \"\". Do not repeat fields that stay.";
export async function patchSpec(ai: AI, s: Spec, request: string): Promise<Spec> {
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await ai.reply([{ role: "user", content: `Spec fields: ${s.fields.map((f) => `${f.key} (${f.type})`).join(", ")}. App name: ${s.name}.\nChange: ${request}${last ? `\nYour last patch failed: ${last}` : ""}` }], "low", PATCH_SYSTEM, patchJsonSchema());
      return applyPatch(s, Patch.parse(extractJson(text)));
    } catch (e) { last = (e as Error).message.slice(0, 200); if (/credit|quota|billing|unauthor/i.test(last)) throw e; }
  }
  throw new Error(`Could not change the spec: ${last}`);
}

/** spec → checked app, the same path specFirst takes after the model answers. */
export function build(s: Spec): { pkg: UtopiaPackage; fixes: string[] } {
  const fixed = autofix(compose(toVariant(s))), problems = check(fixed.pkg, false, true);
  if (problems.length) throw new Error(problems.slice(0, 3).join("; "));
  return { pkg: fixed.pkg, fixes: fixed.fixes };
}

const TYPE_WORD: Record<string, string> = { text: "Text", longtext: "Long note", choice: "Choice", number: "Number", date: "Date", bool: "Yes/no" };
/** The confirm screen's data; `w` is the shell's translate-and-fill (strings are English at the call site, translated by the words tables). */
export const confirmView = (sp: Spec, asked: string, w: (s: string, v?: Record<string, string | number | undefined>) => string) => {
  const fams = [...new Set([sp.family, ...shortlist(asked)])], cap = (x: string) => w(x[0].toUpperCase() + x.slice(1)), chip = (id: string) => ({ id, label: cap(id) });
  return {
    icon: sp.icon, color: sp.color,
    line: w("{name} — track {items} with {n} fields", { name: sp.name, items: sp.items, n: sp.fields.length }),
    fields: sp.fields.map((f) => ({ key: f.key, label: f.label, type: w(TYPE_WORD[f.type] ?? f.type), remove: w("Remove") })),
    suggest: suggested(sp).map((f) => ({ key: f.key, label: `+ ${w(f.label)} (${w(TYPE_WORD[f.type] ?? f.type)})` })),
    familyOn: [chip(sp.family)], families: fams.filter((f) => f !== sp.family).map(chip),
    build: w("Build {name}", { name: sp.name }), cancel: w("Cancel"), suggestNote: w("Add a field"), familyNote: w("Build it as"), renamePlaceholder: sp.name,
  };
};
/** One confirm-screen edit by name: remove | add | family | rename. Unknown kinds or arguments leave the spec as it was. */
export function editSpec(s: Spec, kind: string, arg: string): Spec {
  if (kind === "remove") return removeField(s, arg);
  if (kind === "add") { const f = suggested(s).find((x) => x.key === arg); return f ? addField(s, f) : s; }
  return kind === "family" ? setFamily(s, arg) : kind === "rename" ? renameApp(s, arg) : s;
}
