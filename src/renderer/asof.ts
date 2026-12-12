// "As of" for values fed by a connector or cache (T022): how old it is, in the person's language and without new strings.
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000]];
/** "3 minutes ago", "yesterday"…, from an ISO time or epoch ms; "" when `at` isn't a time. Under a minute: "now"-style wording from Intl. */
export function ago(at: unknown, lang: string, now = Date.now()): string {
  const t = typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return "";
  const diff = now - t, f = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  for (const [u, ms] of UNITS) if (Math.abs(diff) >= ms) return f.format(-Math.round(diff / ms), u);
  return f.format(0, "second");
}
