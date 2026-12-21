import { saveFailed } from "@utopia/net/failed";

// Call budgets per app: a sliding window per app and kind, in memory (a reload resets it). Only `ask` also has a daily cap,
// kept as bare timestamps under one key (never prompts) so a reload can't reset it.
const MIN = 60_000, DAY = 86_400_000, DAILY = 200, KEY = "utopia:askday";
const PER_MINUTE: Record<string, number> = { notify: 10, fetch: 60, speak: 20, ask: 20 };
const hits = new Map<string, number[]>(); // "app\0kind" -> call times inside the last minute
const ls = () => globalThis.localStorage;
const day = (): Record<string, number[]> => {
  try {
    return JSON.parse(ls().getItem(KEY) ?? "") ?? {};
  } catch {
    return {};
  }
};

/** Null when the call may go ahead (and is counted); else a refusal to follow the app's name. Call after the permission check. */
export function checkBudget(id: string, kind: string, exempt = false, now = Date.now()): string | null {
  const cap = PER_MINUTE[kind];
  if (exempt || !cap) return null;
  const k = `${id}\0${kind}`, recent = (hits.get(k) ?? []).filter((t) => now - t < MIN);
  const all = kind === "ask" ? day() : {}, today = (all[id] ?? []).filter((t) => now - t < DAY);
  if (recent.length >= cap || today.length >= DAILY) return "is doing that too often";
  hits.set(k, [...recent, now]);
  if (kind === "ask") {
    all[id] = [...today, now];
    for (const a of Object.keys(all)) if (a !== id && !all[a].some((t) => now - t < DAY)) delete all[a];
    try {
      ls().setItem(KEY, JSON.stringify(all));
    } catch (e) {
      saveFailed(e);
    }
  }
  return null;
}

/** Forget in-memory windows (tests). */
export const resetBudgets = () => hits.clear();

/** The assistant's tool loop (agent.ts): at most MAX_STEPS steps, and it stops early once one request has used TOKEN_CAP tokens. */
export const MAX_STEPS = 25;
const TOKEN_CAP = 120_000;
export const overBudget = (steps: { usage: { totalTokens?: number } }[], cap = TOKEN_CAP) =>
  steps.length >= MAX_STEPS || steps.reduce((n, s) => n + (s.usage.totalTokens ?? 0), 0) >= cap;

type Part = { type: string; toolName?: string; error?: unknown; output?: unknown };
/** What went wrong in a step: each tool that threw, or answered {ok:false}, with its message. */
const failures = (s: { content?: Part[] }) => (s.content ?? []).flatMap((c) => c.type === "tool-error" || (c.type === "tool-result" && (c.output as { ok?: boolean } | undefined)?.ok === false)
  ? [`${c.toolName}\0${String(c.type === "tool-error" ? (c.error as Error)?.message ?? c.error : (c.output as { text?: string }).text).slice(0, 200)}`] : []);
/** The same tool failed the same way in each of the last `n` steps: trying again won't help (T044: say what is missing, then stop). */
export const stuck = (steps: { content?: Part[] }[], n = 2) => {
  if (steps.length < n) return false;
  const [first, ...rest] = steps.slice(-n).map(failures);
  return first.some((f) => rest.every((r) => r.includes(f)));
};
