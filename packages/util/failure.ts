import { UNSURE, UserError, plain, w } from "./say";

/** The network's own failures. A bare "offline" or "timed out" may be a printer or a lock: those keep their own words. */
const NO_NET = /failed to fetch|load failed|networkerror|network request failed|fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|(you are|you're|device is|appears to be) offline|network.*(took too long|timed? ?out)|(operation|request|signal|connection) (was )?timed ?out/i;
/**
 * A failure said so the person knows what to do, in one line. The browser's and the AI SDK's own words ("Failed to fetch", "Load failed", a 401 body) say nothing
 * a person can act on, so the common causes get a plain sentence: no connection, a key the AI service refused (`ai`), a service that is busy or out of quota.
 * Anything else is its own message (Utopia's are already plain), first line only, with no web address in it.
 */
export function howToFix(e: unknown, ai = false): string {
  const said = (e instanceof Error ? e.message : String(e ?? "")).split("\n")[0].trim(), m = plain(said);
  if (NO_NET.test(m)) return said.includes(UNSURE) ? `${w("No internet connection.")} (${w(UNSURE)})` /* never "try again" for what may have been done, and paid */ : w("Can't connect. Check your internet connection and try again. Nothing was lost.");
  if (ai && /^(an error occurred\.?|no ai|no model|no brain)$/i.test(m)) return w("This needs an AI helper. Set one up in Settings › AI.");
  if (ai && /\b40[13]\b|invalid[ _-]?(api[ _-]?)?key|incorrect api key|unauthori[sz]ed|authentication/i.test(m)) return w("The AI service didn't accept your key. Check it in Settings › AI.");
  if (/\b429\b|rate.?limit|quota|too many requests|overloaded|\b529\b/i.test(m)) return ai ? w("The AI service is busy or your quota is used up. Try again in a minute, or check your plan with the provider.") : w("The server asked for a pause. Try again in a minute.");
  return (e instanceof UserError ? plain(w(e.template, e.values)) : m).replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim() || w("Something went wrong. Try again.");
}

