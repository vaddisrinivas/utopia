// The assistant that runs the app (chat.tsx): the AI from Settings in an AI SDK tool loop, on this device; nothing in between.
// Its tools are the MCP server's (runner/mcp.ts: list apps, read one, every app action) plus a few for lists, apps and screens.
// Risky steps (removing, installing, making an app, an action that clears or deletes) wait for a tap; a change keeps the app's
// version first, so the chat offers Undo (library.restore).
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { jsonSchema, stepCountIs, tool, ToolLoopAgent, type LanguageModel, type ToolSet } from "ai";
import { fetch as streamingFetch } from "expo/fetch";
import { router } from "expo-router";
import { Platform } from "react-native";
import { makeMcpServer } from "../../runner/mcp";
import { SECTION_META } from "../shell/settings/catalog";
import { DEVICE, generate, known } from "./ai";
import { isShut } from "./applock";
import { catalog } from "./bundled";
import { appsFor, myServers, runAs } from "./connectors";
import { library } from "./device";
import { initialData } from "./package";
import { runHeadless } from "./headless";
import type { JsonObject } from "../a2ui/types";
import { actions, validate } from "./registry";
import { buildIndex, searchIndex } from "./search";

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
export type Changed = { ok: boolean; text: string; undo?: { app: string; at: number } };
const RISKY = /delete|remove|clear|reset|wipe|erase/i;
const before = (app: string): Changed["undo"] => (library.keep(app, "Before the assistant changed it"), { app, at: library.history(app)[0]?.at ?? 0 });
const obj = <T>(properties: Record<string, object>, required: string[] = []) => jsonSchema<T>({ type: "object", properties, required, additionalProperties: false });

/** An app's saved data, or what it starts with when it was never opened. */
const dataOf = (id: string) => library.data(id) ?? (library.get(id) ? initialData(library.get(id)!) : null);

const mcp = makeMcpServer({
  apps: () => library.all().map((a) => ({ id: a.utopia.id, name: a.name, icon: a.utopia.icon })),
  actions,
  validate,
  run: runHeadless,
  read: dataOf,
  allowed: (id) => !!library.get(id) && !isShut(id), // a locked app stays out until it's opened
});

/** Every tool, built fresh for each turn so new apps and actions show up. */
export function tools(): ToolSet {
  const out: ToolSet = {};
  for (const t of mcp.tools()) {
    const dot = t.name.indexOf("."), app = t.name.slice(0, dot);
    out[t.name.replace(/[^\w-]/g, "_").slice(0, 64)] = tool({
      description: t.description,
      inputSchema: jsonSchema(t.inputSchema),
      needsApproval: dot > 0 && RISKY.test(t.name),
      execute: async (args): Promise<Changed | string> => {
        const undo = dot > 0 ? before(app) : undefined;
        const r = (await mcp.rpc({ method: "tools/call", params: { name: t.name, arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } };
        const text = r.result.content.map((c) => c.text).join("");
        return dot > 0 ? { ok: !r.result.isError, text, ...(!r.result.isError && { undo }) } : text; // nothing to undo when it didn't run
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
    execute: async ({ app, list, add, update, remove }): Promise<Changed> => {
      if (!library.get(app) || isShut(app)) return { ok: false, text: `No open app ${app}` };
      const data = { ...dataOf(app) }, items = Array.isArray(data[list]) ? [...(data[list] as JsonObject[])] : null;
      if (!items) return { ok: false, text: `${app} has no list ${list}` };
      const undo = before(app);
      if (add) items.push({ id: Math.random().toString(36).slice(2, 10), at: Date.now(), ...add });
      if (update) { const i = items.findIndex((x) => x.id === update.id); if (i < 0) return { ok: false, text: `No item ${String(update.id)}` }; items[i] = { ...items[i], ...update }; }
      if (remove) items.splice(items.findIndex((x) => x.id === remove) >>> 0, 1);
      library.save(app, { ...data, [list]: items });
      return { ok: true, text: add ? "Added" : update ? "Updated" : "Removed", undo };
    },
  });
  out.install_app = tool({
    description: "Install an app from the catalog by its id (find ids with find_apps).",
    inputSchema: obj<{ id: string }>({ id: { type: "string" } }, ["id"]),
    needsApproval: true,
    execute: async ({ id }) => {
      const l = (await catalog()).find((x) => x.utopia.id === id);
      if (!l) return `No app ${id} in the catalog`;
      library.install(await library.fetchApp(l));
      return `Installed ${l.name}`;
    },
  });
  out.find_apps = tool({
    description: "Search the app catalog (apps you can install) by words.",
    inputSchema: obj<{ q: string }>({ q: { type: "string" } }, ["q"]),
    execute: async ({ q }) => {
      const w = q.toLowerCase().split(/\s+/);
      return (await catalog()).filter((a) => w.every((x) => `${a.name} ${a.description}`.toLowerCase().includes(x))).slice(0, 10).map((a) => ({ id: a.utopia.id, name: a.name, description: a.description }));
    },
  });
  out.create_app = tool({
    description: "Make a new app from a description, and install it.",
    inputSchema: obj<{ description: string }>({ description: { type: "string" } }, ["description"]),
    needsApproval: true,
    execute: async ({ description }) => {
      const pkg = await generate(library.ai()!, description);
      library.install(pkg);
      return `Made ${pkg.name} (${pkg.utopia.id})`;
    },
  });
  out.open = tool({
    description: `Show a screen: /app/<id>, /settings/<section>, /discover, /inbox, /data, /create. Settings sections: ${SECTION_META.map((m) => `${m.id} (${m.summary})`).join("; ")}. For keys, accounts, folders and locks, open the page so the person does it there.`,
    inputSchema: obj<{ path: string }>({ path: { type: "string" } }, ["path"]),
    execute: async ({ path }) => (router.push(path as never), `Opened ${path}`),
  });
  return out;
}

const instructions = () =>
  `You are Utopia's assistant. The person keeps their life in small apps on this device, and you run them: answer from their data, change it, install or make apps, and open screens. Use the tools; read an app before changing it. Be brief. Today is ${new Date().toDateString()}.
Apps: ${library.all().filter((a) => !isShut(a.utopia.id)).map((a) => `${a.utopia.id} (${a.name}: ${Object.keys(a.utopia.lists ?? {}).join(", ") || "no lists"})`).join("; ")}`;

/** The assistant, or null when no AI is set (or it's the browser's own model, which can't use tools yet). */
export function assistant() {
  const model = languageModel(library.key(), library.model(), library.aiUrl());
  return model && new ToolLoopAgent({ model, instructions: instructions(), tools: tools(), stopWhen: stepCountIs(8) });
}
