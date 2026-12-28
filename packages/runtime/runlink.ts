// Action links: `utopia://run/<app>/<action>?k=v` and `<web host>/run/<app>/<action>?k=v` run an app's action headless (headless.ts), the
// query as its $event. For iOS Shortcuts automations, Tasker, MacroDroid and NFC tags. Screen: src/app/run/[...run].tsx.
import { library } from "@utopia/util/libraryPort";
import { actionName, allowed, type Ran } from "./ran";
import { lockedApp } from "./soloLock";
import { mayOpen } from "@utopia/net/rules";
import { needsScreen, type UtopiaPackage } from "./package";

/**
 * One action an outside caller can run: the one list per app for links, and later Siri / Shortcuts App Intents, Android app actions and an
 * MCP server. `args` are the `$event` fields its ops read (`/$event/<name>`), all text when they come from a link. Only actions that need no
 * screen are listed; each caller still has its own switch and gates (a link: linksOn, asked).
 */
export type Callable = { app: string; appName: string; action: string; name: string; args: string[] };

/** Every callable action of the given apps (default: all installed), by app then action. */
export const callable = (pkgs: UtopiaPackage[] = library.all()): Callable[] => pkgs.flatMap((p) =>
  Object.entries(p.utopia.actions ?? {}).filter(([, ops]) => Array.isArray(ops) && !needsScreen(ops, p.utopia.actions)).map(([action, ops]) => {
    const json = JSON.stringify(ops), each = /"each"\s*:/.test(json); // inside an `each`, $event/item and $event/index are the loop's own
    const args = [...new Set([...json.matchAll(/\$event\/(\w+)/g)].map((m) => m[1]))].filter((a) => !(each && (a === "item" || a === "index")));
    return { app: p.utopia.id, appName: p.name, action, name: actionName(action), args };
  }));

/** A link to run: which app, which action, and the query as its $event. */
export type RunLink = { app: string; action: string; event: Record<string, string> };
const ID = /^[a-z0-9][a-z0-9-]*$/, ACTION = /^[A-Za-z0-9_-]+$/;
/** The route's path segments ([app, action]) and its query, as the router gives them; null unless it names exactly an app and an action. */
export function runLink(segments: string | string[] | undefined, query: Record<string, string | string[] | undefined>): RunLink | null {
  const [app, action, ...more] = typeof segments === "string" ? segments.split("/") : segments ?? [];
  if (more.length || !app || !action || !ID.test(app) || !ACTION.test(action)) return null;
  const event = Object.fromEntries(Object.entries(query).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? v[0] ?? "" : v]])));
  return { app, action, event };
}

// per-app switch "Links can run actions", off until you say so; and which actions you agreed to once
const ON = (id: string) => `utopia:runLinks:${id}`, ASKED = "utopia:runAsked";
const read = <T,>(k: string, d: T): T => {
  try {
    return (JSON.parse(globalThis.localStorage.getItem(k) ?? "null") as T) ?? d;
  } catch {
    return d;
  }
};
export const linksOn = (id: string) => read<unknown>(ON(id), false) === true;
export const setLinks = (id: string, on: boolean) => (on ? globalThis.localStorage.setItem(ON(id), "true") : globalThis.localStorage.removeItem(ON(id)));
export const asked = (app: string, action: string) => read<string[]>(ASKED, []).includes(`${app}/${action}`);
export const agree = (app: string, action: string) => void (asked(app, action) || globalThis.localStorage.setItem(ASKED, JSON.stringify([...read<string[]>(ASKED, []), `${app}/${action}`])));

/**
 * Why this link may not run now, in plain words; "ask" the first time an action is run by link (agree() after you say yes); "" when it may.
 * `framed`: the page is inside another (an Embed, or any site framing it), which never runs anything.
 */
export function refuse(l: RunLink, framed = false): string {
  const pkg = library.get(l.app), lock = lockedApp();
  if (framed) return "Links can't run actions from inside another page.";
  if (!pkg) return `No app ${l.app} here.`;
  if (lock && lock !== l.app) return "Utopia is set to one app only.";
  if (!mayOpen(l.app)) return `${pkg.name} is turned off by whoever manages this device.`;
  if (!callable([pkg]).some((c) => c.action === l.action)) return `${pkg.name} has no action ${l.action} a link can run.`;
  if (!linksOn(l.app)) return `${pkg.name} doesn't let links run its actions: switch it on in Settings → Your data.`;
  if (!allowed(pkg)) return `${pkg.name} isn't allowed yet: open it once.`;
  return asked(l.app, l.action) ? "" : "ask";
}

/** Runs it, if refuse() says it may (call agree() first when it asked). */
export const runFromLink = async (l: RunLink, framed = false): Promise<Ran> => {
  const no = refuse(l, framed);
  return no ? { ok: false, text: no === "ask" ? "Not run: say yes first." : no } : (await import("./capabilities")).run({ cap: `${l.app}.${l.action}`, args: l.event, caller: { kind: "link", id: "link" }, approved: true, declared: true }); // refuse() above did the asking and the checking
};
