// Actionable hints for an app that passes check(): each has a stable code, what is missing and a one-line fix with an example.
// Pure and generic (reads only the app itself, never a prompt or checklist). Shown by eval/agentic/validate.mts; reusable by the generator's repair loop.
import type { UtopiaPackage } from "@utopia/runtime/package";
import { clone } from "@utopia/util/json";

export type Diag = { code: string; fix: string };
type Obj = Record<string, any>;
const WORDS = (re: string) => new RegExp(`\\b(${re})`, "i");
const MONEY = WORDS("price|cost|total|balance|budget|spend|owe|paid|salary|fee|rent|allowance"), STATE = WORDS("status|stage|state|phase|progress|draft|approved|pending"), SCHED = WORDS("remind|reminder|due|daily|weekly|monthly|every day|every week|renew|deadline|overdue"), SHARE = WORDS("share|shared|invite|team|family|together|household|everyone"), GAME = WORDS("game|score|level|lives|high score|win|lose|play");

/** Every string value in the app's own screens and data (labels, text, field names), joined: what a person reads. */
function words(p: UtopiaPackage): string {
  const out: string[] = [], u = p.utopia as unknown as Obj;
  const walk = (v: unknown, key = "") => { if (typeof v === "string") { if (!/^(component|id|catalogId|version|surfaceId|event|name|action|surface|path)$/.test(key)) out.push(v); } else if (Array.isArray(v)) v.forEach((x) => walk(x, key)); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k); };
  walk(clone(p.messages ?? []));
  out.push(u.name ?? "", ...Object.values<Obj>(u.lists ?? {}).flatMap((l) => Object.keys(l)), ...Object.keys(u.lists ?? {}));
  return out.join(" \n ");
}

/** Field names that usually point at another kind of thing (a customer, a crop, a class) rather than hold a plain value. */
const REF = /^(customer|client|member|owner|user|student|teacher|patient|pet|project|course|class|category|team|parent|crop|field|plant|animal|tool|vendor|supplier|account|author|guest|table|room|trip|recipe|product|order|player|group|child|kid|person|contact|company|volunteer|route|vehicle|car|borrower|assignee|tenant|employee|section|sport|book)$/i;
const stem = (w: string) => w.toLowerCase().replace(/(ies|es|s)$/, "");

export function diagnose(p: UtopiaPackage): Diag[] {
  const u = p.utopia as unknown as Obj, text = JSON.stringify(p), flat = text.replace(/\s/g, ""), label = words(p), out: Diag[] = [];
  const lists = Object.keys(u.lists ?? {}), model: Obj = u.model ?? {}, actions: Obj = u.actions ?? {};
  const comps = (clone(p.messages ?? []) as Obj[]).flatMap((m) => (m.createSurface ? [m.createSurface as Obj] : []));
  const names = new Set(comps.flatMap((s) => (s.components ?? []).map((c: Obj) => String(c.component))));
  const hasRel = Object.values<Obj>(model).some((m) => Object.keys(m.relations ?? {}).length);

  for (const l of lists) for (const [f, t] of Object.entries<string>(u.lists[l])) {
    const linked = Object.keys(model[l]?.relations ?? {}).includes(f), own = lists.some((x) => x !== l && stem(x) === stem(f));
    if (REF.test(f) && t !== "id" && !linked && !own) out.push({ code: "D-onelist", fix: `field "${l}.${f}" names another kind of thing that has its own details: make "${f}s" its own list (name and details), change this field to type "id" and declare model.${l}.relations.${f} = {"to":"${f}s","kind":"one-to-many","onDelete":"block"} (SKILL.md, Recipes); ignore if it is only a label.` });
  }
  if (/"script":/.test(flat)) out.push({ code: "D-script", fix: 'a "script" op needs a sandbox that may not exist: use ops (set/add/patch/inc/if/each), `computed` or @call functions instead; a game uses the Game component (SKILL.md "Games").' });
  if (lists.length >= 2 && !hasRel) out.push({ code: "D-relation", fix: `lists ${lists.slice(0, 3).join(", ")} are not linked: if a row of one belongs to a row of another, give it a field of type "id" in utopia.lists and declare model.<list>.relations.<field> = {"to":"<other list>","kind":"one-to-many","onDelete":"block"} (SKILL.md, Recipes); ignore if they are truly independent.` });
  if (MONEY.test(label) && !/"@call":"(money\w+|sum|mul|add|sub|avg|count)"/.test(flat) && !Object.keys(u.computed ?? {}).length) out.push({ code: "D-calc", fix: 'amounts or totals appear in the labels but nothing is calculated: add `utopia.computed` {"total": {"@call":"sum","args":{"values":{"@path":"/items"},"field":"amount"}}} or a money function (SKILL.md, Recipes).' });
  const fieldNames = lists.flatMap((l) => Object.keys(u.lists[l]));
  if (fieldNames.some((f) => STATE.test(f)) && !Object.values<Obj>(model).some((m) => m.states)) out.push({ code: "D-state", fix: 'a status/stage field is a free-text field: declare model.<list>.states {"field":"status","start":"open","moves":{"open":{"done":[]},"done":{"open":[]}}} and change it with patch (SKILL.md, Recipes).' });
  if ((SCHED.test(label) || fieldNames.some((f) => SCHED.test(f))) && !(u.schedule ?? []).length && !/"native":"notify"/.test(flat)) out.push({ code: "D-schedule", fix: 'due dates/reminders are mentioned but nothing runs on its own: add utopia.schedule [{"run":"digest","every":"day","at":"08:00"}] with an action `digest` that does {"native":"notify","args":{"id":"d","title":"..","body":".."}} and permission "notify" (SKILL.md, Recipes).' });
  if (SHARE.test(label) && !(u.shares ?? []).length && !u.session) out.push({ code: "D-share", fix: 'sharing/team is mentioned: expose a list with "shares": ["<list>"] in utopia, and/or use utopia.session {"id":"x","turns":"many"} for several people in one app (SKILL.md, Recipes); ignore if the app is single-person.' });
  if (GAME.test(label) && /\b(game|score|lives|level)\b/i.test(label) && !names.has("Game") && comps.length) out.push({ code: "D-game", fix: 'it reads like a game but has no Game component: one Game component whose `game` prop is data (rules, entities, no scripts); a card, pairs or sequence game is just `game: {"preset": "pairs"|"echo", "symbols": [...]}`, and tic-tac-toe or any noughts-and-crosses board is `game: {"preset": "board", "rows": 3, "cols": 3, "win": 3, "players": "bot"}` (never hand-write board rules); copy the SKILL.md "Games" example and the Recipes "Games" section before inventing.' });
  for (const s of comps) { const cs: Obj[] = s.components ?? []; if (cs.length <= 2) out.push({ code: "D-empty", fix: `screen "${s.surfaceId}" has almost nothing on it: add its content (list, form fields, buttons).` }); }
  if (comps.length > 1) {
    const seen = new Set<string>([comps[0].surfaceId]), ids = comps.map((s) => String(s.surfaceId));
    const targets = [...text.matchAll(/"(?:go|screen)":"([^"]+)"/g)].map((m) => m[1]);
    const reach = ids.filter((i) => !seen.has(i) && targets.includes(i));
    const lost = ids.filter((i) => !seen.has(i) && !reach.includes(i));
    for (const i of lost) out.push({ code: "D-unreachable", fix: `screen "${i}" is never opened: add a button whose action does {"go":"${i}"} (and one with {"back":true} on it).` });
  }
  return out;
}
