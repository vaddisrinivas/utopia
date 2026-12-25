// INTENT (GEN3, ADR 0089): the model writes ~300 tokens of structure, this file builds the app. One definition (the zod shape); the JSON Schema,
// the types and the compiler all read it. The compiler lays extras (lists, model, schedule, shares, computed, actions, one surface) over the
// `listed` shell family through withExtras, the same layer the catalog apps compile from, so the result passes check() by construction.
import { amountText } from "@utopia/util/decimal";
import { cap } from "@utopia/util/text";
import { z } from "zod";
import type { J } from "./family";
import { check, type UtopiaPackage } from "@utopia/runtime/package";
import vocab from "@utopia/spec/vocabulary.json";

const S = z.string(), Key = S.describe("camelCase key");
const Field = z.strictObject({ key: Key, label: S, type: z.enum(vocab.fieldTypes as [string, ...string[]]) as z.ZodType<"text" | "longtext" | "number" | "choice" | "bool" | "date">, options: z.array(S).describe("choices when type is choice, else []"), unit: S.describe('"$" or "min" after a number; "" if none') });
const Entity = z.strictObject({
  key: Key.describe("plural list name, camelCase"), item: S.describe("one entry, singular, lowercase"),
  fields: z.array(Field).min(1).max(8).describe("first text field is the title; a field that points at another entity is listed under relations, not here"),
  required: z.array(S).describe("field keys that must be filled, else []"), unique: z.array(S).describe("field keys that must not repeat, else []"),
  seed: z.array(z.array(S)).max(3).describe("2 sample rows, one string per field in order"),
});
export const intentSchema = z.strictObject({
  id: S.describe("kebab-case id"), name: S, icon: S.describe("a Material Design Icons name"), color: S.describe("#rrggbb"), category: S, desc: S.describe("one line"),
  entities: z.array(Entity).max(5).describe("empty only for a preset game"),
  relations: z.array(z.strictObject({ from: S.describe("entity key that holds the link"), field: Key.describe("new field on `from` that holds the other row"), to: S.describe("entity key it points at"), onDelete: z.enum(["block", "cascade", "detach", "archive"]).describe("what deleting the target does") })),
  rules: z.array(z.strictObject({ entity: S, kind: z.enum(["min", "max", "notBefore"]).describe("min/max: field must be >= / <= value; notBefore: date `field` must not be before date `other`"), field: S, other: S.describe("other date field for notBefore, else \"\""), value: z.number().describe("limit for min/max, else 0"), message: S })),
  states: z.array(z.strictObject({ entity: S, field: Key, start: S, moves: z.array(z.strictObject({ from: S, to: S, needs: z.array(S).describe("field keys that must be filled before this move, else []") })) })),
  schedules: z.array(z.strictObject({ entity: S, field: S.describe("date field that is due"), every: z.enum(["day", "week", "month"]), at: S.describe("HH:MM"), title: S })),
  shares: z.array(S).describe("entity keys other people may read, else []"),
  calcs: z.array(z.strictObject({ key: Key, label: S, kind: z.enum(["sum", "avg", "count", "max", "min"]), entity: S, field: S.describe("number field, \"\" for count") })),
  game: z.strictObject({ kind: S.describe('"" unless a card or turn game: "pairs" (memory, match cards), "echo" (repeat a growing sequence) or "tap" (whack-a-mole: tap the mole, symbols[0] is its emoji); any other game kind is reported unsupported'), symbols: z.array(S).describe("pairs: 2-12 symbols (emoji), echo: 2-6 pad labels, else []"), cols: z.number().describe("pairs: columns 2-6, else 0"), rounds: z.number().describe("echo: rounds 2-12, tap: hits to win 1-99, else 0") }),
});
export type Intent = z.infer<typeof intentSchema>;
export const intentJsonSchema = (): Record<string, unknown> => ({ type: "object", additionalProperties: false, required: ["intent"], properties: { intent: z.toJSONSchema(intentSchema) } });
export const unwrapIntent = (raw: unknown): unknown => (raw && typeof raw === "object" && "intent" in raw ? (raw as { intent: unknown }).intent : raw);

/** Game kinds that expand through packages/blocks/gamePresets.ts (GAME2); the preset logic lives there, not here. */
export const PRESET_KINDS = ["pairs", "echo", "tap"];
const P = (path: string) => ({ "@path": path });
const call = (fn: string, args: Record<string, unknown>) => ({ "@call": fn, args });
const MONEY = /price|cost|amount|total|budget|fee|rent|salary|spend|paid|owe|balance|income|wage|bill/i;

/** Why an intent cannot be built (coded, for the repair round). Empty = buildable. */
export function intentProblems(i: Intent): string[] {
  const out: string[] = [];
  if (i.game.kind) return PRESET_KINDS.includes(i.game.kind) ? [] : [`I-game: game kind "${i.game.kind}" has no preset yet (pairs, echo, tap)`];
  if (!i.entities.length) return ["I-empty: no entities"];
  const ents = new Map(i.entities.map((e) => [e.key, e]));
  if (ents.size !== i.entities.length) out.push("I-dup: two entities share a key");
  const has = (e: string, f: string) => ents.get(e)?.fields.some((x) => x.key === f) || i.relations.some((r) => r.from === e && r.field === f);
  for (const r of i.relations) { if (!ents.has(r.from) || !ents.has(r.to)) out.push(`I-rel: relation ${r.from}.${r.field} -> ${r.to} names an entity that is not in entities`); else if (ents.get(r.from)!.fields.some((x) => x.key === r.field)) out.push(`I-rel-field: ${r.from}.${r.field} is listed in fields and in relations; keep it only in relations`); }
  for (const r of i.rules) if (!has(r.entity, r.field) || (r.kind === "notBefore" && !has(r.entity, r.other))) out.push(`I-rule: rule on ${r.entity}.${r.field} names a field that does not exist`);
  for (const s of i.states) { const names = new Set([s.start, ...s.moves.flatMap((m) => [m.from, m.to])]); if (!ents.has(s.entity)) out.push(`I-state: states on unknown entity ${s.entity}`); else if (!s.moves.length) out.push(`I-state-moves: ${s.entity}.${s.field} has no moves`); else if (!s.moves.some((m) => m.from === s.start)) out.push(`I-state-start: no move leaves the start state "${s.start}"`); for (const m of s.moves) for (const n of m.needs) if (!has(s.entity, n)) out.push(`I-state-need: move ${m.from}->${m.to} needs unknown field ${n}`); void names; }
  for (const s of i.schedules) if (!ents.get(s.entity)?.fields.some((f) => f.key === s.field && f.type === "date")) out.push(`I-sched: ${s.entity}.${s.field} must be a date field of that entity`);
  for (const s of i.shares) if (!ents.has(s)) out.push(`I-share: shares names unknown entity ${s}`);
  for (const c of i.calcs) if (!ents.has(c.entity) || (c.kind !== "count" && !ents.get(c.entity)!.fields.some((f) => f.key === c.field && f.type === "number"))) out.push(`I-calc: ${c.key} needs a number field of ${c.entity}`);
  return out;
}

/** The app an intent describes. Pure; throws only when intentProblems is non-empty. */
export function compileIntent(i: Intent): UtopiaPackage {
  const bad = intentProblems(i);
  if (bad.length) throw new Error(bad[0]);
  if (i.game.kind) return compileGame(i);
  const ents = new Map(i.entities.map((e) => [e.key, e]));
  const stateOf = (e: string) => i.states.find((s) => s.entity === e);
  const relsOf = (e: string) => i.relations.filter((r) => r.from === e);
  const lists: J = {}, draft: J = {}, data: J = {}, actions: J = {}, model: J = {}, comps: J[] = [], kids: string[] = [], computed: J = {};
  const rowName = (e: string) => ents.get(e)!.fields.find((f) => f.type === "text")?.key ?? ents.get(e)!.fields[0].key;
  kids.push("head");
  comps.push({ id: "head", component: "Text", text: `# ${i.name}` }, { id: "tip", component: "Text", text: i.desc, variant: "caption" });
  kids.push("tip");
  for (const e of i.entities) {
    const k = e.key, st = stateOf(k), rels = relsOf(k), title = rowName(k);
    lists[k] = { ...Object.fromEntries(e.fields.map((f) => [f.key, f.type === "choice" ? "choice" : f.type])), ...Object.fromEntries(rels.map((r) => [r.field, "id"])), ...(st && !e.fields.some((f) => f.key === st.field) ? { [st.field]: "text" } : {}) };
    // a form opens on a value every rule accepts: the lowest allowed number, the first sample row's date
    const lowest = (f: string) => Math.max(0, ...i.rules.filter((r) => r.entity === k && r.field === f && r.kind === "min").map((r) => r.value));
    const sampleDate = (n: number) => (e.unique.includes(e.fields[n].key) ? "2030-01-01" : /^\d{4}-\d\d-\d\d$/.test(e.seed[0]?.[n] ?? "") ? e.seed[0][n] : "2027-01-15"); // a unique date must not equal a sample row
    draft[k] = { ...Object.fromEntries(e.fields.map((f, n) => [f.key, f.type === "number" ? lowest(f.key) : f.type === "date" ? sampleDate(n) : f.type === "bool" ? false : f.type === "choice" ? [f.options[0] ?? ""] : ""])), ...Object.fromEntries(rels.map((r) => [r.field, ""])), ...(st ? { [st.field]: st.start } : {}) };
    data[k] = e.seed.slice(0, 3).map((row, n) => ({
      id: `${k}${n + 1}`,
      ...Object.fromEntries(e.fields.map((f, c) => [f.key, f.type === "number" ? Number(amountText(row[c]) ?? 0) : f.type === "bool" ? row[c] === "true" : f.type === "date" ? (/^\d{4}-\d\d-\d\d$/.test(row[c] ?? "") ? row[c] : "2027-01-15") : f.type === "choice" ? (f.options.includes(row[c] ?? "") ? row[c] : f.options[0] ?? "") : row[c] ?? ""])),
      ...Object.fromEntries(rels.map((r) => [r.field, `${r.to}${(n % Math.max(1, ents.get(r.to)!.seed.length)) + 1}`])),
      ...(st ? { [st.field]: st.start } : {}),
    }));
    // model: required, unique, relations, checks, states
    const m: J = {};
    const req = [...new Set([...e.required.filter((f) => e.fields.some((x) => x.key === f)), ...rels.map((r) => r.field)])];
    if (req.length) m.required = req;
    const uq = e.unique.filter((f) => e.fields.some((x) => x.key === f && x.type !== "number")); // a unique number is refused by check(): codes are ids
    if (uq.length) m.unique = uq.map((f) => ({ fields: [f] }));
    if (rels.length) m.relations = Object.fromEntries(rels.map((r) => [r.field, { to: r.to, kind: "one-to-many", onDelete: r.onDelete }]));
    const checks = i.rules.filter((r) => r.entity === k).map((r) => (r.kind === "notBefore"
      ? { fields: [r.other, r.field], message: r.message, rule: call("gt", { a: call("daysBetween", { from: P(`/$row/${r.other}`), to: P(`/$row/${r.field}`) }), b: -1 }) }
      : { fields: [r.field], message: r.message, rule: call(r.kind === "min" ? "gt" : "gt", r.kind === "min" ? { a: P(`/$row/${r.field}`), b: r.value - 1e-9 } : { a: r.value + 1e-9, b: P(`/$row/${r.field}`) }) }));
    if (checks.length) m.checks = checks;
    if (st) m.states = { field: st.field, start: st.start, moves: Object.fromEntries([...new Set(st.moves.map((x) => x.from))].map((from) => [from, Object.fromEntries(st.moves.filter((x) => x.from === from).map((x) => [x.to, x.needs]))])) };
    if (Object.keys(m).length) model[k] = m;
    // screen: heading, list, add form
    const inputs = [
      ...e.fields.map((f) => {
        const { component, ...props } = (vocab.components as Record<string, J>)[f.type];
        return { id: `${k}_in_${f.key}`, component, label: f.unit ? `${f.label} (${f.unit})` : f.label, ...props, value: P(`/draft/${k}/${f.key}`), ...(f.type === "choice" ? { options: f.options.map((o) => ({ label: o, value: o })) } : {}) };
      }),
      ...rels.map((r) => ({ id: `${k}_in_${r.field}`, component: "ChoicePicker", displayStyle: "chips", label: cap(ents.get(r.to)!.item), value: P(`/draft/${k}/${r.field}`), options: P(`/${r.to}`) })),
    ];
    const item: J = {};
    for (const f of e.fields) item[f.key] = f.type === "choice" ? call("first", { value: P(`/draft/${k}/${f.key}`) }) : P(`/draft/${k}/${f.key}`);
    for (const r of rels) item[r.field] = P(`/draft/${k}/${r.field}`);
    if (st) item[st.field] = P(`/draft/${k}/${st.field}`);
    actions[`add_${k}`] = [{ if: call("isValid", { of: k, value: P(`/draft/${k}`) }), then: [{ add: `/${k}`, item: P(`/draft/${k}`), submit: true }, { reset: `/draft/${k}` }, { toast: `${cap(e.item)} added` }], else: [{ toast: "Fix the marked fields first" }] }];
    if (e.fields.some((f) => f.type === "choice")) actions[`add_${k}`][0].then[0].item = item;
    actions[`del_${k}`] = [{ remove: `/${k}`, id: P("/$event/id") }];
    const rowActions: J[] = [{ label: "Delete", action: { event: { name: `del_${k}`, context: { id: P("id") } } } }];
    if (st) {
      const froms = [...new Set(st.moves.map((x) => x.from))], step = (from: string) => ({ patch: `/${k}`, id: P("/$event/id"), with: { [st.field]: st.moves.find((x) => x.from === from)!.to } });
      actions[`next_${k}`] = froms.map((from, n) => ({ if: call("eq", { a: P("/$event/state"), b: from }), then: [step(from)], else: n === froms.length - 1 ? [step(froms[0])] : [] })); // the last else: a row in an unknown state tries the first move (the moves table refuses what is not allowed)
      rowActions.unshift({ label: "Next ›", action: { event: { name: `next_${k}`, context: { id: P("id"), state: P(st.field) } } } });
    }
    const meta = [...e.fields.filter((f) => f.key !== title && f.type !== "longtext").slice(0, 3).map((f) => `\${${f.key}}`), ...(st ? [`\${${st.field}}`] : [])].join(" · ");
    comps.push(
      { id: `${k}_h`, component: "Text", text: `## ${cap(k.replace(/([A-Z])/g, " $1").toLowerCase())}` },
      { id: `${k}_list`, component: "List", children: { path: `/${k}` }, item: { view: `${k}_row` }, actions: rowActions },
      { id: `${k}_row`, component: "Column", children: [`${k}_t`, ...(meta ? [`${k}_m`] : [])] },
      { id: `${k}_t`, component: "Text", text: call("formatString", { value: `**\${${title}}**` }) },
      ...(meta ? [{ id: `${k}_m`, component: "Text", text: call("formatString", { value: meta }), variant: "caption" }] : []),
      { id: `${k}_form`, component: "Column", children: [`${k}_fh`, ...inputs.map((x) => x.id), `${k}_add`] },
      { id: `${k}_fh`, component: "Text", text: `### New ${e.item}` },
      ...inputs,
      { id: `${k}_add`, component: "Button", child: `${k}_add_t`, variant: "primary", action: { event: { name: `add_${k}` } } },
      { id: `${k}_add_t`, component: "Text", text: `Add ${e.item}` },
    );
    kids.push(`${k}_h`, `${k}_list`, `${k}_form`);
  }
  i.calcs.forEach((c) => {
    const money = c.kind === "sum" && MONEY.test(c.field + c.label), fn = money ? "moneySum" : c.kind;
    computed[`/view/${c.key}`] = call(fn, { list: P(`/${c.entity}`), ...(c.kind === "count" ? {} : { field: c.field }) });
    comps.push({ id: `calc_${c.key}`, component: "Text", text: call("formatString", { value: `**${c.label}:** \${/view/${c.key}}` }) });
    kids.splice(2, 0, `calc_${c.key}`);
  });
  const perms = i.schedules.length ? ["notify"] : [];
  const schedule = i.schedules.map((s, n) => {
    actions[`remind_${n}`] = [{ native: "notify", args: { id: `r${n}`, title: s.title, body: `${cap(s.entity)}: check ${s.field}` } }];
    return { run: `remind_${n}`, every: s.every, at: /^\d\d:\d\d$/.test(s.at) ? s.at : "08:00" };
  });
  const top = { ...(Object.keys(model).length ? { model } : {}), ...(schedule.length ? { schedule } : {}), ...(i.shares.length ? { shares: i.shares } : {}) };
  const home = { version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { ...data, draft, ui: {}, view: {} }, components: [{ id: "root", component: "Column", children: kids }, ...comps] } };
  const pkg = { name: i.name, description: i.desc, utopia: { v: 1, id: i.id, icon: i.icon, color: i.color, ...(i.category ? { category: i.category } : {}), permissions: perms, computed, actions, lists, ...top }, messages: [home] } as unknown as UtopiaPackage;
  return pkg;
}

/** compile + check: the problems check() finds, so a test or the repair loop sees them. */
export const checkIntent = (i: Intent): string[] => { try { return check(compileIntent(i), false, true); } catch (e) { return [(e as Error).message]; } };

/** A card or turn game: one Game component whose `game` is the preset (the engine does the rest), plus the score and the best kept in app data. */
function compileGame(i: Intent): UtopiaPackage {
  const g = i.game, pairs = g.kind === "pairs", tap = g.kind === "tap", better = pairs ? "lt" : "gt";
  const game = pairs ? { preset: "pairs", symbols: g.symbols.slice(0, 12), cols: g.cols || 4, seed: 3 } : tap ? { preset: "tap", symbols: g.symbols.slice(0, 1), win: g.rounds || 10, seed: 3 } : { preset: "echo", symbols: g.symbols.slice(0, 6), rounds: g.rounds || 6 };
  const label = pairs ? "Moves" : tap ? "Hits" : "Rounds", home = { version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { score: 0, best: 0 }, components: [
    { id: "root", component: "Column", children: ["title", "play", "stats"] }, { id: "title", component: "Text", text: `# ${i.name}` },
    { id: "play", component: "Game", label: i.name, width: 240, score: P("/score"), onEnd: { event: { name: "end" } }, game },
    { id: "stats", component: "Row", children: ["s1", "s2"] }, { id: "s1", component: "Stat", label, value: P("/score") }, { id: "s2", component: "Stat", label: pairs ? "Best (fewest moves)" : tap ? "Best (most hits)" : "Best (most rounds)", value: P("/best") }] } };
  const end = [{ if: call("or", { values: [call("eq", { a: P("/best"), b: 0 }), call(better, { a: P("/$event/score"), b: P("/best") })] }), then: [{ set: "/best", to: P("/$event/score") }], else: [] }];
  return { name: i.name, description: i.desc, utopia: { v: 1, id: i.id, icon: i.icon, color: i.color, category: "Games", permissions: [], actions: { end }, lists: {} }, messages: [home] } as unknown as UtopiaPackage;
}
