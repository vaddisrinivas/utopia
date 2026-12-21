// First-pass generation through an INTENT (GEN3): the model writes the structure (intent.ts), code builds the app, and a repair loop works on the
// intent (about 20x fewer tokens than repairing a whole app). Coverage is derived from the REQUEST by keyword rules, never from a checklist.
import { autofix } from "./autofix";
import type { AI } from "./ai";
import { extractJson } from "./extract";
import { compileIntent, intentJsonSchema, intentProblems, intentSchema, unwrapIntent, type Intent } from "./intent";
import examples from "./intent.examples.json";
import { check, type UtopiaPackage } from "@utopia/runtime/package";

/** What the request asks for, as structure slots. Deterministic; one regex per slot. */
const WANTS: [slot: string, re: RegExp][] = [
  ["relation", /\b(belongs? to|belonging to|linked to|assigned to|attached to|each \w+ (?:has|is for|is on)|(?:has|have) (?:many|several)|can(?:'|no)t be (?:deleted|removed)|before (?:it|they) can be (?:deleted|removed)|for each (?:client|customer|member|student|patient|pet|project|crop|field|team|class))\b/i],
  ["state", /\b(stages?|statuses|status|workflow|approv\w*|submitted|moves? (?:to|from)|pipeline|one at a time|quote\b.*\bpaid)\b/i],
  ["schedule", /\b(remind\w*|reminders?|due dates?|daily|weekly|monthly|every (?:day|week|month)|renew\w*|deadlines?|overdue|notify|notification)\b/i],
  ["share", /\b(share[sd]?|sharing|invite|team|family|together|household|everyone|roommates?|members?)\b/i],
  ["calc", /\b(totals?|sum|average|balance|budget|spend|spent|owe[sd]?|cost|costs|profit|count of|how many)\b/i],
];
/** Coded messages for what the request names and the intent lacks. */
export function coverage(request: string, i: Intent): string[] {
  const out: string[] = [], lists = i.entities.length;
  const miss: Record<string, [boolean, string]> = {
    relation: [!i.relations.length, "C-relation: the request links things (belongs to / has many / cannot be deleted while ...): add relations {from, field, to, onDelete} between two entities, and make the other kind of thing its own entity"],
    state: [!i.states.length, "C-state: the request has stages or statuses: add states {entity, field, start, moves[from,to,needs]}"],
    schedule: [!i.schedules.length && !i.entities.some((e) => e.fields.every((f) => f.type !== "date")), "C-schedule: reminders or due dates are asked for: add schedules {entity, field (a date field), every, at, title}"],
    share: [!i.shares.length, "C-share: sharing with other people is asked for: list the entity keys in shares"],
    calc: [!i.calcs.length && i.entities.some((e) => e.fields.some((f) => f.type === "number")), "C-calc: a total, balance or average is asked for: add calcs {key, label, kind, entity, field}"],
  };
  for (const [slot, re] of WANTS) if (re.test(request) && miss[slot][0]) out.push(miss[slot][1]);
  if (lists === 1 && /\b(?:and (?:their|its|each)|with (?:their|its|each|many) )\b/i.test(request) && !i.relations.length) out.push("C-entities: the request names more than one kind of thing: give each kind its own entity");
  return out;
}

export const INTENT_SYSTEM = `You describe a Utopia app as an INTENT; code builds the app from it. Reply with the intent JSON only.
- entities: each kind of thing is its own entity (a list). Fields: text for names, number for amounts and counts, date for when, choice for fixed sets, bool for done. The first text field is the title. Give 2 realistic seed rows.
- relations: when one kind of thing belongs to another (task -> project, job -> client), do not make a text field; add relations {from, field, to, onDelete} (block = cannot delete the target while rows point at it). The link field is created for you.
- rules: min/max limits on a number, notBefore for two dates. required/unique on the entity for must-fill and no-repeat fields.
- states: a status or stage process: one start, moves {from,to,needs}; needs = fields that must be filled before that move.
- schedules: a reminder on a date field. shares: entities other people may read. calcs: a total, average, count, min or max over a number field.
- game: kind "" unless the app is a memory/matching card game ("pairs", with symbols and cols) or a repeat-the-sequence game ("echo", with symbols and rounds); then entities is [] and nothing else is needed.
Verified examples (request -> intent):
1. "Clients and their repair jobs; a job belongs to a client, can't be deleted while it has jobs; jobs go quote, booked, done, paid; due can't be before the job day." -> ${JSON.stringify(examples[0])}
2. "Shared house bills with a daily reminder for due dates and a running total." -> ${JSON.stringify(examples[1])}`;

export type IntentOptions = { /** repair rounds on the intent (default 2) */ rounds?: number; /** a verified skeleton to start from (nearest catalog app turned into an intent) */ base?: Intent; /** the full-app path, used when the intent cannot be built (game, bad reply) */ fallback?: (request: string) => Promise<UtopiaPackage>; onTrace?: (t: IntentTrace) => void };
export type IntentTrace = { rounds: number; problems: string[]; path: "intent" | "fallback" };

/** The intent from one reply: parsed, schema-checked; throws a short message the next round can act on. */
function parse(text: string): Intent {
  const r = intentSchema.safeParse(unwrapIntent(extractJson(text)));
  if (!r.success) throw new Error(`S-schema: ${r.error.issues.slice(0, 3).map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`);
  return r.data;
}

/** request -> app. Throws when no intent can be built and there is no fallback. */
export async function generateFromIntent(ai: AI, request: string, o: IntentOptions = {}): Promise<UtopiaPackage> {
  const rounds = o.rounds ?? 2, schema = intentJsonSchema();
  let problems: string[] = [], prev = "", best: UtopiaPackage | undefined, round = 0;
  for (; round <= rounds; round++) {
    const msg = round === 0
      ? `${request}${o.base ? `\n\nA verified app is close; start from this intent and change it to fit:\n${JSON.stringify(o.base)}` : ""}`
      : `${request}\n\nYour last intent:\n${prev}\nFix these and reply with the whole corrected intent:\n- ${problems.join("\n- ")}`;
    let text = "";
    try { text = await ai.reply([{ role: "user", content: msg }], "low", INTENT_SYSTEM, schema); prev = text; const i = parse(text);
      problems = [...intentProblems(i)];
      if (i.game.kind && problems.length) break; // a game kind with no preset: full path
      if (!problems.length) {
        const pkg = autofix(compileIntent(i)).pkg as UtopiaPackage, c = check(pkg, false, true);
        if (c.length) problems = c.slice(0, 3).map((x) => `K-check: ${x}`);
        else { best = pkg; problems = i.game.kind ? [] : coverage(request, i); if (!problems.length) break; }
      }
    } catch (e) { const m = (e as Error).message; if (/credit|quota|billing|unauthor/i.test(m)) throw e; problems = [m.slice(0, 300)]; }
  }
  o.onTrace?.({ rounds: Math.min(round, rounds), problems, path: best ? "intent" : "fallback" });
  if (best) return best; // valid even if some coverage is still open
  if (o.fallback) return o.fallback(request);
  throw new Error(`No buildable intent: ${problems[0] ?? "game or empty reply"}`);
}
