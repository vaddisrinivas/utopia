// Local-only usage (USAGE1, off by default, never sent anywhere): per-day open counts per app and the time from first launch to the first app opened.
// Nothing here touches the network; the only way out is `exportUsage()`, which the person triggers and shares by hand. Counts only: no content, no ids beyond the app id.
import { parseJson } from "@utopia/util/json";
import { utcDay } from "@utopia/util/date";
import { ls } from "@utopia/util/store";
const KEY = "utopia:usage", ON = "utopia:usage:on";
type Usage = { since: number; firstApp?: { app: string; ms: number }; days: Record<string, Record<string, number>> };
const read = (): Usage => { try { return parseJson<Usage>(ls().getItem(KEY) ?? ""); } catch { return { since: 0, days: {} }; } };
const day = (at: number) => utcDay(at);

export const usageOn = () => ls().getItem(ON) === "1";
/** Turn counting on or off. Off forgets everything kept so far. */
export function setUsage(on: boolean, now = Date.now()) {
  if (!on) { ls().removeItem(ON); ls().removeItem(KEY); return; }
  ls().setItem(ON, "1");
  if (!read().since) ls().setItem(KEY, JSON.stringify({ since: now, days: {} } satisfies Usage));
}
/** Count one open of `app`; the first one also fixes the first-app time. Returns whether it was counted (only when on). */
export function opened(app: string, now = Date.now()) {
  if (!usageOn()) return false;
  const u = read(), d = (u.days[day(now)] ??= {});
  d[app] = (d[app] ?? 0) + 1;
  u.firstApp ??= { app, ms: Math.max(0, now - u.since) };
  ls().setItem(KEY, JSON.stringify(u));
  return true;
}
/** The aggregate the person exports: days of use, opens per app, the first-app time. Empty text when off. */
export function exportUsage(): string {
  if (!usageOn()) return "";
  const u = read(), opens: Record<string, number> = {};
  for (const d of Object.values(u.days)) for (const [a, n] of Object.entries(d)) opens[a] = (opens[a] ?? 0) + n;
  return JSON.stringify({ version: 1, since: day(u.since), daysUsed: Object.keys(u.days).length, opens, firstApp: u.firstApp ?? null }, null, 2);
}
