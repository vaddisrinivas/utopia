import { shortId } from "@utopia/util/id";
// The assistant that runs the app (chat.tsx): an AI SDK tool loop on this device; nothing in between. Its brain is this device's model
// first, your cloud key when needed (brain.ts). Its tools are the MCP server's (packages/ai/mcp.ts: list apps, read one, every app action),
// your MCP servers', search, edit_list, and every shell command (src/shell/commands.ts: what you can do by hand in Utopia). Each request
// sends only the tools its words find (rank, search.ts) plus a few always there; more_tools adds others mid-request. Risky steps (a
// destructive command, an action that clears or deletes, removing an item) wait for a tap; a change keeps the app's version first, so
// the chat offers Undo (library.restore). Claude keeps the system prompt and tools cached; the loop stops at budget.ts' cap.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { jsonSchema, stepCountIs, tool, ToolLoopAgent, type LanguageModel, type ToolSet } from "ai";
import { fetch as streamingFetch } from "expo/fetch";
import { netFetch } from "@utopia/net/fetch";
import { makeMcpServer, workspaceAgent } from "./mcp";
import { appOf, COMMANDS, command, commandOf, schemaOf } from "../../src/shell/commands";
import { replyIn } from "@utopia/util/say";
import { DEVICE, known, mayUse } from "./ai";
import { aiUsed } from "@utopia/net/build";
import { showData } from "@utopia/runtime/shut";
import { shutToAi } from "./ai";
import { brain, type Brain } from "./brain";
import { overBudget, stuck } from "@utopia/runtime/budget";
import { appsFor, myServers, runAs } from "@utopia/runtime/connectors";
import { library } from "@utopia/util/libraryPort";
import { explainValue, oddRows, sourceLines, sources, whatIf } from "@utopia/runtime/explain";
import { appOnScreen, hereText } from "./here";
import { extraSkillIndex, readAnySkill, withLayers } from "./layers";
import { AppRuntime } from "@utopia/runtime/runtime";
import type { JsonObject } from "@utopia/a2ui/types";
import { risky, run } from "@utopia/runtime/capabilities";
import { actions } from "@utopia/runtime/registry";
import { deviceModel } from "./deviceModel";
import { buildIndex, rank, searchIndex } from "@utopia/runtime/search";
import { PROMPT, addsText, dropAdds, leanTools, prepare } from "./freehand";
import { agentGate, audit, pointOf, type Points } from "@utopia/runtime/safety";
import { asData, DATA_RULE, tapped } from "@utopia/runtime/guard";
import { genScreen } from "./genui";
import { drop, install, offer, offerText } from "./offer";
import { LAYERS, readSkill, skillIndex } from "./skills";
import { owned, prepare as prepareData, real, startData } from "@utopia/runtime/demoData";
import { isWeb } from "@utopia/util/platform";

/** The same AI from Settings as an AI SDK model (here, not in ai.ts, so the AI SDK loads with the chat only), for the assistant's tool loop. Phones stream through expo/fetch. Null for none or the browser's own model. */
export function languageModel(key = "", model = "", url = ""): LanguageModel | null {
  const inner = netFetch("ai", { kind: "ai", ...(!isWeb() && { real: streamingFetch as unknown as typeof globalThis.fetch }) });
  const fetch: typeof inner = (u, i) => (aiUsed() ? inner(u, i) : Promise.reject(new Error("This build's AI requests for today are used up"))); // the same daily budget as ai.ts post()
  if (url === DEVICE || (!url && !key)) return null;
  if (url && !mayUse(new URL(url).host, true)) return null; // the same provider policy as ai.ts client()
  if (!url && !mayUse(known(key)[1])) return null;
  if (url) return createOpenAICompatible({ name: new URL(url).host, baseURL: url, apiKey: key || undefined, fetch })(model || "default");
  const [, name, base, fallback] = known(key);
  return name === "Claude"
    ? createAnthropic({ apiKey: key, headers: { "anthropic-dangerous-direct-browser-access": "true" }, fetch })(model || fallback)
    : createOpenAICompatible({ name, baseURL: base, apiKey: key, fetch })(model || fallback);
}

type Args = Record<string, unknown>;
/** The commands that put the catalog's copy in, and the app each names: the card is about the very file that lands. */
const GETS: Record<string, (a: Args) => string> = {
  install_app: (a) => String(a.id),
  update_app: (a) => { try { return appOf(a.app).utopia.id; } catch { return String(a.app); } },
};
/** What a change returns: the chat shows `undo` as a button. */
export type Changed = { ok: boolean; text: string; undo?: Undo | Undo[] };
export type Undo = { app: string; at: number };
export const before = (app: string): Undo => (library.keep(app, "Before the assistant changed it"), { app, at: library.history(app)[0]?.at ?? 0 });
const obj = <T>(properties: Record<string, object>, required: string[] = []) => jsonSchema<T>({ type: "object", properties, required, additionalProperties: false });

/** The app's data as its screens see it: saved data with its computed values filled in. */
const runtimeData = (id: string): JsonObject => new AppRuntime(library.get(id)!, prepareData(library.get(id)!, showData(id, "ai", library.data(id))), { save: () => undefined }, true).data;
/** An app's saved data, or what it starts with when it was never opened. */
export const dataOf = (id: string) => library.data(id) ?? (library.get(id) ? startData(library.get(id)!) : null);
/** What the assistant and outside agents may read of it: not the notes and entries the person locked. */
export const shown = (id: string) => { const d = showData(id, "ai", dataOf(id)); return d ? real(library.get(id)!, d) : null; };

export const mcp = makeMcpServer({
  apps: () => library.all().map((a) => ({ id: a.utopia.id, name: a.name, icon: a.utopia.icon })),
  actions,
  run: (app, action, args) => run({ cap: `${app}.${action}`, args, caller: { kind: "ai", id: "assistant" }, approved: true }), // a risky call was held for the person's yes (needsApproval) before it got here
  read: shown,
  keep: before,
  agent: workspaceAgent,
  allowed: (id) => !shutToAi(id), // a locked app stays out until it's opened
});

/** Change one list in an app: add an item, update one by id (only the fields given), or remove one by id. Counted, limited and in the trail like an app's action. */
export function editList({ app, list, add, update, remove }: { app: string; list: string; add?: JsonObject; update?: JsonObject; remove?: string }, points: Points = new Map()): Changed {
  if (shutToAi(app)) return { ok: false, text: `No open app ${app}` };
  const step = { cap: `${app}.edit_list`, who: "ai:assistant" };
  let no = agentGate(step.cap, step.who, false) ?? "", undo: Undo | undefined;
  if (no) return { ok: false, text: no };
  const out = library.change(app, (data) => {
    const items = Array.isArray(data[list]) ? [...(data[list] as JsonObject[])] : null;
    if (!items) return void (no = `${app} has no list ${list}`);
    if (update && !items.some((x) => x.id === update.id)) return void (no = `No item ${String(update.id)}`);
    if (remove && !items.some((x) => x.id === remove)) return void (no = `No item ${remove}`);
    undo = pointOf(app, points, before);
    if (add) items.push({ id: shortId(8), at: new Date().toISOString(), ...add });
    if (update) { const i = items.findIndex((x) => x.id === update.id); items[i] = owned({ ...items[i], ...update }, items[i]) as JsonObject; }
    if (remove) items.splice(items.findIndex((x) => x.id === remove), 1);
    return { [list]: items };
  }, () => dataOf(app)!);
  if (no || !out.ok) return { ok: false, text: no || (out as { text: string }).text };
  if (undo) audit({ ...step, ok: true, undo });
  return { ok: true, text: add ? "Added" : update ? "Updated" : "Removed", undo };
}

/** Every tool, built fresh for each turn so new apps and actions show up. */
export function tools(points: Points = new Map()): ToolSet {
  const out: ToolSet = {};
  for (const t of mcp.tools()) {
    const dot = t.name.indexOf("."), app = t.name.slice(0, dot);
    out[t.name.replace(/[^\w-]/g, "_").slice(0, 64)] = tool({
      description: t.description,
      inputSchema: jsonSchema(t.inputSchema),
      needsApproval: dot > 0 && (risky(t.name.slice(dot + 1)) || tapped(t.name)),
      execute: async (args): Promise<Changed | string> => {
        const no = agentGate(t.name, "ai:assistant", false);
        if (no) return dot > 0 ? { ok: false, text: no } : no;
        const undo = dot > 0 ? pointOf(app, points, before) : undefined;
        const r = await mcp.call(t.name, args as Record<string, unknown>);
        const text = r.content.map((c) => c.text).join("");
        if (undo && !r.isError) audit({ who: "ai:assistant", cap: t.name, ok: true, undo });
        return dot > 0 ? { ok: !r.isError, text, ...(!r.isError && { undo }) } : t.name === "read_app" || t.name === "list_apps" ? asData(text, t.name) : text; // nothing to undo when it didn't run
      },
    });
  }
  // your MCP servers' tools (Settings → Connections), once you let the assistant use that server; one that may change something waits for a tap
  for (const def of myServers()) if (appsFor(def.id).includes("assistant")) for (const [op, o] of Object.entries(def.ops)) {
    out[`${def.id}_${op}`.replace(/[^\w-]/g, "_").slice(0, 64)] = tool({
      description: `${def.name}: ${o.about ?? o.name ?? op}`,
      inputSchema: jsonSchema({ type: "object", properties: {}, ...(o.input as object) }),
      needsApproval: !o.ro,
      execute: async (args) => asData(JSON.stringify(await runAs("assistant", { key: def.id, def, own: false }, op, args as Record<string, unknown>)).slice(0, 20_000), def.name),
    });
  }
  out.search = tool({
    description: "Find items across all apps by words in them.",
    inputSchema: obj<{ q: string }>({ q: { type: "string" } }, ["q"]),
    execute: async ({ q }) => asData(JSON.stringify(searchIndex(buildIndex(library.all().filter((a) => !shutToAi(a.utopia.id))), q, 20).map((i) => ({ app: i.appId, list: i.key, id: i.id, title: i.title, fields: i.fields }))), "search"),
  });
  out.edit_list = tool({
    description: "Change one list in an app: add an item, update one by id (only the fields given), or remove one by id. read_app shows the lists and their fields.",
    inputSchema: obj<{ app: string; list: string; add?: JsonObject; update?: JsonObject; remove?: string }>({ app: { type: "string" }, list: { type: "string" }, add: { type: "object" }, update: { type: "object", description: "with its id" }, remove: { type: "string", description: "an item id" } }, ["app", "list"]),
    needsApproval: ({ remove }) => !!remove,
    execute: async (change): Promise<Changed> => editList(change, points),
  });
  const open = (app: string) => (shutToAi(app) ? null : library.get(app)!);
  out.explain_number = tool({
    description: "Explain a number in an app: the rows it counted, the rows left out, what was missing and counted as nothing, and where it comes from. read_app shows the computed paths (like /total).",
    inputSchema: obj<{ app: string; path: string }>({ app: { type: "string" }, path: { type: "string", description: "the number's path, e.g. /total" } }, ["app", "path"]),
    execute: async ({ app, path }) => { const p = open(app); return p ? asData(JSON.stringify({ ...explainValue(p, runtimeData(app), path), comesFrom: sourceLines(sources(p, path)) }), app) : `No open app ${app}`; },
  });
  out.what_if = tool({
    description: "Try a change on a copy of an app's data and say which numbers would change. Saves nothing. path is where to set the value, e.g. /items/0/amount.",
    inputSchema: obj<{ app: string; path: string; value: unknown }>({ app: { type: "string" }, path: { type: "string" }, value: {} }, ["app", "path", "value"]),
    execute: async ({ app, path, value }) => { const p = open(app); return p ? asData(JSON.stringify(whatIf(p, runtimeData(app), path, value)), app) : `No open app ${app}`; },
  });
  out.check_rows = tool({
    description: "Find rows in an app's list that look different from the rest (a number field holding text, a date in another format, a name spelled two ways, stray spaces), with the rows as examples. Reports; changes nothing.",
    inputSchema: obj<{ app: string; list: string }>({ app: { type: "string" }, list: { type: "string" } }, ["app", "list"]),
    execute: async ({ app, list }) => { const rows = open(app) && shown(app)?.[list]; return !open(app) ? `No open app ${app}` : Array.isArray(rows) ? asData(JSON.stringify(oddRows(rows as JsonObject[])), app) : `${app} has no list ${list}`; },
  });
  out.show_screen = tool({
    description: "Answer with a screen instead of text: a small form, a dashboard or a summary, as an A2UI screen file { name, description, messages } using the basic catalog. Buttons may only send events named after capabilities (e.g. notes.add); no links or functions.",
    inputSchema: obj<{ screen: JsonObject }>({ screen: { type: "object" } }, ["screen"]),
    execute: async ({ screen }) => { const r = genScreen(screen, ["*"]); return r.ok ? { ok: true, text: r.screen.name, screen: r.screen } : { ok: false, text: r.text }; },
  });
  out.make_app = tool({ // L42 (ADR 0077): one sentence -> short-form app -> checked -> the person's yes -> installed -> opened, with its demo offered there
    description: "Make a new app from a one-sentence description (tracker, ledger, log, list, planner…). It is built and checked, the person is asked, then it is installed and opened. Use it when the person asks to make, build or create an app.",
    inputSchema: obj<{ description: string }>({ description: { type: "string", description: "what the app is for, in the person's words" } }, ["description"]),
    needsApproval: ({ description }) => offer("make", description).then(() => true, () => true), // one that can't be built installs nothing: execute says why
    execute: async ({ description }): Promise<Changed> => {
      try {
        const o = install("make", description);
        (await import("expo-router")).router.push(o.route as never);
        return { ok: true, text: `Made ${o.pkg.name} and opened it. To see it work, choose "Show me" in its ⋯ menu.` };
      } catch (e) { return { ok: false, text: (e as Error).message }; }
    },
  });
  out.read_skill = tool({
    description: "Load a skill: the full operating guide for a layer (user, developer, contributor, maintainer). The index is in your instructions.",
    inputSchema: obj<{ layer: string }>({ layer: { type: "string", description: `One of ${LAYERS.join(", ")}, or the name of one of the person's own skills.` } }, ["layer"]),
    execute: async ({ layer }) => (LAYERS.includes(layer) ? undefined : readAnySkill(layer, appOnScreen())) ?? readSkill(layer),
  });
  for (const c of COMMANDS) out[c.id] = tool({
    description: `${c.title}. ${c.about}`,
    inputSchema: jsonSchema(schemaOf(c)),
    needsApproval: c.id in GETS ? (a) => offer("install", GETS[c.id](a as Args)).then(() => true, () => true) : !!c.destructive,
    execute: async (args): Promise<Changed> => command(c.id, args as Record<string, unknown>),
  });
  // making and installing from the chat go through the offer, so what was shown is what lands
  out.create_app = out.make_app;
  out.install_app = { ...out.install_app, execute: async (args: { id: string }): Promise<Changed> => {
    try { return { ok: true, text: `Installed ${install("install", String(args.id)).pkg.name}` }; } catch (e) { return { ok: false, text: (e as Error).message }; }
  } };
  out.update_app = { ...out.update_app, execute: async (args: Args): Promise<Changed> => {
    try { return { ok: true, text: `Updated ${install("install", GETS.update_app(args)).pkg.name}` }; } catch (e) { return { ok: false, text: (e as Error).message }; }
  } };
  return out;
}

const NO_CODE = " Code can't run on this phone. If asked to run code or a script, say in one sentence, in their language: I can't run code on a phone yet, but I can still read, search and change your apps and open their screens.";
/** `small`: for this device's model, whose instructions are cut short: no list of skills, and the reply language before the app list, so a cut only shortens that list. */
const instructions = (small = false) => withLayers(
  `${DATA_RULE}${isWeb() ? "" : NO_CODE}\nYou are Utopia's assistant. The person keeps their life in small apps on this device, and you run them: answer from their data, change it, and do anything they could do by hand in Utopia (install, remove or clear apps, sync, backup, settings, open screens). Use the tools; read an app before changing it; if the same tool fails twice, stop and say plainly what you are missing (a value, a permission, a connection) or that you cannot do it; if no tool fits, call more_tools with words for what you need. Be brief. Today is ${new Date().toDateString()}.
${small ? replyIn().trim() : `${skillIndex()}${extraSkillIndex(appOnScreen()) ? " " + extraSkillIndex(appOnScreen()) : ""}`}
${hereText()}
Apps: ${library.all().filter((a) => !shutToAi(a.utopia.id)).map((a) => `${a.utopia.id} (${a.name}: ${Object.keys(a.utopia.lists ?? {}).join(", ") || "no lists"})`).join("; ")}${small ? "" : replyIn()}`);

/** What a risky step asks before it runs: the action and the app it acts on, in words ("Remove an app: Habits?"). */
export function asking(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>, appName = (id: unknown) => library.get(String(id))?.name ?? String(id);
  const rest = Object.entries(i).filter(([k]) => k !== "app").map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join(", ");
  const offering = name === "make_app" || name === "create_app" ? offerText("make", String(i.description)) : name === "install_app" ? offerText("install", String(i.id)) : null;
  if (offering) return offering;
  if (name === "run" && addsText(String(i.code))) return `${addsText(String(i.code))}\n${String(i.code)}`;
  const c = commandOf(name);
  if (c) return `${c.title}${i.app ? `: ${appName(i.app)}` : ""}${rest ? ` (${rest})` : ""}${c.asks?.(i) ?? ""}?`;
  if (name === "edit_list") return `Remove an item from ${appName(i.app)}'s ${String(i.list)}?`;
  const app = library.all().find((a) => name.startsWith(`${a.utopia.id.replace(/[^\w-]/g, "_")}_`));
  if (app) return `Run ${name.slice(app.utopia.id.length + 1).replace(/_/g, " ")} in ${app.name}${rest ? ` (${rest})` : ""}?`;
  return `Allow ${name.replace(/_/g, " ")}${rest ? ` (${rest})` : ""}?`;
}

/** The person said no to a step's card: what was fetched or built for it is let go, so asking again asks afresh. */
export function refused(name: string, input: unknown) {
  const i = (input ?? {}) as Record<string, unknown>;
  if (name === "make_app" || name === "create_app") drop("make", String(i.description));
  else if (name in GETS) drop("install", GETS[name](i));
  else if (name === "run") dropAdds(String(i.code));
}

/** Whether a risky step can be taken back, for its approval card: an app change keeps its version (undo); a removal or a destructive command takes something away; an outside service's change needs its own undo. */
export function reversible(name: string): "undo" | "away" | "outside" {
  if (name === "make_app") return "undo"; // the app can be removed again
  const c = commandOf(name);
  if (c) return c.destructive ? "away" : "undo";
  if (name === "edit_list") return "away"; // only removals ask: the item is gone
  return library.all().some((a) => name.startsWith(`${a.utopia.id.replace(/[^\w-]/g, "_")}_`)) ? "undo" : "outside";
}

/** Always offered: reading apps, finding items, changing a list, opening a screen, loading a skill, and asking for more tools. */
export const CORE = ["list_apps", "read_app", "search", "edit_list", "open", "make_app", "more_tools", "read_skill"];
/** The tools one request gets: CORE plus the `max` its words find among all of them. */
export const pick = (all: ToolSet, q: string, max = 12) =>
  [...new Set([...CORE.filter((n) => all[n]), ...rank(Object.keys(all).filter((n) => !CORE.includes(n)), q, (n) => `${n.replace(/_/g, " ")} ${all[n].description ?? ""}`, max)])];

type Said = { role: string; content?: unknown; parts?: unknown };
/** A message's words: a plain string, or its text parts (UI and model messages alike). */
const textOf = (m: Said) => (typeof m.content === "string" ? m.content : ((m.parts ?? m.content ?? []) as { text?: string }[]).map((p) => p?.text ?? "").join(" "));

/** Which brain answered the last request: the chat shows it under the reply, Siri says it. */
export let lastBrain: Brain | null = null;

/**
 * The assistant for one request, or null when there's no AI. `messages` (the conversation so far) pick the tools and size the request;
 * `cloud` is this request's own opt-in to your cloud key. A device model gets fewer tools at a time: its context is small.
 * `one` (Settings → AI → One tool; not on phones, which can't run its code yet) swaps all the tools for freehand.ts' one script tool. `model` skips the routing (the eval). `points` carries the undo points of a request answered in several goes (its approvals).
 */
export function assistant(o: { messages?: Said[]; cloud?: boolean; model?: LanguageModel; one?: boolean; points?: Points } = {}) {
  const all0 = o.messages ?? [], words = all0.filter((m) => m.role === "user").map(textOf).join(" ");
  const b = o.model ? null : brain({ now: o.cloud, size: all0.map(textOf).join(" ").length });
  const model = o.model ?? (b?.where === "device" ? deviceModel(b.ai) : b && languageModel(library.key(), library.model(), library.aiUrl()));
  if (!model) return null;
  if (b) lastBrain = b;
  if (o.one ?? (isWeb() && library.lean())) return new ToolLoopAgent({ model, instructions: PROMPT + replyIn(), tools: leanTools(o.points), prepareStep: ((a: Parameters<typeof prepare>[0]) => (stuck(a.steps as never) ? { toolChoice: "none" as const } : prepare(a))) as never, stopWhen: [stepCountIs(12), ({ steps }) => overBudget(steps as never) || stuck(steps as never, 4)] });
  const all = tools(o.points), active = new Set(pick(all, words.slice(-2000), b?.where === "device" ? 4 : 12));
  all.more_tools = tool({
    description: "Find more tools by words for what you need (settings, sync, backup, apps, folders, an app's actions…); they are yours from the next step.",
    inputSchema: obj<{ q: string }>({ q: { type: "string" } }, ["q"]),
    execute: async ({ q }) => { const found = pick(all, q, 8).filter((n) => !CORE.includes(n)); found.forEach((n) => active.add(n)); return found.length ? `Now you have: ${found.join(", ")}` : "Nothing found"; },
  });
  const system = { role: "system" as const, content: b?.where === "device" ? instructions(true).slice(0, 1500) : instructions(), providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } }; // Claude caches tools + system
  return new ToolLoopAgent({
    model, instructions: system, tools: all,
    prepareStep: ({ steps }) => (stuck(steps as never) ? { activeTools: [], toolChoice: "none" as const } : { activeTools: [...active] as never }), // the same failure twice: no more tools, so the next step is words
    stopWhen: ({ steps }) => overBudget(steps as never) || stuck(steps as never, 4), // and if it still asks, stop
  });
}
