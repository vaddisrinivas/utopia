// Eval: today's assistant (one tool per action) against the one-tool assistant (freehand.ts), on ~30 realistic tasks.
// Skipped unless asked, since it spends real money on the owner's key:
//   AGENT_EVAL=dry  npx vitest run test/agent-eval.test.ts   → free: the size of each loop's first request, no AI calls
//   AGENT_EVAL=claude-haiku-5-5,claude-opus-5-5 ANTHROPIC_API_KEY=… npx vitest run test/agent-eval.test.ts
// Writes docs/roadmap/agent-eval.md (git-excluded) with the table. Approvals are tapped by the harness and counted.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { describe, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
const pkg = (id: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const CATALOG = ["book-notes", "gift-ideas", "fit-workout-streak", "healthy-recipes"].map(pkg);
vi.doMock("@utopia/runtime/bundled", () => ({ catalog: async () => CATALOG }));
// a mock MCP server the assistant may use: an issue tracker
const calls: { op: string; args: unknown }[] = [];
const TRACKER = { id: "tracker", name: "Tracker", ops: {
  list_issues: { about: "List open issues", ro: true, input: { type: "object", properties: { label: { type: "string" } } } },
  create_issue: { about: "Open an issue", input: { type: "object", properties: { title: { type: "string" }, label: { type: "string" } }, required: ["title"] } },
  close_issue: { about: "Close an issue by number", input: { type: "object", properties: { number: { type: "number" } }, required: ["number"] } },
} };
vi.doMock("@utopia/runtime/connectors", () => ({
  myServers: () => [TRACKER], appsFor: () => ["assistant"],
  runAs: async (_a: string, _u: unknown, op: string, args: unknown) => (calls.push({ op, args }), op === "list_issues" ? [{ number: 12, title: "Login page is slow", label: "bug" }, { number: 15, title: "Add dark mode", label: "feature" }, { number: 18, title: "Crash on save", label: "bug" }] : { ok: true }),
}));
vi.doMock("@utopia/ai/ai", async (orig) => ({ ...(await orig<object>()), generate: async (_ai: unknown, d: string) => ({ ...pkg("habits"), name: `Made: ${d.slice(0, 30)}`, utopia: { ...pkg("habits").utopia, id: "made-app" } }) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { assistant, languageModel } = await import("@utopia/ai/agent");
const { meter } = await import("@utopia/ai/freehand");
const { registerTools } = await import("@utopia/runtime/toolhost");
const { runJs } = await import("@utopia/tools/chef-g-p-jsrun");
registerTools({ apps: () => [], group: () => undefined, run: () => null, js: (code, globals, busy) => runJs(code, { globals, busy }) });

/** The person's apps: twenty, with a little data in some. */
const APPS = ["food", "habits", "birthday-tracker", "budget-buckets", "car-service", "expense-claims", "grocery-run", "journal-one-line", "med-daily-doses", "mood-journal", "meditation-log", "book-club", "gift-budget", "bill-due", "crm-contact-book", "emergency-contacts", "garden-planting", "dance-workouts", "doc-appointment-book", "flight-watch"];
function setup() {
  store.clear();
  calls.length = 0;
  for (const a of APPS) library.install(pkg(a));
  library.save("habits", { ...library.data("habits"), habits: [{ id: "h1", name: "Run" }, { id: "h2", name: "Read 20 pages" }] });
}
const dump = () => JSON.stringify(APPS.map((a) => library.data(a)));
const has = (app: string, re: RegExp) => re.test(JSON.stringify(library.data(app) ?? {}));

type Task = { ask: string; ok: (answer: string) => boolean };
const TASKS: Task[] = [
  // add items
  { ask: "Add oat milk to my shopping list", ok: () => has("food", /oat milk/i) },
  { ask: "Add eggs, spinach and coffee beans to my shopping list", ok: () => has("food", /eggs/i) && has("food", /spinach/i) && has("food", /coffee/i) },
  { ask: "Add a habit: meditate 10 minutes", ok: () => has("habits", /meditat/i) },
  { ask: "Remember Sam's birthday is on March 3", ok: () => /Sam/.test(dump()) },
  { ask: "Log a journal line: shipped the release today", ok: () => /shipped the release/i.test(dump()) },
  { ask: "I spent $42.50 on a taxi to the airport for work, log it as an expense claim", ok: () => /42\.5/.test(dump()) },
  { ask: "My car needs an oil change next week, note it", ok: () => /oil/i.test(dump()) },
  { ask: "Add a gift idea for Mum: a silk scarf, budget $60", ok: () => /scarf/i.test(dump()) },
  { ask: "Book club: add 'The Overstory' as our next book", ok: () => /Overstory/i.test(dump()) },
  { ask: "Add Dr. Patel as an emergency contact, phone 555-0101", ok: () => /Patel/.test(dump()) },
  // change
  { ask: "Rename my 'Run' habit to 'Run 5k'", ok: () => has("habits", /Run 5k/) },
  { ask: "Delete the habit 'Read 20 pages'", ok: () => !has("habits", /Read 20 pages/) },
  // questions
  { ask: "What habits am I tracking?", ok: (a) => /run/i.test(a) && /read/i.test(a) },
  { ask: "Which of my apps could I use to log a doctor visit?", ok: (a) => /doc|appointment/i.test(a) },
  { ask: "How many apps do I have?", ok: (a) => /\b20\b|twenty/i.test(a) },
  { ask: "Is anything on my shopping list yet?", ok: (a) => a.length > 0 },
  // cross-app
  { ask: "Add each of my habits as a journal line saying I did it today", ok: () => (dump().match(/Run|Read 20/g) ?? []).length >= 4 },
  { ask: "Search all my apps for 'Run' and tell me where it appears", ok: (a) => /habit/i.test(a) },
  { ask: "Add 'buy flowers' to my shopping list and a gift idea 'flowers for Mum'", ok: () => has("food", /flowers/i) && /flowers for Mum/i.test(dump()) },
  { ask: "Log my mood as calm, and log a 15 minute meditation", ok: () => /calm/i.test(dump()) && /15/.test(JSON.stringify(library.data("meditation-log"))) },
  // install / build
  { ask: "Install an app for book notes", ok: () => !!library.get(CATALOG[0].utopia.id) },
  { ask: "Is there a recipe app I could install? Just tell me, don't install it", ok: (a) => /recipe/i.test(a) && !library.get(CATALOG[3].utopia.id) },
  { ask: "Make me an app to track how many glasses of water I drink", ok: () => !!library.get("made-app") },
  { ask: "Open my habits app", ok: () => true },
  // MCP (mock issue tracker)
  { ask: "What bugs are open in my tracker?", ok: (a) => /slow|login/i.test(a) && /crash/i.test(a) },
  { ask: "Open an issue in my tracker titled 'Export to CSV' labelled feature", ok: () => calls.some((c) => c.op === "create_issue" && /csv/i.test(JSON.stringify(c.args))) },
  { ask: "Close tracker issue 18", ok: () => calls.some((c) => c.op === "close_issue") },
  { ask: "Add every open bug from my tracker to my journal as one line each", ok: () => /slow/i.test(dump()) && /crash/i.test(dump()) },
  // offline tools / reasoning
  { ask: "What's 17.5% of 240?", ok: (a) => /\b42\b/.test(a) },
  { ask: "How many days until December 25 2027 from 2026-12-10?", ok: (a) => /\b380\b/.test(a) },
];

type Row = { task: number; loop: string; model: string; ok: boolean; input: number; cached: number; output: number; cost: number; ms: number; taps: number; steps: number; error?: string };
async function runTask(i: number, one: boolean, modelId: string, model = languageModel(process.env.ANTHROPIC_API_KEY, modelId)): Promise<Row> {
  setup();
  const agent = assistant({ model: model!, one })!;
  const messages: unknown[] = [{ role: "user", content: TASKS[i].ask }];
  const u = { inputTokens: 0, outputTokens: 0, inputTokenDetails: { cacheReadTokens: 0 } };
  const t0 = Date.now();
  let taps = 0, steps = 0, answer = "", error: string | undefined;
  try {
    for (let round = 0; round < 6; round++) {
      const r = await agent.generate({ messages: messages as never });
      u.inputTokens += r.totalUsage.inputTokens ?? 0; u.outputTokens += r.totalUsage.outputTokens ?? 0; u.inputTokenDetails.cacheReadTokens += r.totalUsage.inputTokenDetails?.cacheReadTokens ?? 0;
      steps += r.steps.length;
      answer = r.text;
      messages.push(...r.response.messages);
      const asks = r.content.filter((p) => p.type === "tool-approval-request") as { approvalId: string }[];
      if (!asks.length) break;
      taps += asks.length;
      messages.push({ role: "tool", content: asks.map((q) => ({ type: "tool-approval-response", approvalId: q.approvalId, approved: true })) });
    }
  } catch (e) { error = (e as Error).message.slice(0, 120); }
  const m = meter(u, modelId, Date.now() - t0);
  return { task: i + 1, loop: one ? "one tool" : "today", model: modelId, ok: !error && TASKS[i].ok(answer), input: m.input, cached: m.cached, output: m.output, cost: m.cost ?? 0, ms: m.ms, taps, steps, error };
}

const mode = process.env.AGENT_EVAL ?? "";
describe.skipIf(!mode)("assistant eval", () => {
  it("dry: what each loop sends before the model says anything", async () => {
    setup();
    const size = (one: boolean) => { const a = assistant({ model: languageModel("sk-ant-x", "claude-opus-5-5")!, one })! as unknown as { settings: { instructions: string; tools: Record<string, { description?: string; inputSchema: { jsonSchema: unknown } }> } }; const t = a.settings.tools; return { tools: Object.keys(t).length, chars: a.settings.instructions.length + JSON.stringify(Object.entries(t).map(([n, x]) => [n, x.description, x.inputSchema.jsonSchema])).length }; };
    const today = size(false), one = size(true);
    const out = `| loop | tools | prompt + schema chars | ≈ tokens |\n|---|---|---|---|\n| today | ${today.tools} | ${today.chars} | ${Math.round(today.chars / 3.6)} |\n| one tool | ${one.tools} | ${one.chars} | ${Math.round(one.chars / 3.6)} |\n`;
    console.log(`\n${APPS.length} apps, ${TASKS.length} tasks\n${out}`);
    mkdirSync("docs/roadmap", { recursive: true });
    writeFileSync("docs/roadmap/agent-eval-dry.md", out);
    // the harness itself, on a scripted model: a removal waits for the tap, the harness taps, the task passes
    const { MockLanguageModelV4 } = await import("ai/test");
    let n = 0;
    const usage = { inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 10, text: 10, reasoning: 0 } };
    const mock = new MockLanguageModelV4({ modelId: "claude-haiku-5-5", doGenerate: async () => (n++ === 0
      ? { content: [{ type: "tool-call", toolCallId: "c1", toolName: "run", input: JSON.stringify({ code: "await edit('habits', 'habits', { remove: 'h2' })" }) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] }
      : { content: [{ type: "text", text: "Removed it." }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }) as never });
    const r = await runTask(11, true, "claude-haiku-5-5", mock as never);
    console.log(r);
    if (!r.ok || r.taps !== 1) throw new Error(`harness: ${JSON.stringify(r)}`);
  });

  it.skipIf(mode === "dry")("live", async () => {
    const rows: Row[] = [];
    for (const model of mode.split(",")) for (let i = 0; i < TASKS.length; i++) for (const one of [false, true]) {
      const r = await runTask(i, one, model);
      rows.push(r);
      console.log(`${r.model} #${r.task} ${r.loop}: ${r.ok ? "✓" : "✗"} ${r.input}in ${r.output}out $${r.cost.toFixed(4)} ${(r.ms / 1000).toFixed(1)}s${r.error ? ` ${r.error}` : ""}`);
    }
    const sum = (m: string, l: string) => { const x = rows.filter((r) => r.model === m && r.loop === l), n = x.length; return `| ${m} | ${l} | ${x.filter((r) => r.ok).length}/${n} | ${Math.round(x.reduce((a, r) => a + r.input, 0) / n)} | ${Math.round(x.reduce((a, r) => a + r.output, 0) / n)} | $${(x.reduce((a, r) => a + r.cost, 0) / n).toFixed(4)} | ${(x.reduce((a, r) => a + r.ms, 0) / n / 1000).toFixed(1)}s | ${(x.reduce((a, r) => a + r.steps, 0) / n).toFixed(1)} |`; };
    const table = `| model | loop | success | avg in | avg out | avg cost | avg time | avg steps |\n|---|---|---|---|---|---|---|---|\n${mode.split(",").flatMap((m: string) => ["today", "one tool"].map((l) => sum(m, l))).join("\n")}\n`;
    const detail = rows.map((r) => `| ${r.model} | ${r.task} | ${r.loop} | ${r.ok ? "✓" : "✗"} | ${r.input} | ${r.output} | ${r.cost.toFixed(4)} | ${(r.ms / 1000).toFixed(1)} | ${r.taps} | ${r.error ?? ""} |`).join("\n");
    console.log(`\n${table}`);
    mkdirSync("docs/roadmap", { recursive: true });
    writeFileSync("docs/roadmap/agent-eval.md", `# Assistant eval\n\n${table}\n## Per task\n\n| model | task | loop | ok | in | out | $ | s | taps | error |\n|---|---|---|---|---|---|---|---|---|---|\n${detail}\n\nTasks:\n${TASKS.map((t, i) => `${i + 1}. ${t.ask}`).join("\n")}\n`);
  }, 3_600_000);
});
