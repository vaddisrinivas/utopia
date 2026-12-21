// Haiku regeneration of the apps no script converts (CONV3, ADR 0089). Anthropic Message Batches API, model claude-haiku-5-5, family docs prompt-cached,
// output = ONE spec JSON per app (family + variant + extras), checked by code: JSON -> spec schema/check/lint (buildSpec) -> original behaviours kept -> FAM1 device lints
// (conv-gate gateOne) -> test-app smoke on the built file. A failure goes back to the model with its error, twice at most. Never writes into apps/ or specs/.
//   tsx scripts/conv-regen.mts --apps a,b,c | --first N   [--mock] [--out DIR] [--cap USD]      (--mock = no network: replies come from the deterministic emit)
//   real runs: /Users/srinivasvaddi/.codex/skills/agent-env/scripts/run-with-agent-env.sh npx tsx scripts/conv-regen.mts ... 2>/dev/null   (key only from env, never printed)
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { appFiles, compile } from "./lib/catalog";
import { useCatalog, families, loadTemplate } from "./lib/familygen.mjs";
import { gateOne } from "./conv-gate.mjs";

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
useCatalog({ part: (id) => JSON.parse(readFileSync(`catalog/parts/${id}.json`, "utf8")), template: (f) => JSON.parse(readFileSync(`catalog/families/${f}.template.json`, "utf8")) });
export const MODEL = "claude-haiku-5-5", VERSION = "2026-10-21", API = "https://api.anthropic.com/v1/messages/batches";
/** USD per token, batch prices (platform.claude.com/docs/en/about-claude/pricing, prompts up to 100k): input 0.05, output 0.25 per MTok; cache write 1.25x, cache read 0.1x input. */
export const PRICE = { input: 0.05e-6, output: 0.25e-6, write: 0.0625e-6, read: 0.005e-6 };
export const cost = (u: J) => (u.input_tokens ?? 0) * PRICE.input + (u.output_tokens ?? 0) * PRICE.output + (u.cache_creation_input_tokens ?? 0) * PRICE.write + (u.cache_read_input_tokens ?? 0) * PRICE.read;

const arg = (k: string, d?: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const flag = (k: string) => process.argv.includes(k);

/** The cached prefix: identical for every request. Family docs + the spec shape + the rules. */
export const system = (): string => [
  "You convert one hand-written Utopia app into a family spec. Reply with ONE JSON object and nothing else (no prose, no code fence).",
  'Shape: {"spec":"1","variant":{family,id,name,icon,color,category,desc,item,items,fields:[{key,label,type,...}],seed:[{...}],kind,omit?,with?},"extras":{...}}.',
  "Rules: the app's id, lists, field types, seed rows, permissions, action names and computed paths must all stay; extras may only ADD or carry what the family does not make (actions, computed, lists, buttons, surfaces, props, data, permissions, top). Pick the family that makes most of the app; keep every original behaviour.",
  `Families: ${families().map((f) => `${f}[${loadTemplate(f).parts.join(",")}]`).join("; ")}`,
  "Types (TypeScript, exact; every key not marked ? is required, permissions is a string array, actions/computed/lists are objects, surfaces is an array of createSurface messages, buttons is an object of arrays):",
  readFileSync("packages/ai/family.ts", "utf8").split("\n").filter((l) => /^export type (Field|Variant) /.test(l) || /^\s+(family|fields|with|omit|replaces|kind): ?/.test(l)).join("\n"),
  readFileSync("packages/ai/decompile.ts", "utf8").split("\n").find((l) => l.startsWith("export type Extras ")) ?? "",
  "A spec that passed every check (reply in this shape):", readFileSync("test/fixtures/conv-regen-example.spec.json", "utf8"),
  "--- catalog/families/README.md ---", readFileSync("catalog/families/README.md", "utf8"),
].join("\n");

const compact = (o: J) => JSON.stringify(o);
export const userMsg = (orig: J, hint: J | null, err?: string): string =>
  `Original app:\n${compact(orig)}\n` + (hint ? `\nA script's best attempt (may lose behaviour or be mostly extras; improve it):\n${compact(hint)}\n` : "") + (err ? `\nYour previous reply failed the check with this error; fix it and reply with the full spec again:\n${err}\n` : "");
export const request = (id: string, orig: J, hint: J | null, err?: string) => ({ custom_id: id, params: { model: MODEL, max_tokens: 8000, output_config: { effort: "low" }, system: [{ type: "text", text: system(), cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: userMsg(orig, hint, err) }] } });

/** A reply to a spec: JSON out of the text, checked end to end. Returns the spec or the error to send back. */
export function validate(text: string, id: string, orig: J): { ok: true; spec: J } | { ok: false; error: string } {
  let spec: J; try { spec = JSON.parse(firstObject(text)); } catch (e) { return { ok: false, error: `not JSON: ${(e as Error).message}` }; }
  if (spec?.spec !== "1" || !spec.variant || spec.variant.id !== id) return { ok: false, error: `need {"spec":"1","variant":{... "id":"${id}"}, "extras":{...}}` };
  const r = gateOne(spec, orig);
  if (r.stage !== "pass") return { ok: false, error: `${r.stage}: ${r.why}` };
  const f = `${tmp}/${id}.utopia.json`; mkdirSync(tmp, { recursive: true }); writeFileSync(f, JSON.stringify(r.built));
  for (const [name, cmd] of [["test-app", "scripts/test-app.mts"], ["utopia-check", "packages/tools/bin/utopia-check.mts"]] as const) {
    const p = spawnSync("npx", ["tsx", cmd, f], { encoding: "utf8", timeout: 60_000 });
    if (p.status !== 0) return { ok: false, error: `${name}: ${(p.stdout + p.stderr).trim().slice(-300)}` };
  }
  return { ok: true, spec };
}
/** The first balanced {...} of a reply (the model may add a fence or a sentence around it). */
export function firstObject(t: string): string {
  const a = t.indexOf("{"); if (a < 0) return t;
  for (let i = a, d = 0, q = false; i < t.length; i++) { const c = t[i]; if (q) { if (c === "\\") i++; else if (c === '"') q = false; } else if (c === '"') q = true; else if (c === "{") d++; else if (c === "}" && --d === 0) return t.slice(a, i + 1); }
  return t.slice(a);
}
const tmp = process.env.TMPDIR ? `${process.env.TMPDIR}/conv-regen` : "/tmp/conv-regen";

async function call(path: string, init: RequestInit = {}) {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) throw new Error("ANTHROPIC_API_KEY is not set (run through the agent-env wrapper)");
  const r = await fetch(`${API}${path}`, { ...init, headers: { "x-api-key": key, "anthropic-version": VERSION, "content-type": "application/json" } });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200).replaceAll(key, "***")}`);
  return r;
}
/** Submits requests as one batch and waits (growing pauses) until it ends; returns custom_id -> {text, usage}. */
async function batch(reqs: J[]): Promise<Map<string, { text: string; usage: J }>> {
  const made = await (await call("", { method: "POST", body: JSON.stringify({ requests: reqs }) })).json() as J;
  console.log("batch", made.id, reqs.length, "requests");
  for (let wait = 15_000; ; wait = Math.min(wait * 1.5, 120_000)) {
    const b = await (await call(`/${made.id}`)).json() as J;
    if (b.processing_status === "ended") break;
    await new Promise((r) => setTimeout(r, wait));
  }
  const out = new Map<string, { text: string; usage: J }>();
  for (const line of (await (await call(`/${made.id}/results`)).text()).split("\n").filter(Boolean)) {
    const j = JSON.parse(line), m = j.result?.message;
    out.set(j.custom_id, { text: j.result?.type === "succeeded" ? (m.content ?? []).filter((c: J) => c.type === "text").map((c: J) => c.text).join("") : `ERROR ${j.result?.type}`, usage: m?.usage ?? {} });
  }
  return out;
}

if (process.argv[1]?.endsWith("conv-regen.mts")) {
  const out = arg("--out", ".cache/conv-regen")!, cap = Number(arg("--cap", "2")), mock = flag("--mock");
  mkdirSync(out, { recursive: true });
  const rows = JSON.parse(readFileSync("docs/roadmap/reports/CONV1-similarity.json", "utf8")).rows as J[];
  const left = rows.filter((r) => !r.existing).map((r) => r.app);
  const ids = arg("--apps") ? arg("--apps")!.split(",") : left.slice(0, Number(arg("--first", "5")));
  const files = new Map(appFiles().map((f) => [f.split("/").pop()!.replace(/\.utopia\.json$/, ""), f]));
  const hintDir = arg("--hints", ".cache/conv-emit")!, orig = new Map(ids.map((i) => [i, JSON.parse(readFileSync(files.get(i)!, "utf8"))] as const));
  const hint = (i: string) => (existsSync(`${hintDir}/${i}.spec.json`) ? JSON.parse(readFileSync(`${hintDir}/${i}.spec.json`, "utf8")) : null);
  const log: J[] = [], usage = { calls: 0, input: 0, output: 0, write: 0, read: 0, usd: 0 }, ok = new Map<string, J>(), err = new Map<string, string>();
  for (let round = 0; round <= 2; round++) {
    const todo = ids.filter((i) => !ok.has(i)); if (!todo.length) break;
    const reqs = todo.map((i) => request(i, orig.get(i), hint(i), err.get(i)));
    // mock: the reply is the script's own attempt (round 0) so the whole pipeline runs without network or money; apps without one reply junk and take the retry path
    const got = mock ? new Map(todo.map((i) => [i, { text: JSON.stringify(hint(i) ?? { junk: true }), usage: { input_tokens: 0, output_tokens: 0 } }])) : await batch(reqs);
    for (const i of todo) {
      const g = got.get(i), u = g?.usage ?? {}, r = validate(g?.text ?? "", i, orig.get(i));
      usage.calls++; usage.input += u.input_tokens ?? 0; usage.output += u.output_tokens ?? 0; usage.write += u.cache_creation_input_tokens ?? 0; usage.read += u.cache_read_input_tokens ?? 0; usage.usd += cost(u);
      log.push({ app: i, round, ok: r.ok, ...(r.ok ? {} : { error: r.error.slice(0, 200) }) });
      if (r.ok) { ok.set(i, r.spec); writeFileSync(`${out}/${i}.spec.json`, JSON.stringify(r.spec, null, 1)); } else err.set(i, r.error);
    }
    writeFileSync(`${out}/_log.json`, JSON.stringify({ model: MODEL, mock, usage, log, failed: [...err.keys()].filter((i) => !ok.has(i)) }, null, 1));
    if (usage.usd > cap) { console.error(`spend ${usage.usd.toFixed(4)} > cap ${cap}: stopped`); process.exit(2); }
  }
  console.log(JSON.stringify({ apps: ids.length, passed: ok.size, usage: { ...usage, usd: Number(usage.usd.toFixed(5)) } }));
}
