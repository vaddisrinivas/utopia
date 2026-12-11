import { saveFailed } from "./storage";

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
