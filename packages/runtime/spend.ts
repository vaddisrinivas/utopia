// What the assistant has cost this month, on this device only: each answer's meter (tokens, cost) added up by month. Models without a known price count tokens only.
import { ls } from "@utopia/util/store";
type Month = { requests: number; input: number; output: number; cost: number; priced: number };
const KEY = "utopia:spend";
const key = (now: number) => new Date(now).toISOString().slice(0, 7);
const all = (): Record<string, Month> => { try { return JSON.parse(ls().getItem(KEY) ?? "{}") ?? {}; } catch { return {}; } };
/** Adds one answer's meter to its month (the last 12 are kept). */
export function addSpend(m: { input: number; output: number; cost?: number }, now = Date.now()) {
  const a = all(), k = key(now), x = a[k] ?? { requests: 0, input: 0, output: 0, cost: 0, priced: 0 };
  a[k] = { requests: x.requests + 1, input: x.input + m.input, output: x.output + m.output, cost: x.cost + (m.cost ?? 0), priced: x.priced + (m.cost === undefined ? 0 : 1) };
  try { ls().setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(a).sort().slice(-12)))); } catch { /* a full store only loses the total */ }
}
export const spendOf = (now = Date.now()): Month => all()[key(now)] ?? { requests: 0, input: 0, output: 0, cost: 0, priced: 0 };
/** "12 · $0.84" (requests, then the cost of those with a known price; tokens when none has one). */
export const spendText = (m: Month) => `${m.requests} · ${m.priced ? `$${m.cost.toFixed(m.cost < 0.01 ? 4 : 2)}${m.priced < m.requests ? ` (${m.priced} priced)` : ""}` : `${Math.round((m.input + m.output) / 1000)}k tokens`}`;
