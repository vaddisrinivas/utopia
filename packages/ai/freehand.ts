import providers from "./providers.json";
// The lean assistant (Settings → AI → "One tool", off by default), after Freehand (github.com/microsoft/freehand): a short
// prompt, one `run` tool that runs a JavaScript snippet in the tools' sandboxed interpreter over a small Utopia API, the
// model's own notes and forgetting, and a meter after every run. It discovers apps with apps()/help() instead of reading
// one schema per action. Safety stays in the host, not the model: a risky call (remove, clear, install, make, an MCP op
// that changes something) runs only in a run the person tapped Allow on, and that tap is asked whenever the code names one.
import { jsonSchema, tool, type ModelMessage, type ToolSet } from "ai";
import { router } from "expo-router";
import { generate } from "./ai";
import { isShut } from "@utopia/runtime/shut";
import { catalog } from "@utopia/runtime/bundled";
import { appsFor, myServers, runAs } from "@utopia/runtime/connectors";
import { library } from "@utopia/util/libraryPort";
import { actions, risky as destructive } from "@utopia/runtime/registry";
import { readSkill, skillIndex } from "./skills";
import { buildIndex, searchIndex } from "@utopia/runtime/search";
import { runSandboxed, runTool, toolInfo } from "@utopia/runtime/toolhost";
import { before, dataOf, editList, mcp, type Changed, type Undo } from "./agent";
import type { JsonObject } from "@utopia/a2ui/types";

export const PROMPT = `You run Utopia: the person keeps their life in small apps on this device. You have one tool, run: it executes JavaScript (top-level await works) in a sandbox with no network or device access, and returns what you console.log plus the last expression's value. Inside it:
apps(), help(app?), read(app), act(app, action, args), edit(app, list, {add|update|remove}), search(q), find(q), install(id), make(description), open(path), mcp(server, op, args), servers(), tools(q), tool(id, input), note(text), forget(), skill(layer).
${skillIndex()}
Call help() for details instead of guessing. Do several steps in one run when you can. If a run fails twice the same way, stop and say plainly what you are missing or that you cannot do it. Steps that remove, clear, install, make or change an outside service wait for the person's tap; Undo is offered for changes.
Your context is yours to manage: note() keeps a line across forget(); forget() drops this chat's earlier turns from your context from the next message on. After each run a meter line shows your context size, tokens, cost and time.
When done, reply briefly without calling a tool.`;

const HELP = `apps() → [{id, name, lists, actions}] for apps you may use (locked apps are left out).
help(app) → that app's lists with their fields and its actions with their args.
read(app) → the app's data (its lists of items).
act(app, action, args) → runs one of the app's actions; returns {ok, text}.
edit(app, list, {add: {...}} | {update: {id, ...fields}} | {remove: id}) → changes one list; returns {ok, text}.
search(q) → items across apps matching words: [{app, list, id, title, fields}].
find(q) → apps in the catalog you could install: [{id, name, description}]. install(id) installs one. make(description) builds a new app.
open(path) → shows a screen: /app/<id>, /settings/<section>, /discover, /inbox, /data, /create.
servers() → the person's MCP servers and their ops (ro: read-only). mcp(server, op, args) calls one.
tools(q) → offline tools (text, data, encode, crypto, number, time…) matching words: [{id, name, summary, in}]. tool(id, {input…}) runs one; returns its text.
note(text) keeps a line; forget() drops earlier turns at the next message (notes stay).
skill(layer) → the full guide for user, developer, contributor or maintainer.
Every call may return a promise: await it.`;

/** What the meter shows: per turn in Chat, and to the model after each run. */
export type Meter = { input: number; cached: number; output: number; cost?: number; ms: number };
/** $ per million tokens [input, cached input, output]: the ones the eval uses; others show no cost. */
const PRICES: [RegExp, number, number, number][] = providers.prices.map((p) => [new RegExp(p.match), p.input, p.cached, p.output]);
type Usage = { inputTokens?: number; outputTokens?: number; inputTokenDetails?: { cacheReadTokens?: number } };
const priced = (m: Omit<Meter, "cost">, model: string): Meter => { const p = PRICES.find(([r]) => r.test(model)); return { ...m, ...(p && { cost: ((m.input - m.cached) * p[1] + m.cached * p[2] + m.output * p[3]) / 1e6 }) }; };
export const meter = (u: Usage, model: string, ms: number) => priced({ input: u.inputTokens ?? 0, cached: u.inputTokenDetails?.cacheReadTokens ?? 0, output: u.outputTokens ?? 0, ms }, model);
const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
export const meterText = (m: Meter) => `${k(m.input)} in${m.cached ? ` (${k(m.cached)} cached)` : ""} · ${k(m.output)} out${m.cost !== undefined ? ` · $${m.cost.toFixed(m.cost < 0.01 ? 4 : 2)}` : ""} · ${(m.ms / 1000).toFixed(1)}s`;

/** The model's own memory for this chat: notes, and where its context now starts. Reset when a new chat starts. */
const mem = { notes: [] as string[], forget: false, cut: 0, head: "", context: 0, total: { input: 0, cached: 0, output: 0 }, t0: 0, model: "" };

/** A risky step the code names: then the run waits for a tap, and only a tapped run may take risky steps. */
const ops = () => myServers().filter((d) => appsFor(d.id).includes("assistant"));
export function risky(code: string) {
  if (destructive(code) || /\b(install|make)\s*\(/.test(code)) return true;
  if (!/\bmcp\s*\(/.test(code)) return false;
  return ops().some((d) => Object.entries(d.ops).some(([op, o]) => !o.ro && code.includes(op)));
}

/** The one tool. */
export function leanTools(): ToolSet {
  return {
    run: tool({
      description: "Run JavaScript in Utopia's sandbox. Call help() inside it to see the API.",
      inputSchema: jsonSchema<{ code: string }>({ type: "object", properties: { code: { type: "string" } }, required: ["code"], additionalProperties: false }),
      needsApproval: ({ code }) => risky(code),
      execute: async ({ code }): Promise<Changed> => {
        const allowed = risky(code), undos = new Map<string, Undo>();
        const keep = (app: string) => { if (!undos.has(app)) undos.set(app, before(app)); };
        const tap = (what: string) => { if (!allowed) throw new Error(`${what} needs the person's tap: write that call out literally in a run of its own so they're asked`); };
        const open = (app: string) => { if (!library.get(app) || isShut(app)) throw new Error(`No open app ${app}`); return app; };
        let pending = 0;
        const host = <A extends unknown[], R>(f: (...a: A) => R | Promise<R>) => async (...a: A) => { pending++; try { return await f(...a); } finally { pending--; } };
        const api = {
          apps: () => library.all().filter((a) => !isShut(a.utopia.id)).map((a) => ({ id: a.utopia.id, name: a.name, lists: Object.keys(dataOf(a.utopia.id) ?? {}).filter((l) => Array.isArray(dataOf(a.utopia.id)?.[l])), actions: actions(a.utopia.id).map((x) => x.action) })),
          help: (app?: string) => {
            if (!app) return HELP;
            const d = dataOf(open(app)) ?? {};
            return { lists: Object.fromEntries(Object.entries(d).filter(([, v]) => Array.isArray(v)).map(([l, v]) => [l, Object.keys((v as JsonObject[])[0] ?? {})])), actions: actions(app).map((x) => ({ action: x.action, name: x.name, args: x.args.map((g) => `${g.name}: ${g.type}`) })) };
          },
          read: (app: string) => dataOf(open(app)),
          act: host(async (app: string, action: string, args: Record<string, unknown> = {}) => {
            if (destructive(action)) tap(`${app}.${action}`);
            keep(open(app));
            const r = await mcp.call(`${app}.${action}`, args);
            return { ok: !r.isError, text: r.content.map((c) => c.text).join("") };
          }),
          edit: (app: string, list: string, change: { add?: JsonObject; update?: JsonObject; remove?: string }) => {
            if (change?.remove) tap(`Removing from ${app}`);
            const r = editList({ app, list, ...change });
            if (r.undo && !undos.has(app)) undos.set(app, r.undo as Undo);
            return { ok: r.ok, text: r.text };
          },
          search: (q: string) => searchIndex(buildIndex(), q, 20).map((i) => ({ app: i.appId, list: i.key, id: i.id, title: i.title, fields: i.fields })),
          find: host(async (q: string) => { const w = q.toLowerCase().split(/\s+/); return (await catalog()).filter((a) => w.every((x) => `${a.name} ${a.description}`.toLowerCase().includes(x))).slice(0, 10).map((a) => ({ id: a.utopia.id, name: a.name, description: a.description })); }),
          install: host(async (id: string) => { tap(`Installing ${id}`); const l = (await catalog()).find((x) => x.utopia.id === id); if (!l) return `No app ${id} in the catalog`; library.install(await library.fetchApp(l), undefined, true); return `Installed ${l.name}`; }),
          make: host(async (description: string) => { tap("Making an app"); const pkg = await generate(library.ai()!, description); library.install(pkg); return `Made ${pkg.name} (${pkg.utopia.id})`; }),
          open: (path: string) => (router.push(path as never), `Opened ${path}`),
          servers: () => ops().map((d) => ({ id: d.id, name: d.name, ops: Object.fromEntries(Object.entries(d.ops).map(([op, o]) => [op, { about: o.about ?? o.name, ro: !!o.ro, input: o.input }])) })),
          mcp: host(async (server: string, op: string, args: Record<string, unknown> = {}) => {
            const def = ops().find((d) => d.id === server), o = def?.ops[op];
            if (!def || !o) throw new Error(`No op ${op} on ${server}: see servers()`);
            if (!o.ro) tap(`${def.name} ${op}`);
            return runAs("assistant", { key: def.id, def, own: false }, op, args);
          }),
          tools: (q: string) => { const w = q.toLowerCase().split(/\s+/); return toolInfo().filter((t) => w.every((x) => `${t.id} ${t.name} ${t.summary ?? ""}`.toLowerCase().includes(x))).slice(0, 15); },
          tool: host(async (id: string, input: Record<string, unknown> = {}) => { const r = runTool(id, input, { read: () => Promise.reject(new Error("No files here")), write: () => Promise.reject(new Error("No files here")) }); if (!r) throw new Error(`No tool ${id}`); return (await r).text; }),
          skill: (layer: string) => readSkill(layer),
          note: (text: string) => (mem.notes.push(String(text)), "Noted"),
          forget: () => ((mem.forget = true), "Earlier turns leave your context at the next message; notes stay"),
        };
        const ran = runSandboxed(code, api, () => pending > 0);
        if (!ran) return { ok: false, text: "This Utopia has no sandbox (built without its tools)" };
        const r = await ran, out = [...r.output, ...(r.value !== undefined ? [r.value] : [])].join("\n");
        const text = (out.length > 6000 ? `${out.slice(0, 3000)}\n… (${out.length - 6000} chars cut) …\n${out.slice(-3000)}` : out) || "(no output)";
        const t = priced({ ...mem.total, ms: Date.now() - mem.t0 }, mem.model), mt = `[meter] context ${k(mem.context)} tokens · this turn ${meterText(t)}`;
        const undo = [...undos.values()];
        return { ok: !r.error, text: `${text}\n${mt}`, ...(undo.length && { undo: undo.length === 1 ? undo[0] : undo }) };
      },
    }),
  };
}

/** Before each step: count tokens for the meter, and apply forget() as a fresh start (the new message, led by the notes),
 *  so nothing earlier is edited in place. Thinking blocks stay valid: what's sent is always the same prefix plus new turns. */
export function prepare({ messages, steps, stepNumber, model }: { messages: ModelMessage[]; steps: { usage: Usage }[]; stepNumber: number; model: unknown }) {
  if (stepNumber === 0) {
    if (messages.length <= 1) Object.assign(mem, { notes: [], forget: false, cut: 0, head: "", total: { input: 0, cached: 0, output: 0 } }); // a new chat
    mem.t0 = Date.now();
    mem.model = String((model as { modelId?: string })?.modelId ?? "");
    if (mem.forget) {
      mem.forget = false;
      mem.cut = messages.length - 1;
      mem.head = mem.notes.length ? `(Your notes so far: ${mem.notes.join(" | ")})\n\n` : "";
    }
  }
  const last = steps.at(-1)?.usage;
  if (last) {
    mem.context = last.inputTokens ?? 0;
    mem.total.input += last.inputTokens ?? 0; mem.total.cached += last.inputTokenDetails?.cacheReadTokens ?? 0; mem.total.output += last.outputTokens ?? 0;
  }
  if (!mem.cut || stepNumber > 0) return {};
  const [first, ...rest] = messages.slice(mem.cut);
  const lead = mem.head && first?.role === "user" ? { ...first, content: typeof first.content === "string" ? mem.head + first.content : [{ type: "text" as const, text: mem.head }, ...first.content] } : first;
  return { messages: [lead, ...rest] as ModelMessage[] };
}
