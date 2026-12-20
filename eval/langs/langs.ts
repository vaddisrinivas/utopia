// Creation quality per UI language: the same prompts in each built-in language, run through the app-maker harness (packages/ai/appEval.ts), tabulated, gaps listed.
import { z } from "zod";
import raw from "./prompts.json";
import { PROMPTS, type Prompt, type Run } from "../../packages/ai/appEval";

/** eval/langs/prompts.json: `base` ids are tier-1 prompts whose checklist is reused; `prompts[lang][i]` is base[i] said in that language. */
export const PromptFile = z.object({ version: z.literal(1), base: z.array(z.string()).min(1), prompts: z.record(z.string(), z.array(z.string().min(1))) })
  .superRefine((f, c) => { for (const [l, ps] of Object.entries(f.prompts)) if (ps.length !== f.base.length) c.addIssue({ code: "custom", message: `${l}: ${ps.length} prompts, expected ${f.base.length}` }); });
export type PromptFile = z.infer<typeof PromptFile>;
/** One row of the table: a language's creation results over its prompts, both modes. */
export type LangRow = { lang: string; runs: number; passed: number; successRate: number; coverage: number };

export const file: PromptFile = PromptFile.parse(raw);
export const idOf = (base: string, lang: string) => `${base}@${lang}`;
export const langOf = (id: string) => id.split("@")[1] ?? "";

/** Prompts for the given languages (default all), each with the checklist of its base prompt. */
export function langPrompts(langs: string[] = Object.keys(file.prompts)): Prompt[] {
  return langs.flatMap((l) => {
    if (!file.prompts[l]) throw new Error(`no prompts for language ${l}`);
    return file.base.map((b, i) => {
      const p = PROMPTS.find((x) => x.id === b);
      if (!p) throw new Error(`unknown base prompt ${b}`);
      return { ...p, id: idOf(b, l), prompt: file.prompts[l][i] };
    });
  });
}

export function langRows(runs: Run[]): LangRow[] {
  const by = new Map<string, Run[]>();
  for (const r of runs) by.set(langOf(r.prompt), [...(by.get(langOf(r.prompt)) ?? []), r]);
  return [...by].map(([lang, rs]) => ({ lang, runs: rs.length, passed: rs.filter((r) => r.pass).length, successRate: +(rs.filter((r) => r.pass).length / rs.length).toFixed(2), coverage: +(rs.reduce((a, r) => a + r.coverage, 0) / rs.length).toFixed(2) }));
}

/** Languages doing worse than English by more than `margin` (default 0.1) in success rate; with no English row, worse than the best. */
export function langGaps(rows: LangRow[], margin = 0.1): LangRow[] {
  const ref = rows.find((r) => r.lang === "en")?.successRate ?? Math.max(0, ...rows.map((r) => r.successRate));
  return rows.filter((r) => r.lang !== "en" && ref - r.successRate > margin).sort((a, b) => a.successRate - b.successRate);
}

export const langMarkdown = (rows: LangRow[]) => ["| language | passed | success | checklist met |", "|---|---|---|---|", ...rows.map((r) => `| ${r.lang} | ${r.passed}/${r.runs} | ${Math.round(r.successRate * 100)}% | ${Math.round(r.coverage * 100)}% |`),
  "", `Gaps (more than 10 points under English): ${langGaps(rows).map((r) => r.lang).join(", ") || "none"}`].join("\n");
