// L42 (ADR 0077, 0078): describe an app in one sentence -> short-form YAML -> expand -> check() clean -> demo track -> open.
// No new model path: the one `AI` of the gateway (ai.ts) writes the short file; everything after it is deterministic. A reply that fails
// (YAML, ShortError with its path and fix, check()) goes back to the model with the exact message, twice at most.
import { fullApp, isShort } from "@utopia/blocks/shortForm";
import { utcDay } from "@utopia/util/date";
import { parseText } from "@utopia/blocks/yaml";
import { currencyOf } from "@utopia/a2ui/functions";
import { locale } from "@utopia/util/say";
import type { AI } from "./ai";
import { autoTrack } from "@utopia/runtime/demoData";
import { check, lint, parsePackage, surfaces, type UtopiaPackage } from "@utopia/runtime/package";

export const DESCRIBE_PROMPT = `You build Utopia apps from one sentence. Reply with ONE YAML file in Utopia's short form, nothing else. About 30-50 lines.
name: App name            icon: a Material Design Icons name (school, store, dumbbell)      color: "#hex"      tip: one line on how to use it
lists:                    each list is a table of rows; the app gets screens, add/edit forms, search, undo and export for it
  <key>:                  letters and digits, like fees or habits
    title: <field>        the field that names a row (default: the first text field)
    noun: Fee             one row's name
    fields: {name: text, amount: money, due: date, paid: check, stage: [Todo, Done], note: longtext}
      types: text, longtext, number, money (the person's own currency; money:EUR only for one they name), date, datetime, check, select (a list of options), url, email, phone, slider.
      A name often says its type (email, phone, amount, due, paid, notes), so write a type only when it is not obvious.
    views: [list, table, board, calendar, chart, timeline, gallery]   board needs a select field; calendar and timeline a date; chart a select or check
    seed: 3 realistic rows, {field: value} with the field names above (dates "2026-12-05"); the demo plays over them
stats: [{label: Pending, sum: fees.amount}, {label: Late, count: fees, where: {paid: false}}]
actions: {mark_paid: {label: Mark paid, list: fees, set: {paid: true}}}   a button on a row that sets fields
Use the person's own words for names, and local names. No code, no comments, no prose, no markdown fences.`;

type J = Record<string, unknown>;
export type Described = {
  /** The short file the model wrote. */
  yaml: string;
  /** The full spec 2 app it expands to (check() clean). */
  app: J;
  /** The app as the runtime holds it. */
  pkg: UtopiaPackage;
  /** The demo that plays over it: every screen, a sample row, its main buttons. */
  track: ReturnType<typeof autoTrack>;
  /** Where to open it once installed. */
  route: string;
};

/** The YAML in a reply: the first fenced block if the model fenced it, else the whole text. */
export const yamlOf = (text: string) => (/```(?:ya?ml)?\s*\n([\s\S]*?)```/i.exec(text)?.[1] ?? text).trim();

/** One reply as a described app, or the messages that say what to fix. Pure. */
export function build(text: string): Described | string[] {
  const yaml = yamlOf(text);
  try {
    const short = parseText(yaml);
    if (!short || typeof short !== "object") return ["the reply is not a YAML file; reply with the short form only"];
    const own = short as J, tag = typeof own.locale === "string" ? own.locale : locale();
    const app = fullApp(isShort(own) ? { ...own, locale: tag, currency: own.currency ?? currencyOf(tag) } : own) as J, lists = (short as J).lists as Record<string, { seed?: unknown[] }> | undefined;
    const seeded = Object.entries(lists ?? {}).filter(([, l]) => Array.isArray(l?.seed) && l.seed.length).map(([k]) => k);
    if (seeded.length) { const u = app.utopia as J, d = (u.data ??= {}) as J; d.sample = seeded; } // what a model seeds is demo data (ADR 0089), as the forge marks its own
    const problems = check(app);
    if (problems.length) return problems;
    const pkg = parsePackage(app), warnings = lint(pkg);
    if (warnings.length) return warnings.map((w) => `warning: ${w}`);
    const track = autoTrack(pkg);
    if (!surfaces(pkg).length || track.steps.some((s) => s.do === "open" && !surfaces(pkg).includes(String(s.screen)))) return ["the demo opens a screen the app does not have"];
    return { yaml, app, pkg, track, route: `/app/${pkg.utopia.id}` };
  } catch (e) {
    return [(e as Error).message];
  }
}

/** One sentence in, an app out. Up to three replies; each failure goes back to the model with its exact messages. */
export async function describeApp(ai: AI, sentence: string, onStatus?: (s: string) => void): Promise<Described> {
  const messages: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: `App idea: ${sentence.trim()}\nToday is ${utcDay()}.` }];
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    onStatus?.(attempt ? `Fixing ${attempt}…` : "Imagining…");
    const text = await ai.reply(messages, "low", DESCRIBE_PROMPT), made = build(text);
    if (!Array.isArray(made)) return made;
    problems = made;
    messages.push({ role: "assistant", content: text }, { role: "user", content: `These problems need fixing; reply with the whole corrected YAML file only:\n${problems.slice(0, 20).join("\n")}` });
  }
  throw new Error(`Could not build a valid app — try describing it differently.\n${problems.slice(0, 5).join("\n")}`);
}

/** Installs the app on this device and says where to open it (its demo is "Show me" in its ⋯ menu). `install` is library.install. */
export const open = (d: Described, install: (pkg: UtopiaPackage) => void) => (install(d.pkg), d.route);
