// Which building blocks a request needs, and their exact prop contracts for the assistant (ADR 0023, 0025). The text is each block's own skill section
// (packages/capabilities/<name>/skill.md, generated into the developer skill), so nothing here is copied by hand: a new block's `when` and skill.md are all it takes.
import { MANIFESTS } from "@utopia/capabilities/registry.gen";
import type { Capability } from "@utopia/capabilities/types";
import { SKILLS } from "./skills.gen";

const developer = () => SKILLS.find((s) => s.layer === "developer")?.body ?? "";
/** The blocks a request is for: the words match a block's `when`, or the app being changed already uses one of its components. */
export const blocksFor = (request: string, base?: unknown): Capability[] => {
  const app = base ? JSON.stringify(base) : "", own = base ? `${(base as { name?: string }).name ?? ""} ${(base as { description?: string }).description ?? ""}` : ""; // a follow-up ("count my turns") rarely repeats the word that made the app a game
  return MANIFESTS.filter((m) => m.skill && ((m.when && new RegExp(m.when, "i").test(`${request} ${own}`)) || Object.keys(m.components).some((c) => app.includes(`"component":"${c}"`))));
};
/** A block's section of the developer skill: the `## ` heading that names one of its components, down to the next. */
const sectionOf = (m: Capability) => new RegExp(`^## [^\\n]*\\b(${Object.keys(m.components).join("|")})\\b[^\\n]*\\n[\\s\\S]*?(?=\\n## |(?![\\s\\S]))`, "m").exec(developer())?.[0] ?? "";

const REL = /\b(belongs? to|belonging to|can(?:'|no)t be (?:deleted|removed)|(?:has|have) (?:many|several)|linked to|assigned to|before (?:it|they) can be (?:deleted|removed))\b/i;
const STATE = /\b(one at a time|only one \w+ (?:at|per)|stages?|statuses|workflow|approv\w*|submitted|moves? (?:to|from))\b/i;
// Each names the thing itself, not a word near it: "daily goal", "total distance" and "friends and family" are plain lists, which the cheap spec path does well.
const SCHED = /\b(remind\w*|notif(?:y|ies|ications?)|alarms?|digest|every (?:morning|evening|night|week|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day))\b/i;
const SHARE = /\b(shared|sharing|share (?:it|this|them|a link|with)|roommates?|housemates?|collaborat\w*|invit(?:e|es|ing)|whole (?:family|household|team))\b/i;
const MONEY = /[$€£₹]\s?\d|\b(?:money|costs?|prices?|budgets?|spending|expenses?|income|revenue|invoices?|ow(?:e|es|ed)|rent|wages?|salary|fees?|(?:un)?paid|payments?)\b/i;
/** What an app file holds once it has a schedule, sharing or money. */
const HAS = { schedule: /"schedule"|"native":"notify"/, sharing: /"shares"|"session"|"native":"invite"/, money: /"money[A-Z]\w+"|"currency"|"formatCurrency"/ };
/** Requests that name a relation, delete rule, state process, schedule, sharing or money: the model generator only writes those in full-file generation, with the Data model section. */
const dataGuide = (request: string) => ([REL, STATE, SCHED, SHARE, MONEY].some((r) => r.test(request)) ? /^## Data model[^\n]*\n[\s\S]*?(?=\n## |(?![\s\S]))/m.exec(developer())?.[0] ?? "" : "");
/** What the request names that the app lacks, in the words of a repair prompt: a relation, a state process, a schedule, sharing, money, a Game. Deterministic, so the repair round is exact. */
export const unmet = (request: string, pkg: unknown): string[] => {
  const s = JSON.stringify(pkg), out: string[] = [];
  if (REL.test(request) && !s.includes('"relations"')) out.push('missing relation: a field holding the other list\'s id, declared in utopia.model.<list>.relations.<field> {"to", "kind", "onDelete"}');
  if (STATE.test(request) && !s.includes('"states"')) out.push('missing rule: the stages or approval are not a states process; add utopia.model.<list>.states {"field", "start", "moves"}');
  if (SCHED.test(request) && !HAS.schedule.test(s)) out.push('missing schedule: the request names a reminder or something recurring; add utopia.schedule [{"run", "every", "at"}] with an action that does {"native": "notify"} (permission notify)');
  if (SHARE.test(request) && !HAS.sharing.test(s)) out.push('missing sharing: the request names other people using it; add utopia.shares ["<list>"] and a button that runs {"native": "invite"}');
  if (MONEY.test(request) && !HAS.money.test(s)) out.push('missing money: amounts are added and shown with the money functions ({"@call": "moneySum"|"moneyAdd"|"moneyFormat"}) or a currency, not plain numbers');
  if (/\bgames?\b/i.test(request) && !s.includes('"component":"Game"')) out.push("missing Game component: a game is one Game component with its rules in the game prop, not Buttons");
  return out;
};

/** The sections to send with a request for 3D, AR, games and 3D charts, or one that names a relation, delete rule, state process, schedule, sharing or money; "" for any other app. */
export const guideFor = (request: string, base?: unknown): string => {
  const parts = [...blocksFor(request, base).map(sectionOf), base ? "" : dataGuide(request) /* a change request gets it from modelGuide */].filter(Boolean);
  return parts.length ? `Building-block guide (exact props; utopia-check enforces every line, so follow it, and make games original designs, never copies of existing games; the game / Scene3D / ARScene object takes only the keys listed in its section, never an \"id\" or any other extra key; utopia.about.reasons values are plain strings):\n${parts.join("\n\n")}` : "";
};

/** The data-model section of the developer skill (relations, delete rules, states, checks). The whole-file prompt does not teach it, so "link these", "never more than" and "move between columns" had nowhere to go. */
export const modelGuide = (): string => /^## Data model[^\n]*\n[\s\S]*?(?=\n## |(?![\s\S]))/m.exec(developer())?.[0] ?? "";
