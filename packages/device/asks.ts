// What arrives from outside and would change what is already here: it becomes a question first, shown by the `open` system app (src/shell/sys/open.ts).
import type { JsonObject } from "@utopia/a2ui";
import { secretStays } from "@utopia/net/secrets";
import { mayMoveLocks } from "@utopia/sync/applock";
import { tryParse } from "@utopia/util/json";
import { UserError, w } from "@utopia/util/say";
import { library, SameApp } from "./device";
import { joinCode } from "./shareScope";
import { counts } from "./sharing";
import { comeOver, hasSynced, startingOver } from "./startOver";
import { isIndex } from "./workspaceShare";

/** A code waiting for a yes: a new sync code, or shares of apps this device has. */
export type Ask = { sync: { relay: string; code: string } } | { joins: SameApp[] };

/** A pairing code's relay and code. A pairing link opened in a browser arrives percent-encoded. */
function syncOf(x: string) {
  const v = [x.slice(12), x.slice(12).replace(/%22/g, '"').replace(/%20/g, " ")].map((t) => tryParse<{ relay?: unknown; code?: unknown } | null>(t, null)).find((o) => o);
  if (!v || typeof v.relay !== "string" || typeof v.code !== "string" || !v.code) throw new UserError("This sync code is damaged: make a new one on your other device");
  return { relay: v.relay, code: v.code };
}
/** A sync, share or short code: the apps it joined, and what still needs a yes (nothing has changed for that part). */
export async function followCode(kind: "sync" | "share" | "code", x: string, gone?: () => boolean): Promise<{ ids: string[]; ask?: Ask }> {
  if (kind === "sync") return { ids: [], ask: { sync: syncOf(x) } };
  const joins: SameApp[] = [];
  let ids: string[] = [];
  if (kind === "code") ids = await joinCode(x, undefined, joins, gone);
  else {
    try { ids = [(await library.join(x)).app]; } catch (e) { if (!(e instanceof SameApp)) throw e; joins.push(e); }
  }
  return { ids, ...(joins.length && { ask: { joins } }) };
}
/** Where to go after joining: the one app, the Workspaces screen for a workspace, else Home. */
export const routeTo = (ids: string[]) => (ids.length === 1 && isIndex(ids[0]) ? "/settings/workspaces" : ids.length === 1 ? `/app/${ids[0]}` : "/");

/** The yes or no itself: `ok` accepts, `other` (when there is one) keeps things apart. */
const question = (title: string, lines: string[], ok: string, other = "") => ({ title, lines: lines.map((text) => ({ text })), ok, other: other ? [{ label: other }] : [] });
export const askOf = (a: Ask) => "sync" in a
  ? question(w("Sync with this code?"), [
      w("Relay: {relay}", { relay: a.sync.relay || w("none (a folder)") }),
      w("Your apps and their data are uploaded there, and whoever made this code can read them. Go on only if it is your own code."),
      ...(library.syncConfig() ? [w("It replaces the sync code this device uses now. Write that one down first if you need it.")] : []),
      w("If you lock apps, their keys move to this code too."),
    ], w("Use this code"))
  : question(w("You already have this app"), [
      ...a.joins.map((j) => w("This link shares its own {name}. Joining keeps yours as a separate copy and puts the shared one in its place.", { name: j.title })),
    ], w("Keep mine as a copy and join"));
/** A file from another publisher that says it replaces apps you have. */
export const foldQuestion = (name: string, olds: string[]) => question(w("Move your data into {name}?", { name }), [w("{name} says it replaces {old}. It isn't from the same publisher, so nothing moves unless you say so.", { name, old: olds.map((id) => library.get(id)?.name ?? id).join(", ") })], w("Move my data"), w("Keep them separate"));
/** The yes: does it, and returns where to go; null when the device check (app locks moving to a new sync code) was refused. */
export async function agree(a: Ask): Promise<string | null> {
  if ("sync" in a) {
    const met = hasSynced(); // then comeOver asks about the app locks itself, and syncs
    if ((!met && !(await mayMoveLocks(library.ids()))) || !(await comeOver(a.sync))) return null;
    await secretStays("sync"); if (!met) void library.sync().catch(() => undefined);
    return startingOver() ? "/settings/devices" : "/settings/storage"; // the code is stored by now: a page left at once comes back paired
  }
  const ids: string[] = [];
  for (const j of a.joins) ids.push((await library.join(j.invite, undefined, "aside")).app);
  return routeTo(ids);
}
/** The data a link carries, next to what you have (`here`): counted per list, with the choices' words. */
export function dataView(data: JsonObject | undefined, here: JsonObject | undefined) {
  const mine = new Map(counts(here)), lists = counts(data), extra = Object.keys(data ?? {}).length - lists.length;
  return {
    lines: [...lists.map(([k, n]) => ({ text: `• ${k}: ${w(n === 1 ? "1 item" : "{n} items", { n })}${mine.has(k) ? " " + w("(you have {n})", { n: mine.get(k)! }) : ""}` })), ...(extra > 0 ? [{ text: `• ${w(extra === 1 ? "1 other setting" : "{n} other settings", { n: extra })}` }] : [])],
    hint: here ? w("Add keeps yours and adds what's new. Replace swaps yours for this. Ignore keeps only yours.") : w("Add starts the app with this data. Ignore opens it without."),
    add: here ? w("Add to mine") : w("Add"), replace: here ? [{}] : [],
  };
}
