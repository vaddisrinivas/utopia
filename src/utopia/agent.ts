// The assistant that runs the app (chat.tsx): an AI SDK tool loop on this device; nothing in between. Its brain is this device's model
// first, your cloud key when needed (brain.ts). Its tools are the MCP server's (packages/runner/mcp.ts: list apps, read one, every app action),
// your MCP servers', search, edit_list, and every shell command (src/shell/commands.ts: what you can do by hand in Utopia). Each request
// sends only the tools its words find (rank, search.ts) plus a few always there; more_tools adds others mid-request. Risky steps (a
// destructive command, an action that clears or deletes, removing an item) wait for a tap; a change keeps the app's version first, so
// the chat offers Undo (library.restore). Claude keeps the system prompt and tools cached; the loop stops at budget.ts' cap.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { jsonSchema, stepCountIs, tool, ToolLoopAgent, type LanguageModel, type ToolSet } from "ai";
import { fetch as streamingFetch } from "expo/fetch";
import { Platform } from "react-native";
import { makeMcpServer } from "../../packages/runner/mcp";
import { COMMANDS, command, commandOf, schemaOf } from "../shell/commands";
import { replyIn } from "../shell/strings";
import { DEVICE, known } from "./ai";
import { isShut } from "./applock";
import { brain, type Brain } from "./brain";
import { overBudget } from "./budget";
import { appsFor, myServers, runAs } from "./connectors";
import { library } from "./device";
import { initialData } from "./package";
import { runHeadless } from "../../packages/runner/headless";
import type { JsonObject } from "../a2ui/types";
import { actions, risky, validate } from "./registry";
import { deviceModel } from "./deviceModel";
import { buildIndex, rank, searchIndex } from "./search";
import { PROMPT, leanTools, prepare } from "./freehand";
import { LAYERS, readSkill, skillIndex } from "./skills";

/** The same AI from Settings as an AI SDK model (here, not in ai.ts, so the AI SDK loads with the chat only), for the assistant's tool loop. Phones stream through expo/fetch. Null for none or the browser's own model. */
export function languageModel(key = "", model = "", url = ""): LanguageModel | null {
  const fetch = Platform.OS === "web" ? undefined : (streamingFetch as unknown as typeof globalThis.fetch);
  if (url === DEVICE || (!url && !key)) return null;
  if (url) return createOpenAICompatible({ name: new URL(url).host, baseURL: url, apiKey: key || undefined, fetch })(model || "default");
  const [, name, base, fallback] = known(key);
  return name === "Claude"
    ? createAnthropic({ apiKey: key, headers: { "anthropic-dangerous-direct-browser-access": "true" }, fetch })(model || fallback)
    : createOpenAICompatible({ name, baseURL: base, apiKey: key, fetch })(model || fallback);
}

/** What a change returns: the chat shows `undo` as a button. */
export type Changed = { ok: boolean; text: string; undo?: Undo | Undo[] };
export type Undo = { app: string; at: number };
export const before = (app: string): Undo => (library.keep(app, "Before the assistant changed it"), { app, at: library.history(app)[0]?.at ?? 0 });
const obj = <T>(properties: Record<string, object>, required: string[] = []) => jsonSchema<T>({ type: "object", properties, required, additionalProperties: false });

/** An app's saved data, or what it starts with when it was never opened. */
export const dataOf = (id: string) => library.data(id) ?? (library.get(id) ? initialData(library.get(id)!) : null);

export const mcp = makeMcpServer({
  apps: () => library.all().map((a) => ({ id: a.utopia.id, name: a.name, icon: a.utopia.icon })),
  actions,
  validate,
  run: runHeadless,
  read: dataOf,
  allowed: (id) => !!library.get(id) && !isShut(id), // a locked app stays out until it's opened
});

/** Change one list in an app: add an item, update one by id (only the fields given), or remove one by id. */
export function editList({ app, list, add, update, remove }: { app: string; list: string; add?: JsonObject; update?: JsonObject; remove?: string }): Changed {
  if (!library.get(app) || isShut(app)) return { ok: false, text: `No open app ${app}` };
  const data = { ...dataOf(app) }, items = Array.isArray(data[list]) ? [...(data[list] as JsonObject[])] : null;
  if (!items) return { ok: false, text: `${app} has no list ${list}` };
  if (update && !items.some((x) => x.id === update.id)) return { ok: false, text: `No item ${String(update.id)}` };
  const undo = before(app);
  if (add) items.push({ id: Math.random().toString(36).slice(2, 10), at: Date.now(), ...add });
  if (update) { const i = items.findIndex((x) => x.id === update.id); items[i] = { ...items[i], ...update }; }
  if (remove) items.splice(items.findIndex((x) => x.id === remove) >>> 0, 1);
  library.save(app, { ...data, [list]: items });
  return { ok: true, text: add ? "Added" : update ? "Updated" : "Removed", undo };
}

/** Every tool, built fresh for each turn so new apps and actions show up. */
export function tools(): ToolSet {
  const out: ToolSet = {};
  for (const t of mcp.tools()) {
    const dot = t.name.indexOf("."), app = t.name.slice(0, dot);
    out[t.name.replace(/[^\w-]/g, "_").slice(0, 64)] = tool({
      description: t.description,
      inputSchema: jsonSchema(t.inputSchema),
      needsApproval: dot > 0 && risky(t.name.slice(dot + 1)),
      execute: async (args): Promise<Changed | string> => {
        const undo = dot > 0 ? before(app) : undefined;
        const r = await mcp.call(t.name, args as Record<string, unknown>);
        const text = r.content.map((c) => c.text).join("");
        return dot > 0 ? { ok: !r.isError, text, ...(!r.isError && { undo }) } : text; // nothing to undo when it didn't run
      },
    });
  }
  // your MCP servers' tools (Settings → Connections), once you let the assistant use that server; one that may change something waits for a tap
  for (const def of myServers()) if (appsFor(def.id).includes("assistant")) for (const [op, o] of Object.entries(def.ops)) {
    out[`${def.id}_${op}`.replace(/[^\w-]/g, "_").slice(0, 64)] = tool({
      description: `${def.name}: ${o.about ?? o.name ?? op}`,
      inputSchema: jsonSchema({ type: "object", properties: {}, ...(o.input as object) }),
      needsApproval: !o.ro,
      execute: async (args) => JSON.stringify(await runAs("assistant", { key: def.id, def, own: false }, op, args as Record<string, unknown>)).slice(0, 20_000),
    });
  }
  out.search = tool({
    description: "Find items across all apps by words in them.",
    inputSchema: obj<{ q: string }>({ q: { type: "string" } }, ["q"]),
    execute: async ({ q }) => searchIndex(buildIndex(), q, 20).map((i) => ({ app: i.appId, list: i.key, id: i.id, title: i.title, fields: i.fields })),
  });
  out.edit_list = tool({
    description: "Change one list in an app: add an item, update one by id (only the fields given), or remove one by id. read_app shows the lists and their fields.",
    inputSchema: obj<{ app: string; list: string; add?: JsonObject; update?: JsonObject; remove?: string }>({ app: { type: "string" }, list: { type: "string" }, add: { type: "object" }, update: { type: "object", description: "with its id" }, remove: { type: "string", description: "an item id" } }, ["app", "list"]),
    needsApproval: ({ remove }) => !!remove,
    execute: async (change): Promise<Changed> => editList(change),
  });
  out.read_skill = tool({
    description: "Load a skill: the full operating guide for a layer (user, developer, contributor, maintainer). The index is in your instructions.",
    inputSchema: obj<{ layer: string }>({ layer: { type: "string", enum: LAYERS } }, ["layer"]),
    execute: async ({ layer }) => readSkill(layer),
  });
  for (const c of COMMANDS) out[c.id] = tool({
    description: `${c.title}. ${c.about}`,
    inputSchema: jsonSchema(schemaOf(c)),
    needsApproval: !!c.destructive,
    execute: async (args): Promise<Changed> => command(c.id, args as Record<string, unknown>),
  });
  return out;
}

const instructions = () =>
  `You are Utopia's assistant. The person keeps their life in small apps on this device, and you run them: answer from their data, change it, and do anything they could do by hand in Utopia (install, remove or clear apps, sync, backup, settings, open screens). Use the tools; read an app before changing it; if no tool fits, call more_tools with words for what you need. Be brief. Today is ${new Date().toDateString()}.
${skillIndex()}
Apps: ${library.all().filter((a) => !isShut(a.utopia.id)).map((a) => `${a.utopia.id} (${a.name}: ${Object.keys(a.utopia.lists ?? {}).join(", ") || "no lists"})`).join("; ")}${replyIn()}`;

/** What a risky step asks before it runs: the action and the app it acts on, in words ("Remove an app: Habits?"). */
export function asking(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>, appName = (id: unknown) => library.get(String(id))?.name ?? String(id);
  const rest = Object.entries(i).filter(([k]) => k !== "app").map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join(", ");
  const c = commandOf(name);
  if (c) return `${c.title}${i.app ? `: ${appName(i.app)}` : ""}${rest ? ` (${rest})` : ""}?`;
  if (name === "edit_list") return `Remove an item from ${appName(i.app)}'s ${String(i.list)}?`;
  const app = library.all().find((a) => name.startsWith(`${a.utopia.id.replace(/[^\w-]/g, "_")}_`));
  if (app) return `Run ${name.slice(app.utopia.id.length + 1).replace(/_/g, " ")} in ${app.name}${rest ? ` (${rest})` : ""}?`;
  return `Allow ${name.replace(/_/g, " ")}${rest ? ` (${rest})` : ""}?`;
}

/** Always offered: reading apps, finding items, changing a list, opening a screen, loading a skill, and asking for more tools. */
export const CORE = ["list_apps", "read_app", "search", "edit_list", "open", "more_tools", "read_skill"];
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
 * `one` (Settings → AI → One tool) swaps all the tools for freehand.ts' one script tool. `model` skips the routing (the eval).
 */
export function assistant(o: { messages?: Said[]; cloud?: boolean; model?: LanguageModel; one?: boolean } = {}) {
  const all0 = o.messages ?? [], words = all0.filter((m) => m.role === "user").map(textOf).join(" ");
  const b = o.model ? null : brain({ now: o.cloud, size: all0.map(textOf).join(" ").length });
  const model = o.model ?? (b?.where === "device" ? deviceModel(b.ai) : b && languageModel(library.key(), library.model(), library.aiUrl()));
  if (!model) return null;
  if (b) lastBrain = b;
  if (o.one ?? library.lean()) return new ToolLoopAgent({ model, instructions: PROMPT + replyIn(), tools: leanTools(), prepareStep: prepare as never, stopWhen: [stepCountIs(12), ({ steps }) => overBudget(steps as never)] });
  const all = tools(), active = new Set(pick(all, words.slice(-2000), b?.where === "device" ? 4 : 12));
  all.more_tools = tool({
    description: "Find more tools by words for what you need (settings, sync, backup, apps, folders, an app's actions…); they are yours from the next step.",
    inputSchema: obj<{ q: string }>({ q: { type: "string" } }, ["q"]),
    execute: async ({ q }) => { const found = pick(all, q, 8).filter((n) => !CORE.includes(n)); found.forEach((n) => active.add(n)); return found.length ? `Now you have: ${found.join(", ")}` : "Nothing found"; },
  });
  const system = { role: "system" as const, content: b?.where === "device" ? instructions().slice(0, 1500) : instructions(), providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } }; // Claude caches tools + system
  return new ToolLoopAgent({
    model, instructions: system, tools: all,
    prepareStep: () => ({ activeTools: [...active] as never }),
    stopWhen: ({ steps }) => overBudget(steps as never),
  });
}
