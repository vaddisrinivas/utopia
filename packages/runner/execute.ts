// The one engine an action runs through for anyone but its own screen (exported by src/utopia/registry.ts): consent for this kind of
// caller first, then the headless runner with all its own gates. Buttons, workflows, the AI assistant, outside callers (links, voice, MCP),
// schedules and app-to-app calls all come here, so there is no second path with weaker rules.
import { irreversible } from "./guard";
import { type Ran, runHeadless } from "./headless";

/** An action whose name says it takes something away (delete, remove, clear…): every caller asks a person before it runs. */
export const risky = (action: string) => /delete|remove|clear|reset|wipe|erase/i.test(action);

/** Who is asking: a person's tap, a workflow, the AI assistant, an outside caller (link, voice, MCP), an app's own schedule, or another app (its `writes`). */
export type Caller = "tap" | "workflow" | "ai" | "outside" | "schedule" | "app";
/** `approved`: the person said yes to this call. `standing`: a workflow's standing approval for steps that can't be undone. */
export type Consent = { approved?: boolean; standing?: boolean; declared?: boolean }; // declared: the caller already checked it is one the app lists as callable

/** May this caller run this action now? A tap, a schedule and an app's declared call always; a workflow needs its standing approval for steps that can't be undone; the AI and outside callers need a yes for one that takes something away; an outside caller may only run what the app declares callable (`declared`). */
export function consent(caller: Caller, app: string, action: string, o: Consent = {}, declared = true): { ok: true } | { ok: false; text: string } {
  if (caller === "tap" || caller === "app" || caller === "schedule") return { ok: true }; // gated by the person at the screen, or by the app's own declarations
  if (caller === "outside" && !declared) return { ok: false, text: `${app} has no action ${action} an outside caller can run.` };
  if (caller === "workflow") return irreversible(`${app}/${action}`) && !o.standing ? { ok: false, text: `${app}/${action} can't be undone, and this workflow isn't allowed to do it unasked: approve it in Workflows first.` } : { ok: true };
  return risky(action) && !o.approved ? { ok: false, text: `${app}/${action} takes something away: say yes first.` } : { ok: true };
}

export async function execute(caller: Caller, app: string, action: string, event?: Record<string, unknown>, o: Consent = {}): Promise<Ran> {
  const declared = caller !== "outside" || o.declared || !!(await import("../../src/utopia/registry")).findAction(app, action), c = consent(caller, app, action, o, declared);
  return c.ok ? runHeadless(app, action, ...(event ? [event] : [])) : { ok: false, text: c.text };
}
