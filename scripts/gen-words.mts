// gen:words: lanes edit src/shell/strings/words/en.json only; this adds the missing words to the other language files.
//   Usage: tsx scripts/gen-words.mts [--check] [--translate [--model <deployment>]] [--apply <drafts.json>] [--dir <words dir>] [--sidecar <file>]
//   Input : <dir>/en.json (array of English words) and <dir>/<lang>.json (object English word -> translation), every lang file except en and more.
//   Output: each lang file gets the missing words appended in en.json order (existing keys keep their order and values; one key per line, as the files are);
//   What reads as in English there (no translation yet, or the same word) goes to as-written.json beside the sidecar, once for all languages: {word: "*" or "de fr"}. The app joins the two again (withKept).
//           the sidecar (default src/shell/strings/untranslated-words.json) maps lang -> words still carrying the English copy that this tool added.
//   --apply: <drafts.json> is {lang: {English word: hand-written translation}}; it replaces only values still equal to the English word, keeps {placeholders}, and lists the words in the machine-draft sidecar (src/shell/strings/machine-draft-words.json) until a native speaker signs off.
//   --check: change nothing, exit 1 if any word is missing, or if a label of a part in catalog/parts has no words in some language: add the English to words/en.json and its drafts with --apply. What stays the same everywhere stands in same-words.json with its reason.  --translate: one batched call to the eval Azure provider (EVAL_AZURE_* env, deployment = --model or EVAL_AZURE_MODEL); off by default.
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import type { AI } from "@utopia/ai/ai";
import { core, each } from "../src/shell/strings/shown";
import { withKept } from "../src/shell/strings/tables";

export type Words = Record<string, string>;
/** The {placeholders} and ${expressions} of a string: a draft must carry exactly the same ones. */
const slots = (s: string): string => (s.match(/\$\{[^}]*\}|\{\w+\}/g) ?? []).sort().join("\u0000");

/** Drafts for words still carrying the English copy; a draft with other placeholders or an empty value is dropped. */
export const applyDrafts = (lang: Words, draft: Words = {}): { next: Words; applied: string[] } => {
  const applied = Object.keys(draft).filter((w) => lang[w] === w && typeof draft[w] === "string" && draft[w].trim() && draft[w] !== w && slots(draft[w]) === slots(w));
  return { next: { ...lang, ...Object.fromEntries(applied.map((w) => [w, draft[w]])) }, applied };
};

export type Sidecar = Record<string, string[]>;

/** The words `en` has and `lang` lacks, in en order. */
export const missing = (en: string[], lang: Words): string[] => en.filter((w) => !(w in lang));

/** The labels a person reads in one part: every shown string that has letters of its own beside its holes and paths. */
export const labelsOf = ({ summary: _s, computed, ...part }: Record<string, unknown>): string[] => {
  const out = new Set<string>(), bare = (s: string): string => { const t = s.replace(/\{\{\w+\}\}/g, "").replace(/\$\{[^{}]*\}/g, ""); return t === s ? s : bare(t); };
  each({ name: "", messages: [], utopia: { id: "part", blocks: part, computed: computed ?? {} } } as never, (s) => { if (/\p{L}{2}/u.test(bare(s))) out.add(s.trim()); return s; });
  return [...out];
};
export type Same = Record<string, { in?: string[]; why: string }>;
/** Part labels without words, by language: absent, or still the English copy and not in `same`. `has` finds a word as the app does (markers and end punctuation aside). */
export const partGaps = (parts: Record<string, Record<string, unknown>>, langs: Record<string, Words>, same: Same, has: (s: string, l: Words) => string | undefined): string[] =>
  Object.entries(parts).flatMap(([id, p]) => labelsOf(p).flatMap((s) => {
    const ok = same[s] ?? same[core(s)], no = Object.keys(langs).filter((l) => { const v = has(s, langs[l]); return !(ok && (ok.in ?? [l]).includes(l)) && (!v || v === s || v === core(s)); });
    return no.length ? [`catalog/parts/${id}.json: "${s}" has no words in ${no.join(", ")}`] : [];
  }));

/** `lang` plus its missing words (English copy or the given translation), existing order untouched. */
export const fill = (en: string[], lang: Words, translated: Words = {}): { next: Words; added: string[] } => {
  const added = missing(en, lang);
  return { next: { ...lang, ...Object.fromEntries(added.map((w) => [w, translated[w] ?? w])) }, added };
};

/** One line per key, the layout the files already have. */
export const serialize = (w: Words): string => `{\n${[...Object.entries(w).filter(([k]) => k), ...("" in w ? [["", ""]] : [])].map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`;

const read = <T,>(f: string): T => JSON.parse(readFileSync(f, "utf8")) as T;
/** Every language's words as the app has them: its file, and what as-written.json says it keeps. */
export const wordsOf = (dir = "src/shell/strings/words", keptPath = `${dirname(dir)}/as-written.json`): Record<string, Words> => {
  const kept = existsSync(keptPath) ? read<Words>(keptPath) : {};
  return Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".json") && !["en.json", "more.json"].includes(f)).map((f) => f.slice(0, -5)).sort().map((l) => [l, withKept(l, read<Words>(`${dir}/${l}.json`), kept)]));
};
/** Writes them back apart: copies of the English into as-written.json (where there is one), the rest into the language's file. */
const store = (dir: string, keptPath: string, all: Record<string, Words>) => {
  const put = (f: string, text: string) => { if (readFileSync(f, "utf8") !== text) { writeFileSync(`${f}.tmp`, text); renameSync(`${f}.tmp`, f); } }, langs = Object.keys(all), split = existsSync(keptPath);
  const same = split ? [...new Set([...Object.keys(read<Words>(keptPath)), ...langs.flatMap((l) => Object.keys(all[l]))])].filter(Boolean) : [], who = (w: string) => langs.filter((l) => all[l][w] === w);
  if (split) put(keptPath, serialize({ ...Object.fromEntries(same.map((w) => [w, who(w)] as const).filter(([, ls]) => ls.length).map(([w, ls]) => [w, ls.length === langs.length ? "*" : ls.join(" ")])), "": "" }));
  for (const l of langs) { const own = Object.fromEntries(Object.entries(all[l]).filter(([k, v]) => !split || !k || k !== v)); if (JSON.stringify(own) !== JSON.stringify(read(`${dir}/${l}.json`))) put(`${dir}/${l}.json`, serialize(own)); }
};

/** Ask once for every language's missing words; keep only non-empty string answers for words that were asked. */
export async function translateAll(ai: AI, need: Record<string, string[]>): Promise<Record<string, Words>> {
  const langs = Object.keys(need).filter((l) => need[l].length);
  if (!langs.length) return {};
  const system = "Translate UI words from English. Reply with JSON only: {\"<lang code>\": {\"<English word>\": \"<translation>\"}}. Keep {placeholders} and punctuation exactly; keep names like Utopia untranslated.";
  const reply = await ai.reply([{ role: "user", content: JSON.stringify(need) }] as never, "low" as never, system);
  const json = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)) as Record<string, Words>;
  const out: Record<string, Words> = {};
  for (const l of langs) for (const w of need[l]) { const t = json[l]?.[w]; if (typeof t === "string" && t.trim()) (out[l] ??= {})[w] = t; }
  return out;
}

export async function run(dir: string, sidecarPath: string, opts: { check?: boolean; ai?: AI; drafts?: Record<string, Words> } = {}): Promise<{ added: Record<string, number>; untranslated: Sidecar }> {
  const en: string[] = JSON.parse(readFileSync(`${dir}/en.json`, "utf8"));
  const keptPath = `${dirname(sidecarPath)}/as-written.json`, files = wordsOf(dir, keptPath), langs = Object.keys(files);
  const need = Object.fromEntries(langs.map((l) => [l, missing(en, files[l])]));
  const total = Object.values(need).reduce((n, a) => n + a.length, 0);
  const added = Object.fromEntries(langs.map((l) => [l, need[l].length]));
  const old: Sidecar = existsSync(sidecarPath) ? JSON.parse(readFileSync(sidecarPath, "utf8")) : {};
  if (opts.check) return { added, untranslated: old };
  const tr = opts.ai ? await translateAll(opts.ai, need) : {};
  const untranslated: Sidecar = {}, draftPath = sidecarPath.replace("untranslated-words", "machine-draft-words");
  const drafted: Sidecar = existsSync(draftPath) ? JSON.parse(readFileSync(draftPath, "utf8")) : {};
  for (const l of langs) {
    const d = applyDrafts(files[l], opts.drafts?.[l]), { next, added: a } = fill(en, d.next, tr[l]);
    if (d.applied.length) drafted[l] = [...new Set([...(drafted[l] ?? []), ...d.applied])];
    files[l] = next;
    // still English: this run's additions with no translation, plus earlier ones whose value is still the English copy
    const left = [...(old[l] ?? []).filter((w) => next[w] === w), ...a.filter((w) => !tr[l]?.[w])];
    if (left.length) untranslated[l] = [...new Set(left)];
  }
  store(dir, keptPath, files);
  if (opts.drafts) writeFileSync(draftPath, `${JSON.stringify(drafted, null, 1)}\n`);
  if (total || Object.keys(old).length) writeFileSync(sidecarPath, `${JSON.stringify(untranslated, null, 1)}\n`);
  return { added, untranslated };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2), get = (k: string) => argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined;
  const dir = get("dir") ?? "src/shell/strings/words", sidecar = get("sidecar") ?? "src/shell/strings/untranslated-words.json";
  let ai: AI | undefined;
  if (argv.includes("--translate")) {
    const { azureAI, azureFromEnv } = await import("../eval/provider");
    const cfg = azureFromEnv(process.env), model = get("model") ?? process.env.EVAL_AZURE_MODEL;
    if (!cfg || !model) { console.error("--translate needs EVAL_AZURE_BASE, EVAL_AZURE_API_KEY and --model <deployment> (or EVAL_AZURE_MODEL)"); process.exit(2); }
    ai = azureAI(cfg, model);
  }
  const r = await run(dir, sidecar, { check: argv.includes("--check"), ai, drafts: get("apply") ? JSON.parse(readFileSync(get("apply")!, "utf8")) : undefined });
  const n = Object.values(r.added).reduce((a, b) => a + b, 0);
  console.log(`${argv.includes("--check") ? "missing" : "added"} ${n} words across ${Object.values(r.added).filter(Boolean).length} languages`);
  const J = (f: string) => JSON.parse(readFileSync(f, "utf8")), names = (d: string) => readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  const gaps = partGaps(Object.fromEntries(names("catalog/parts").map((f) => [f, J(`catalog/parts/${f}.json`)])), wordsOf(dir, `${dirname(sidecar)}/as-written.json`), J("src/shell/strings/same-words.json"), (s, l) => l[s] ?? l[core(s)]);
  if (gaps.length) console.log(gaps.join("\n"));
  if (argv.includes("--check") && (n || gaps.length)) process.exit(1);
}
