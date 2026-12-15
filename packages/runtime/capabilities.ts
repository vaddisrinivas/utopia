import { z } from "zod";
import { PERMISSIONS } from "../../packages/spec/src/format";
import { irreversible } from "../../packages/runner/guard";
import { JSON_TYPE } from "../../packages/runner/mcp";
import { type Ran, runHeadless } from "../../packages/runner/headless"; // each uses the other only inside functions
import { checkBudget } from "./budget";
import { checkNative, refused } from "./perms";
import { permAllowed } from "./policy";
import { allows, trust, verify } from "../sync/tokens";
import { gate, type UtopiaMeta } from "./package";
import type { Action } from "./registry";

// Plugin capabilities (L1, H063): a plugin (a tool pack, an extension) adds abilities only through typed, permission-checked interfaces: never generated
// or loaded JS acting on its own, never a call the host did not register. The host registers each capability once: its id, the permission it needs and a
// schema for its arguments. A plugin's manifest lists the capability ids it uses; a call is checked against the manifest AND the permission AND the
// admin policy AND the per-plugin switches. A newer manifest that lists more capabilities than the person agreed to stays off until they agree again.
// ADR 0041: `run` below is the ONE action engine. A capability is a plugin's (offered above), an app's action (`<app>.<action>`, found in the action
// registry) or a native call from an app's own screen (`device.<kind>`). Every caller (a button, a workflow, the AI, MCP, a run link, another app,
// a schedule) comes through it: args checked, consent for (caller, capability), run, output checked.
type Perm = (typeof PERMISSIONS)[number];
export type Capability<A extends z.ZodType = z.ZodType> = { id: string; perm: Perm | null; args: A; run: (args: z.infer<A>) => Promise<unknown> | unknown };
export type Manifest = { id: string; version: string; capabilities: string[] };

const registry = new Map<string, Capability>();
/** Host-side: offer a capability. Registering the same id twice is a bug, not an override. */
export function offer<A extends z.ZodType>(c: Capability<A>) {
  if (registry.has(c.id)) throw new Error(`capability ${c.id} is already offered`);
  registry.set(c.id, c as unknown as Capability);
}
export const offered = () => [...registry.keys()].sort();

const ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;
/** Why a manifest can't be used (empty: fine): its shape, and every capability must be one the host offers. */
export function manifestProblems(m: unknown): string[] {
  if (!m || typeof m !== "object") return ["a manifest is an object"];
  const { id, version, capabilities, ...rest } = m as Record<string, unknown>, out: string[] = [];
  if (typeof id !== "string" || !ID.test(id)) out.push("id: lowercase words joined by dots or dashes");
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) out.push("version: x.y.z");
  if (!Array.isArray(capabilities) || !capabilities.every((c) => typeof c === "string")) out.push("capabilities: a list of capability ids");
  else for (const c of capabilities) if (!registry.has(c)) out.push(`capabilities: the host doesn't offer ${c}`);
  for (const k of Object.keys(rest)) out.push(`${k}: not part of a manifest (a plugin carries no code or hosts of its own here)`);
  return out;
}
/** What `next` lists that the person hasn't agreed to (`agreed`): never silently widened. */
export const widens = (agreed: readonly string[], next: Manifest) => next.capabilities.filter((c) => !agreed.includes(c));

/** One plugin call: refused unless the manifest lists it and the person agreed, then `run` checks the rest. */
export async function call(m: Manifest, agreed: readonly string[], held: readonly string[], cap: string, args: unknown): Promise<unknown> {
  if (!registry.has(cap)) throw new Error(`no capability ${cap}`);
  if (!m.capabilities.includes(cap)) throw new Error(`${m.id} doesn't list ${cap}`);
  if (!agreed.includes(cap)) throw new Error(`${m.id} needs your OK to use ${cap}`);
  const r = await run({ cap, args, caller: { kind: "app", id: m.id }, held });
  if (!r.ok) throw new Error(r.text);
  return r.value;
}
export const clear = () => registry.clear();

/** Who is asking: an app (its own screen, or another app that declared the call), a workflow, the AI assistant, an outside MCP client, a run link (or voice), a guest, or a job (a schedule). A grant to one kind is no grant to another; per-app grants read as `app`. */
export type Caller = { kind: "app" | "flow" | "ai" | "mcp" | "link" | "guest" | "session" | "job" | "device"; id: string };
/** What `run` hands back: the headless result of an action, plus a plugin's or a native's value. */
export type Done = Ran & { value?: unknown };
/** `approved`: the person said yes to this call. `standing`: a workflow's standing approval for steps that can't be undone. `declared`: the caller already checked it is one the app lists as callable. `held`: the permissions a plugin holds. `meta`/`tool`/`exec`: a native call from an app's own screen (its declared permissions, exempt from call budgets, what to run). */
export type RunOpts = { cap: string; args?: unknown; caller: Caller; approved?: boolean; standing?: boolean; declared?: boolean; held?: readonly string[]; meta?: UtopiaMeta; tool?: boolean; exec?: (args: unknown) => unknown; token?: string; roots?: readonly string[]; session?: string };

/** An action whose name says it takes something away (delete, remove, clear…): every caller asks a person before it runs. */
export const risky = (action: string) => /delete|remove|clear|reset|wipe|erase/i.test(action);

const RAN = z.object({ ok: z.boolean(), text: z.string() });
/** The descriptor (capability.descriptor) of an app's action: what it takes, what it returns, what it changes. */
export const descriptorOf = (a: Action) => ({
  name: `${a.app}.${a.action}`, title: a.name, description: `${a.name} — ${a.appName}`,
  inputSchema: { type: "object", properties: Object.fromEntries(a.args.map((g) => [g.name, { type: JSON_TYPE[g.type] ?? "string" }])), additionalProperties: false },
  outputSchema: z.toJSONSchema(RAN) as Record<string, unknown>, perm: null, effects: ["write" as const],
  annotations: { readOnlyHint: false, destructiveHint: risky(a.action), idempotentHint: false, openWorldHint: false },
});

/** ADR 0047: a pass (capability token) presented by a guest, session, job or device must be good now, made for that caller, and cover this call; the refusal is kept in the audit trail. With no pass, the caller's own rules stand. `caller.id` is the holder's device key. */
export function pass(caller: Caller, cap: string, o: Pick<RunOpts, "token" | "roots" | "session">): string | null {
  if (!["guest", "session", "job", "device"].includes(caller.kind)) return null;
  if (o.token === undefined && caller.kind === "guest") { refused(caller.id, `pass:${cap}`); return "A guest needs a pass from the owner: ask to be let in."; }
  if (o.token === undefined) return null;
  const v = verify(o.token, { roots: o.roots ?? trust.roots(), aud: caller.id }), why = v.ok ? allows(v, cap, o.session) : v.text;
  if (why) refused(caller.id, `pass:${cap}`);
  return why;
}

/** May this caller run this action now? An app and a job always (gated at the screen, or by the app's own declarations); a workflow needs its standing approval for steps that can't be undone; the AI, MCP, a link and a guest need a yes for one that takes something away, and the last three may only run what the app declares callable. */
export function consent(caller: Caller, cap: string, o: Pick<RunOpts, "approved" | "standing" | "token" | "roots" | "session"> = {}, declared = true): { ok: true } | { ok: false; text: string } {
  const [app, action] = split(cap), kind = caller.kind;
  const bad = pass(caller, cap, o);
  if (bad) return { ok: false, text: bad };
  if (kind === "app" || kind === "job") return { ok: true };
  if ((kind === "link" || kind === "mcp" || kind === "guest") && !declared) return { ok: false, text: `${app} has no action ${action} an outside caller can run.` };
  if (kind === "flow") return irreversible(`${app}/${action}`) && !o.standing ? { ok: false, text: `${app}/${action} can't be undone, and this workflow isn't allowed to do it unasked: approve it in Workflows first.` } : { ok: true };
  return risky(action) && !o.approved ? { ok: false, text: `${app}/${action} takes something away: say yes first.` } : { ok: true };
}
const split = (cap: string): [string, string] => { const i = cap.indexOf("."); return [cap.slice(0, i), cap.slice(i + 1)]; };
const no = (text: string): Done => ({ ok: false, text });

/** The one action engine: check the arguments, check consent for (caller, capability), run it, check what came back. */
export async function run(o: RunOpts): Promise<Done> {
  const { cap, caller } = o, c = registry.get(cap), bad = pass(caller, cap, o); // one check for every kind of call, plugin, native or app action
  if (bad) return no(bad);
  if (c) { // a plugin's capability
    if (c.perm && !(o.held ?? []).includes(c.perm)) return no(`${cap} needs the ${c.perm} permission`);
    if (c.perm && !permAllowed(c.perm)) return no(`${cap}: your administrator turned ${c.perm} off`);
    const parsed = c.args.safeParse(o.args);
    return parsed.success ? { ok: true, text: "", value: await c.run(parsed.data) } : no(`${cap}: ${parsed.error.issues[0].path.join(".") || "arguments"} ${parsed.error.issues[0].message}`);
  }
  if (cap.startsWith("device.")) { // a native call from an app's own screen: its declared permissions and hosts, the switches in Settings, the call budget
    const kind = cap.slice(7), refused = gate(o.meta!, kind, o.args) ?? checkNative(caller.id, kind) ?? checkBudget(caller.id, kind, o.tool);
    return refused ? no(refused) : { ok: true, text: "", value: await o.exec!(o.args) };
  }
  const [app, action] = split(cap), reg = caller.kind === "mcp" || caller.kind === "ai" || (!o.declared && (caller.kind === "link" || caller.kind === "guest")) ? await import("./registry") : null, found = reg?.findAction(app, action);
  const ok = consent(caller, cap, o, !["link", "mcp", "guest"].includes(caller.kind) || !!o.declared || !!found);
  if (!ok.ok) return no(ok.text);
  let event = o.args as Record<string, unknown> | undefined;
  if (caller.kind === "mcp" || caller.kind === "ai") { // callers that send loose text: shape it into the action's typed `$event`
    if (!found) return no(`${app} has no action ${action} that can run here.`);
    event = reg!.validate(app, action, event ?? {}) ?? {};
  }
  const r = RAN.safeParse(await runHeadless(app, action, ...(event ? [event] : [])));
  return r.success ? r.data : no(`${cap} returned something that isn't a result`);
}
