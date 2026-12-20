// The run behind scripts/eval-langs.mts (it needs the app's renderer imports, so it runs under vitest, like eval:apps).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { client, type AI } from "../../packages/ai/ai";
import { mock, runOne, type Meter, type Mode, type Run } from "../../packages/ai/appEval";
import { azureAI, azureFromEnv, resolveJudge } from "../provider";
import { langMarkdown, langPrompts, langRows } from "./langs";

export type Args = { model: string; provider: string; lang?: string[]; mode: string; attempts: number; judge?: string; price?: [number, number]; out: string; dry: boolean };
const keyFor = (m: string) => process.env[/^claude/.test(m) ? "ANTHROPIC_API_KEY" : /^gemini/.test(m) ? "GEMINI_API_KEY" : "OPENAI_API_KEY"] ?? "";

export async function runLangs(o: Args): Promise<{ md: string; dir: string }> {
  const modes = (o.mode === "both" ? ["guided", "freehand"] : [o.mode]) as Mode[];
  let gen: AI, judge: AI;
  if (o.dry) ({ gen, judge } = mock({ app: JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8")), spec: {} }));
  else {
    const az = o.provider === "azure" ? azureFromEnv(process.env) : null;
    if (o.provider === "azure" && !az) throw new Error("--provider azure needs EVAL_AZURE_BASE and EVAL_AZURE_API_KEY");
    const make = (m: string) => (az ? azureAI(az, m) : client(keyFor(m), m));
    const g = make(o.model), j = make(resolveJudge(o.judge, o.model, o.provider as "auto" | "azure"));
    if (!g || !j) throw new Error(`No API key for ${o.model}`);
    gen = g; judge = j;
  }
  const meter: Meter = { inTok: 0, outTok: 0 }, runs: Run[] = [];
  for (const p of langPrompts(o.lang))
    for (const m of modes) runs.push(await runOne(gen, p, m, { attempts: o.attempts, judge, meter, price: o.price }));
  const rows = langRows(runs), md = `# Creation per language: ${o.model}\n\n${langMarkdown(rows)}\n`;
  const dir = `${o.out}/${o.model.replace(/[^\w.-]+/g, "_")}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/langs.md`, md);
  writeFileSync(`${dir}/langs.json`, JSON.stringify({ model: o.model, rows, runs }, null, 1));
  return { md, dir };
}
