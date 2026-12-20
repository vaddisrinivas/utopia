// Agentic eval: an agent (claude -p or codex exec) in a sandbox holding only SKILL.md, requirements.md, (spec.schema.json) and ./validate re-makes a real app; scored like the reference eval. See eval/README.md.
//   npm run eval:agentic -- --agent claude|codex [--model haiku] [--variant 1|2] [--limit 10] [--only id,id] [--tier 7|--prompts file.json] [--concurrency 2] [--timeout 600] [--max-turns 30] [--cap 40] [--keep] [--out eval/results/agentic]
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { instruction, makeSandbox, read, target, type Variant } from "../eval/agentic/sandbox";
import { specJsonSchema } from "../packages/ai/specfirst";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";

const a = process.argv.slice(2), get = (k: string, d?: string) => { const i = a.indexOf(`--${k}`); return i < 0 ? d : a[i + 1]; };
const agent = get("agent", "claude")!, variant = Number(get("variant", "1")) as Variant, limit = Number(get("limit", "10")), conc = Number(get("concurrency", "2")), timeout = Number(get("timeout", "600")) * 1000, maxTurns = Number(get("max-turns", "30")), cap = Number(get("cap", "40")), keep = a.includes("--keep"), out = get("out", "eval/results/agentic")!;
const model = get("model", agent === "claude" ? "haiku" : undefined), only = get("only")?.split(",");
if (!["claude", "codex"].includes(agent) || ![1, 2].includes(variant)) { console.error("usage: npm run eval:agentic -- --agent claude|codex [--variant 1|2] [--limit n] [--only ids]"); process.exit(2); }
const repo = resolve(import.meta.dirname, "..");
const tier = get("tier") ?? (get("prompts") ? "file" : undefined), promptsFile = get("prompts") ?? "eval/apps/tier7.json"; // --prompts <json in the tier7 shape>: any checklist set (the AGE3 held-out one) // --tier 7: the EVAL2 prompts, scored on their checklist (no reference app exists)
const set = (tier ? (JSON.parse(readFileSync(promptsFile, "utf8")) as { prompts: { id: string; prompt: string }[] }).prompts : (JSON.parse(readFileSync("eval/reference/set.json", "utf8")) as { items: { id: string; prompt: string }[] }).items).filter((i) => !only || only.includes(i.id)).slice(0, limit);
const validateScript = `#!/bin/sh\nexec npx --prefix ${JSON.stringify(repo)} tsx ${JSON.stringify(join(repo, "eval/agentic/validate.mts"))} "$@"\n`;
const schemaFile = ["packages/spec/spec.schema.gen.json"].find((p) => existsSync(p)); // KIT1's schema when it is on master, else the one the spec-first maker uses
const schema = schemaFile ? readFileSync(schemaFile, "utf8") : JSON.stringify(specJsonSchema(), null, 1);

type Agg = { turns: number; tools: number; validates: number; costUsd?: number; inTok?: number; outTok?: number; text: string };
function parseClaude(stdout: string): Agg {
  const g: Agg = { turns: 0, tools: 0, validates: 0, text: "" };
  for (const l of stdout.split("\n")) { try { const j = JSON.parse(l);
    if (j.type === "assistant") for (const c of j.message?.content ?? []) if (c.type === "tool_use") { g.tools++; if (/\.\/validate/.test(JSON.stringify(c.input))) g.validates++; }
    if (j.type === "result") { g.turns = j.num_turns ?? 0; g.costUsd = j.total_cost_usd; g.inTok = (j.usage?.input_tokens ?? 0) + (j.usage?.cache_read_input_tokens ?? 0) + (j.usage?.cache_creation_input_tokens ?? 0); g.outTok = j.usage?.output_tokens; g.text = String(j.result ?? "").slice(0, 300); }
  } catch { /* not json */ } }
  return g;
}
function parseCodex(stdout: string): Agg {
  const g: Agg = { turns: 0, tools: 0, validates: 0, inTok: 0, outTok: 0, text: "" };
  for (const l of stdout.split("\n")) { try { const j = JSON.parse(l);
    if (j.type === "turn.completed") { g.inTok! += j.usage?.input_tokens ?? 0; g.outTok! += j.usage?.output_tokens ?? 0; }
    if (j.type === "item.completed") { const it = j.item ?? {}; if (it.type === "agent_message") { g.turns++; g.text = String(it.text ?? "").slice(0, 300); } if (it.type === "command_execution") { g.tools++; if (/\.\/validate/.test(it.command ?? "")) g.validates++; } if (it.type === "file_change") g.tools++; }
  } catch { /* not json */ } }
  return g;
}

function runAgent(dir: string): Promise<{ agg: Agg; timedOut: boolean; ms: number }> {
  const prompt = instruction(variant), t0 = Date.now();
  const [cmd, args] = agent === "claude"
    ? ["claude", ["-p", prompt, "--model", model!, "--max-turns", String(maxTurns), "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits", "--allowedTools", "Read", "Write", "Edit", "Bash(./validate:*)", "--setting-sources", "project", "--strict-mcp-config", "--disable-slash-commands"]]
    : ["codex", ["exec", "--json", "-s", "workspace-write", "-C", dir, "--skip-git-repo-check", ...(model ? ["-m", model] : []), prompt]];
  return new Promise((res) => {
    const p = spawn(cmd, args as string[], { cwd: dir, stdio: ["ignore", "pipe", "ignore"], env: agent === "claude" && process.env.CLAUDE_CONFIG_DIR ? { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY } : process.env }); let buf = "", timedOut = false;
    p.stdout.on("data", (d) => (buf += d));
    const t = setTimeout(() => { timedOut = true; p.kill("SIGKILL"); }, timeout);
    p.on("close", () => { clearTimeout(t); res({ agg: (agent === "claude" ? parseClaude : parseCodex)(buf), timedOut, ms: Date.now() - t0 }); });
  });
}

/** The harness re-checks the agent's file with the same engine plus the target score (the agent never sees the target). */
function score(file: string, id: string) {
  const o = join(mkdtempSync(join(tmpdir(), "age-")), "r.json");
  if (!existsSync(file)) return { valid: false, score: 0, problems: ["no app file written"] };
  spawnSync("npx", ["vitest", "run", "test/agentic-validate.test.tsx", "--reporter=dot"], { stdio: "ignore", env: { ...process.env, AGE_FILE: resolve(file), AGE_VARIANT: String(variant), AGE_TARGET: tier ? "" : id, AGE_PROMPT: tier ? id : "", AGE_PROMPTS: promptsFile, AGE_OUT: o } });
  return existsSync(o) ? JSON.parse(readFileSync(o, "utf8")) : { valid: false, score: 0, problems: ["checker did not run"] };
}

const rows: object[] = []; let next = 0, spent = 0;
async function worker() {
  for (;;) {
    const it = set[next++]; if (!it || spent >= cap) return;
    const dir = makeSandbox({ skill: `${read(".claude/skills/utopia-developer/SKILL.md")}\n\n${read("eval/agentic/recipes.md")}`, requirements: `# Requirements\n\n${it.prompt.replace(/^Make this app:\s*/, "")}\n`, schema, validateScript }, variant);
    const r = await runAgent(dir), s = score(join(dir, target(variant)), it.id);
    const pass = !!s.valid && s.renders !== false && s.add !== "fail" && s.edit !== "fail" && s.run !== "fail" && (tier ? (s.coverage ?? 0) >= 0.8 : (s.score ?? 0) >= 70);
    spent += r.agg.costUsd ?? 0;
    rows.push({ id: it.id, agent, model, variant, pass, score: s.score ?? 0, coverage: s.coverage, unmet: s.unmet, valid: !!s.valid, problems: s.problems?.slice(0, 3), notes: s.notes?.slice(0, 3), ...r.agg, text: undefined, final: r.agg.text, ms: r.ms, timedOut: r.timedOut });
    console.error(`${pass ? "✓" : "✗"} ${it.id} score ${s.score ?? 0} turns ${r.agg.turns} tools ${r.agg.tools} validates ${r.agg.validates} ${Math.round(r.ms / 1000)}s${r.timedOut ? " TIMEOUT" : ""}`);
    if (keep) console.error(`  kept ${dir}`); else rmSync(dir, { recursive: true, force: true });
    mkdirSync(out, { recursive: true }); writeFileSync(join(out, `${agent}-v${variant}.json`), JSON.stringify(rows, null, 1));
  }
}
await Promise.all(Array.from({ length: conc }, worker));
const n = rows.length, ok = (rows as { pass: boolean; score: number; turns: number; ms: number }[]).filter((r) => r.pass).length, mean = (f: (r: { score: number; turns: number; ms: number }) => number) => Math.round((rows as { score: number; turns: number; ms: number }[]).reduce((s, r) => s + f(r), 0) / Math.max(1, n));
console.log(`${agent} v${variant}: pass ${ok}/${n} (${Math.round((100 * ok) / Math.max(1, n))}%), mean score ${mean((r) => r.score)}, mean turns ${mean((r) => r.turns)}, mean s ${Math.round(mean((r) => r.ms) / 1000)}`);
