import { newUuid } from "@utopia/util/id";
import { z } from "zod";
import { PERMISSIONS } from "@utopia/spec/src/format";
import { irreversible } from "@utopia/net/guard";
import { runHeadless, type Ran } from "./ran";
import { checkBudget } from "./budget";
import { checkNative, refused, workspaceDeny } from "./perms";
import { permAllowed } from "@utopia/net/egress";
import { allows, trust, verify } from "@utopia/spec/tokens";
import { gate, type UtopiaMeta } from "./package";
import type { Action, ArgType } from "./registry";
import { CORE_CAPABILITIES, type Caller as V3Caller, type Result, type Run } from "../../spec/v3/capability";
import type { Adapter, Resolve } from "../../spec/v3/storage";
import { readConfig, writeConfig } from "./appsettingsConfig";
import { agentGate } from "./safety";
import { tapped } from "./guard";
import { UserError } from "@utopia/util/say";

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
let computeReady: Promise<unknown> | undefined;
/** ADR 0065: compute.* is offered the first time something asks for it (the pool starts only then). */
const lazyCompute = (cap: string) => (cap.startsWith("compute.") && !registry.has(cap) ? (computeReady ??= import("@utopia/capabilities/compute/register").then((m) => { if (!registry.has("compute.run")) m.registerCompute(offer); })) : undefined);
export const clear = () => { registry.clear(); computeReady = undefined; };

/** Who is asking: an app (its own screen, or another app that declared the call), a workflow, the AI assistant, an outside MCP client, a run link (or voice), a guest, or a job (a schedule). A grant to one kind is no grant to another; per-app grants read as `app`. */
/** A registry arg type → a JSON Schema type (best effort; most land as strings). */
export const JSON_TYPE: Record<ArgType, string> = { text: "string", longtext: "string", number: "number", choice: "string", bool: "boolean", date: "string", image: "string", url: "string", id: "string" };
export type Caller = { kind: "app" | "flow" | "ai" | "mcp" | "link" | "guest" | "session" | "job" | "device"; id: string; workspace?: string };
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
  return (risky(action) || (["ai", "mcp", "session"].includes(kind) && tapped(action))) && !o.approved ? { ok: false, text: `${app}/${action} takes something away: say yes first.` } : { ok: true };
}
const split = (cap: string): [string, string] => { const i = cap.indexOf("."); return [cap.slice(0, i), cap.slice(i + 1)]; };
const no = (text: string): Done => ({ ok: false, text });

/** The one action engine: check the arguments, check consent for (caller, capability), run it, check what came back. */
export async function run(o: RunOpts): Promise<Done> {
  const lazy = lazyCompute(o.cap);
  if (lazy) await lazy; // only a compute.* call waits: every other call keeps its synchronous start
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
  const r = RAN.safeParse(await runHeadless(app, action, event, caller));
  return r.success ? r.data : no(`${cap} returned something that isn't a result`);
}

// ADR 0065: `execute(capability, args, caller)` is the one door: validate (zod) -> route (the handler, with consent) -> run. The data.* and file.read
// handlers talk to the storage adapter (ADR 0066) that `useStorage` installs; every other name (plugins, app actions, device.*) goes through `run` above.
let storage: Resolve | undefined, mayCross: (caller: V3Caller, app: string) => boolean = () => false;
/** Install where data lives (the storage adapter's resolver) and who may read another app's data (its declared capability). */
export const useStorage = (r: Resolve | undefined, cross: typeof mayCross = () => false) => { storage = r; mayCross = cross; };

type Core = { writes: boolean; run: (a: any, ad: Adapter) => Promise<unknown> }; // eslint-disable-line @typescript-eslint/no-explicit-any
const CORE: Record<string, Core> = {
  "data.read": { writes: false, run: async (a, ad) => (await ad.get(a.collection, a.id)) ?? null },
  "data.write": { writes: true, run: async (a, ad) => { const id = a.id ?? newUuid(); await ad.put(a.collection, { ...a.value, id }); return { id }; } },
  "data.delete": { writes: true, run: async (a, ad) => { await ad.del(a.collection, a.id); return { id: a.id }; } },
  "data.query": { writes: false, run: (a, ad) => ad.query(a.collection, { where: a.where, orderBy: a.orderBy, limit: a.limit, cursor: a.cursor }) },
  "data.aggregate": { writes: false, run: (a, ad) => ad.aggregate(a.collection, a.where, { op: a.op, field: a.field, groupBy: a.groupBy }) },
  "file.read": { writes: false, run: async (a, ad) => { if (!ad.readFile) throw new UserError("this store keeps no files"); return ad.readFile(a.ref, a.range); } },
};
const fail = (code: Extract<Result, { ok: false }>["code"], text: string, debug?: string): Result<never> => ({ ok: false, code, text, ...(debug ? { debug } : {}) });

// A package adds a handler for a built-in name (ADR 0065): `tool.call` is the tools package's (packages/native/toolUses.ts). Args are checked first; no handler, no capability.
const hooks = new Map<string, (args: never, caller: V3Caller) => Promise<unknown>>();
export const handle = <A extends keyof typeof CORE_CAPABILITIES>(cap: A, fn: (args: z.infer<(typeof CORE_CAPABILITIES)[A]>, caller: V3Caller) => Promise<unknown>) => void hooks.set(cap, fn as never);

/** config.read / config.write: the user's one config document (appsettingsConfig.ts). Any caller may read; only the person's own surfaces (settings, the assistant, jobs) write. */
function config<T>(capability: "config.read" | "config.write", args: unknown, caller: V3Caller): Result<T> {
  const p = CORE_CAPABILITIES[capability].safeParse(args);
  if (!p.success) return fail("invalid", `${capability}: ${p.error.issues[0].path.join(".") || "arguments"} ${p.error.issues[0].message}`);
  const bad = pass(caller as Caller, capability, {});
  if (bad) return fail("denied", bad);
  const a = p.data as { key?: string; value?: unknown };
  if (capability === "config.read") return { ok: true, value: readConfig(a.key) as T };
  if (caller.kind === "guest" || (caller.kind === "app" && !["settings", "system"].includes(caller.id))) return fail("denied", `${caller.id} may not change your settings.`);
  try { return { ok: true, value: writeConfig(a.key!, a.value) as T }; } catch (e) { return fail("invalid", `${a.key} isn't a valid setting.`, String(e)); }
}

export const execute: Run = (capability, args, caller) => exec(capability, args, caller, () => storage, () => mayCross);
/** `execute` over another store (D1): a running app's own data, so its record changes pass the same checks and audit as any caller's. The store is the running app's own, so the cross-app door is open. */
export const executeOn = (resolve: Resolve): Run => (capability, args, caller) => exec(capability, args, caller, () => resolve, () => () => true);
async function exec<T>(capability: string, args: unknown, caller: V3Caller, store: () => Resolve | undefined, cross: () => typeof mayCross): Promise<Result<T>> {
  const wsBad = workspaceDeny(caller, capability); // ADR 0062: people x groups x devices, before every branch below (config, handle() hooks, core, plugins, app actions)
  if (wsBad) return fail("denied", wsBad);
  const agentBad = caller.kind === "ai" || caller.kind === "job" ? agentGate(capability, `${caller.kind}:${caller.id}`, caller.kind === "job") : null; // ADR 0065: unattended rules, limits, audit trail
  if (agentBad) return fail("denied", agentBad);
  if (capability === "config.read" || capability === "config.write") return config<T>(capability, args, caller);
  const hook = hooks.get(capability), hs = CORE_CAPABILITIES[capability as keyof typeof CORE_CAPABILITIES];
  if (hook && hs) {
    const p = hs.safeParse(args), bad = p.success ? pass(caller as Caller, capability, {}) : null;
    if (!p.success) return fail("invalid", `${capability}: ${p.error.issues[0].path.join(".") || "arguments"} ${p.error.issues[0].message}`);
    if (bad) return fail("denied", bad);
    try { return (await hook(p.data as never, caller)) as Result<T>; } catch (e) { return fail("failed", "That didn't work.", String(e)); }
  }
  const core = CORE[capability], schema = CORE_CAPABILITIES[capability as keyof typeof CORE_CAPABILITIES];
  if (!core || !schema) { // an existing op: plugin, app action or native call, no change in behaviour
    const d = await run({ cap: capability, args, caller });
    return (d.ok ? { ok: true, value: d.value ?? d, text: d.text } : fail(/needs your OK|say yes|pass|administrator|permission/i.test(d.text) ? "denied" : "failed", d.text)) as Result<T>;
  }
  const p = schema.safeParse(args); // 1. validate
  if (!p.success) return fail("invalid", `${capability}: ${p.error.issues[0].path.join(".") || "arguments"} ${p.error.issues[0].message}`);
  const a = p.data as { app: string; workspace?: string; collection?: string }, bad = pass(caller as Caller, capability, {});
  if (bad) return fail("denied", bad); // 2. route: consent, then the adapter
  const storage = store(), mayCross = cross();
  if (!storage) return fail("failed", "Storage isn't ready yet.");
  if (!(caller.kind === "app" && caller.id === a.app) && !mayCross(caller, a.app) && !(caller.kind === "job" && caller.id === a.app))
    return fail("denied", `${caller.id} may not use ${a.app}'s data: it needs ${a.app}'s OK first.`);
  if (core.writes && caller.kind === "guest") return fail("denied", "A guest can look but not change anything.");
  try { // 3. run
    const value = await core.run(p.data, storage(a.workspace ?? caller.workspace ?? "default", a.app, a.collection ?? ""));
    return { ok: true, value: value as T };
  } catch (e) { return fail("failed", "That didn't work.", String(e)); }
}
