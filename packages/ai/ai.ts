import { withLayers } from "./layers";
import { mayShow, setAiCheck } from "@utopia/runtime/shut";
import { workOf } from "@utopia/net/manage";
import { library } from "@utopia/util/libraryPort";
import { utcDay } from "@utopia/util/date";
import { aiUsed, has } from "@utopia/net/build";
import { trimTargets } from "@utopia/runtime/targets";
import { labelChanges, protectedChanges } from "@utopia/runtime/about";
import { editNotes } from "./selfcheck";
import { aiAllowed, aiOff, permAllowed } from "@utopia/net/egress";
import { check, lint, upgrade, type UtopiaPackage } from "@utopia/runtime/package";
import { UserError } from "@utopia/util/say";
import { autofix } from "./autofix";
import type { Spec } from "./specfirst";
import { feedback } from "./feedback";
import { extractJson, repairPrompt, userPrompt } from "./extract";
import { UNSURE, cutOff, netFetch, unsent, unsure, writing } from "@utopia/net/fetch";
import { webllmReply, webllmStatus } from "./webllm";
const fetch = netFetch("ai", { kind: "ai" });

import providers from "./providers.json";
export const MODEL = providers.model;
/** The `url` that means the browser's own model (Chrome's Gemini Nano today): no key, nothing leaves the device. */
export const DEVICE = "device";
/** Known keys, picked by prefix when no server address is set: [prefix, name, base URL, default model]. Data: providers.json. */
const KNOWN = providers.known.map((k) => [k.prefix, k.name, k.url, k.model] as const);
export const known = (key: string) => KNOWN.find(([p]) => key.startsWith(p))!;

type Msg = { role: "user" | "assistant"; content: string };
type Effort = "low" | "medium" | "high";
/** A model to talk to. `small` ones (on the device) build apps only the guided way. `schema` holds the reply to a JSON Schema. Scripts and tests make their own. */
export type AI = { name: string; small?: boolean; reply: (messages: Msg[], effort: Effort, system?: string, schema?: object, /** sampling temperature; omitted = the provider's default */ temperature?: number) => Promise<string> };

/** One request. It is sent again (three times in all) only when it surely did not run: never left, or turned away as too many (429, 529). Else the error says it may have run, and may have cost. */
async function post(url: string, headers: Record<string, string>, body: object, tries = 3): Promise<Record<string, any>> {
  if (tries === 3 && !aiUsed()) throw new Error("This build's AI requests for today are used up");
  const off = cutOff(url), res = await writing(fetch, "POST")(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }).catch((e) => {
    if (!unsent(e)) throw off || (e as Error).name === "AbortError" ? e : new Error(unsure((e as Error).message));
    if (tries > 1) return null;
    throw e;
  });
  const json = res ? await res.json().catch((e) => { if (res.ok && !(e instanceof SyntaxError)) throw new Error(unsure((e as Error).message)); return {}; }) : {};
  const broke = /credit|quota|billing|prepay/i.test(JSON.stringify(json)); // out of money: waiting won't help
  if ((!res || res.status === 429 || res.status === 529) && !broke && tries > 1) return new Promise((r) => setTimeout(r, 2000)).then(() => post(url, headers, body, tries - 1));
  if (!res) throw new Error("Network error");
  const err = (Array.isArray(json) ? json[0] : json).error; // OpenRouter puts the provider's own reason in metadata.raw
  if (!res.ok) throw new Error(`${err?.metadata?.raw ?? err?.message ?? `${new URL(url).host} said ${res.status}`}${res.status >= 500 && res.status !== 529 ? `: ${UNSURE}` : ""}`);
  return json;
}

/** Any OpenAI-style server: OpenRouter, LiteLLM, Ollama, LM Studio, OpenAI, Gemini. */
const compat = (base: string, key: string, model: string, name: string): AI => ({
  name: `${name} · ${model}`,
  reply: async (messages, effort, system, schema, temperature) => {
    const json = await post(`${base.replace(/\/$/, "")}/chat/completions`, key ? { authorization: `Bearer ${key}` } : {}, {
      model, reasoning_effort: effort, ...(temperature !== undefined ? { temperature } : {}), ...(schema ? { response_format: { type: "json_schema", json_schema: { name: "app", strict: true, schema } } } : {}), messages: [...(system ? [{ role: "system", content: system }] : []), ...messages],
    });
    const choice = json.choices?.[0];
    if (!choice) throw json.error?.message ? new Error(json.error.message) : new UserError("The AI server sent no answer");
    if (choice.finish_reason === "length") throw new Error("Reply was cut off");
    if (choice.message.refusal) throw new Error("The model declined this request");
    return choice.message.content as string;
  },
});

/** Models older than Claude 5 (and Opus before 4.5) reject `output_config.effort`; sending it made every Haiku 4.5 judge call fail. */
export const takesEffort = (model: string) => !/(haiku|sonnet)-(3|4)|opus-(3|4-[01]\b|4$)/.test(model);
/** The Messages request body for one call; no temperature: Claude 5 models reject it ("deprecated for this model"); candidates differ by their hints instead. */
export const claudeBody = (model: string, messages: Msg[], effort: Effort, system?: string, schema?: object) => ({
  model, max_tokens: 32000, ...(takesEffort(model) ? { output_config: { effort } } : {}), fallbacks: "default", messages,
  ...(schema ? { tools: [{ name: "app", description: "Return the result in this shape.", input_schema: schema }], tool_choice: { type: "tool", name: "app" } } : {}), // structured output: the tool input is the JSON
  ...(system ? { system: [{ type: "text", text: system, cache_control: { type: "ephemeral", ttl: "1h" } }] } : {}),
});

/** Claude's own API: keeps the long Create instructions cached and falls back on a refusal. */
const claude = (key: string, model: string): AI => ({
  name: `Claude · ${model}`,
  reply: async (messages, effort, system, schema) => {
    const msg = await post("https://api.anthropic.com/v1/messages", {
      "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01", "anthropic-dangerous-direct-browser-access": "true",
    }, claudeBody(model, messages, effort, system, schema));
    if (msg.stop_reason === "refusal") throw new Error("The model declined this request");
    if (msg.stop_reason === "max_tokens") throw new Error("Reply was cut off");
    const blocks = msg.content as { type: string; text?: string; input?: unknown }[];
    const tool = blocks.find((b) => b.type === "tool_use");
    return tool ? JSON.stringify(tool.input) : blocks.map((b) => (b.type === "text" ? b.text : "")).join("");
  },
});

/** The browser's built-in model (the Prompt API), where there is one. */
type Session = { prompt(text: string, o?: { responseConstraint?: object }): Promise<string>; destroy(): void };
type BuiltIn = { availability(): Promise<string>; create(o: { initialPrompts: { role: string; content: string }[] }): Promise<Session> };
const builtIn = () => (globalThis as { LanguageModel?: BuiltIn }).LanguageModel;
/** The OS's own model through modules/utopia-voice: Apple Foundation Models (iOS, iPadOS, macOS 26+) or Gemini Nano (Android's AICore). */
type Native = { aiStatus?(): Promise<string>; aiReply?(system: string, messages: string, schema: string): Promise<string> };
const native = () => (globalThis as { expo?: { modules?: { UtopiaVoice?: Native } } }).expo?.modules?.UtopiaVoice;
/** What the browser says of its own model; one that can't run is none. */
const browsers = async () => { const a = await builtIn()?.availability().catch(() => ""); return a === "unavailable" ? "" : a ?? ""; };
/** "available", "downloadable" (fetched on first use) or "" when this device has no model of its own. */
export const onDevice = async () => {
  const n = native();
  return (n?.aiStatus ? await n.aiStatus().catch(() => "") : await browsers()) || webllmStatus(); // the browser's own model, else WebLLM
};
const device: AI = {
  name: "On this device",
  small: true,
  reply: async (messages, _effort, system, schema) => {
    const n = native();
    if (n?.aiReply) return n.aiReply(system ?? "", JSON.stringify(messages), schema ? JSON.stringify(schema) : "");
    const lm = builtIn(), ready = await browsers();
    if (!ready && webllmStatus()) return webllmReply(messages, system, schema);
    if (!lm || !ready) throw new Error("This device has no built-in AI");
    // The built-in model has a small input quota and says so with a QuotaExceededError ("The input is too large"): ask again with the system text and the request shortened (ends kept), up to 3 times.
    const fit = (t: string, k: number) => (k === 1 || t.length < 400 ? t : `${t.slice(0, Math.floor(t.length / k / 3))}\n…\n${t.slice(-Math.floor((t.length / k) * 2 / 3))}`);
    for (let k = 1; ; k *= 2) {
      let s: Session | undefined;
      try {
        s = await lm.create({ initialPrompts: [...(system ? [{ role: "system", content: fit(system, k) }] : []), ...messages.slice(0, -1).map((m) => ({ ...m, content: fit(m.content, k) }))] });
        const out = await s.prompt(fit(messages.at(-1)!.content, k), schema ? { responseConstraint: schema } : undefined);
        if (/just echoing back the input/i.test(out)) throw new Error("This device has no built-in AI"); // Chromium's stub model repeats the prompt (system text included) as its answer
        return out;
      } catch (e) { if ((e as Error)?.name !== "QuotaExceededError" || k >= 8) throw e; } finally { s?.destroy(); }
    }
  },
};
/** This device's own model (whether it is ready: onDevice). */
export const deviceAI = () => device;

/**
 * Your own AI, from Settings: a server address (any OpenAI-style one; `device` for the browser's model) and/or a key.
 * With only a key, its prefix picks the provider. The key only goes to that server. Null when nothing is set.
 */
export const mayUse = (name: string, custom = false) => (custom ? has("ai", "custom") && aiAllowed(name) : aiAllowed(name) && has("ai", name.toLowerCase()));
export function client(key = "", model = "", url = ""): AI | null {
  if (url === DEVICE) return has("ai", "device") && !aiOff() ? device : null;
  if (url) return mayUse(new URL(url).host, true) ? compat(url, key, model || "default", new URL(url).host) : null; // a managed policy (policy.ts) or the build (build.ts) may limit providers
  if (!key) return null;
  const [, name, base, fallback] = known(key);
  if (!mayUse(name)) return null;
  return name === "Claude" ? claude(key, model || fallback) : compat(base, key, model || fallback, name);
}
/** AI may have nothing of this app: its workspace has AI turned off here, or doesn't allow the provider set up on this device (a request too big for the device's own model goes there). */
export const aiClosed = (app?: string) => { const url = library.aiUrl(), key = library.key(), to = url === DEVICE ? "" : url ? new URL(url).host : key ? known(key)[1] : ""; return !permAllowed("ai", app) || aiOff(app) || (!!to && !aiAllowed(to, app)); };
let far = 0;
/** An answer that leaves for the person's watch: while it is made, the assistant has nothing of a managed workspace's apps. */
export const withoutWork = async <T,>(f: () => Promise<T>): Promise<T> => { far++; try { return await f(); } finally { far--; } };
setAiCheck((id) => aiClosed(id) || (far > 0 && workOf(id)));
/** What the assistant may not read: a shut app, or one closed to AI. */
export const shutToAi = (id: string) => !mayShow(id, "ai");
export const defaultModel = (key: string, url = "") => (url ? "" : !key ? MODEL : known(key)[3]);

/** The model talking instead of building (prompt.ts, "Before you build"): it says something, asks up to 2 questions, offers 2 designs, or says a list or reminder is enough (`notAFit`). */
export class Talk extends Error {
  constructor(readonly say: string, readonly ask: string[] = [], readonly options: { name: string; tradeoff: string }[] = [], readonly notAFit = false) { super(say); }
}
/** A reply with no app in it that is talk: the model's own words, not a failure. */
function talkOf(pkg: unknown): Talk | null {
  const t = pkg as { utopia?: unknown; say?: unknown; ask?: unknown; options?: unknown; notAFit?: unknown };
  if (!t || typeof t !== "object" || t.utopia !== undefined || (typeof t.say !== "string" && !Array.isArray(t.ask))) return null;
  const list = <T,>(v: unknown, ok: (x: unknown) => boolean): T[] => (Array.isArray(v) ? (v.filter(ok) as T[]) : []);
  return new Talk(typeof t.say === "string" ? t.say : "", list<string>(t.ask, (x) => typeof x === "string").slice(0, 2),
    list<{ name: string; tradeoff: string }>(t.options, (x) => !!x && typeof (x as { name?: unknown }).name === "string").slice(0, 2).map((o) => ({ name: o.name, tradeoff: String(o.tradeoff ?? "") })), t.notAFit === true);
}

/**
 * Describe → app (or change an existing app). Validates against the format and feeds problems back
 * until the file is admissible (3 tries; the model gets check()'s exact messages, so a Scene3D, Game, ARScene or Plot3D problem names the node and the fix).
 * A request for 3D, AR, a game or a 3D chart brings those blocks' contracts along (guide.ts) and never falls back to a plain list app, which would not be what was asked for.
 * `utopia.targets` fields equal to what the blocks imply are dropped. `onStatus` reports progress for the UI.
 */
/** `fixes` collects what autofix repaired; `probe` (the eval, a host that can run the app) returns notes on what the scripted add / edit / run did, shown to the model in the repair round. */
export type GenerateOptions = { fixes?: string[]; /** true: the intent path first (GEN3: the model writes entities, relations, rules, states, schedules; code builds the app) */ intent?: boolean; /** verified apps the intent path may start from (nearest by words; config B) */ catalog?: UtopiaPackage[]; /** false: skip the spec-first path and write the whole file */ specFirst?: boolean; /** spec candidates generated in parallel, the best kept (default 1) */ bestOf?: number; probe?: (pkg: UtopiaPackage) => Promise<string[]>; /** the spec the base app was built from: a change request then edits the spec (a small validated patch) and recompiles, so the app's data paths stay */ spec?: Spec; /** the spec the new app was built from, for the next change request */ onSpec?: (s: Spec) => void; /** shown the spec before anything is built (one-tap edits); null = stop and use the whole-file path */ confirm?: (s: Spec) => Promise<Spec | null> };
/** An AI request that cannot run without a key or server of the owner's: the screen offers "Add a key" (Settings > AI) beside the message. */
export class NeedsKey extends Error {}
/** The person said no on the confirm screen: nothing is built, and nothing went wrong. */
export class Cancelled extends Error {}
export async function generate(ai: AI, description: string, base?: UtopiaPackage, onStatus?: (s: string) => void, o: GenerateOptions = {}): Promise<UtopiaPackage> {
  if (ai.small) {
    if (base) throw new NeedsKey("Changing an app needs your own AI key or server. Add one, then try again.");
    return guided(ai, description, onStatus);
  }
  const ask: Ask = { ai, description, base, onStatus, o };
  return (await patched(ask)) ?? (await fromIntent(ask)) ?? (await fromSpec(ask)) ?? wholeFile(ask);
}

type Ask = { ai: AI; description: string; base?: UtopiaPackage; onStatus?: (s: string) => void; o: GenerateOptions };
/** A path that fails hands over to the next one, except when the account is out of money or turned away. */
const stopIfUnpaid = (e: unknown) => { if (/credit|quota|billing|unauthor/i.test((e as Error).message)) throw e; };

/** A spec-backed app: the change edits the spec and the generator rebuilds. */
async function patched({ ai, description, base, onStatus, o }: Ask) {
  if (!base || !o.spec || o.specFirst === false) return;
  const { build, patchSpec } = await import("./specedit");
  onStatus?.("Remixing…");
  try { const spec = await patchSpec(ai, o.spec, description), b = build(spec); o.onSpec?.(spec); o.fixes?.push(...b.fixes); return trimTargets(b.pkg); } catch (e) { stopIfUnpaid(e); }
}

/** GEN3 first pass for a new app: intent + 2 repair rounds. */
async function fromIntent({ ai, description, base, onStatus, o }: Ask) {
  if (base || o.intent !== true) return;
  onStatus?.("Imagining…");
  try {
    const { generateFromIntent } = await import("./intentgen"), { appToIntent, nearest } = await import("./intentbase"), near = o.catalog && nearest(description, o.catalog);
    return trimTargets(await generateFromIntent(ai, description, { rounds: 2, base: (near && appToIntent(near)) || undefined }));
  } catch (e) { stopIfUnpaid(e); }
}

/** A new list, log or checklist app: the model fills a small spec and the family generator expands it. */
async function fromSpec({ ai, description, base, onStatus, o }: Ask) {
  if (base || o.specFirst === false) return;
  const [{ specFirst }, { guideFor }] = await Promise.all([import("./specfirst"), import("./guide")]);
  if (guideFor(description)) return;
  onStatus?.("Imagining…");
  const r = await specFirst(ai, description, undefined, { n: o.bestOf, probe: o.probe, confirm: o.confirm }).catch((e) => { stopIfUnpaid(e); return { error: (e as Error).message }; });
  if ("cancelled" in r) throw new Cancelled("Cancelled");
  if (!("pkg" in r)) return;
  o.fixes?.push(...r.fixes);
  if (r.spec) o.onSpec?.(r.spec);
  return trimTargets(r.pkg);
}

/** What the model's reply holds: the app, and what stops it being one. A reply that talks back is thrown as Talk. */
async function readApp(text: string, { base, o }: Ask): Promise<{ pkg?: UtopiaPackage; problems: string[] }> {
  try {
    const said = extractJson(text), talk = talkOf(said);
    if (talk) throw talk;
    const fixed = autofix(said); // permissions, unknown keys, times: repaired by code, not by another call
    o.fixes?.push(...fixed.fixes);
    const problems = check(fixed.pkg, false, true); // the model writes the runtime's own shape (the prompt teaches it); spec 2 is read too
    if (problems.length) return { problems };
    const pkg = upgrade(fixed.pkg) as UtopiaPackage; // a spec 2 reply is compiled to the runtime shape before it is linted, protected-checked and kept
    return { pkg, problems: base ? protectedChanges(base, pkg).map((n) => `${n} is protected (utopia.about.protected): leave it exactly as it was`) : [] };
  } catch (e) {
    if (e instanceof Talk) throw e;
    return { problems: [(e as Error).message] };
  }
}

/** What is worth one repair round in a valid app. */
async function warningsFor(pkg: UtopiaPackage, { description, base }: Ask): Promise<string[]> {
  if (!base) return [...(await import("./guide")).unmet(description, pkg), ...lint(pkg)];
  return [...lint(pkg), ...labelChanges(base, pkg).map((l) => `label changed, keep the person's wording unless asked: ${l}`), ...editNotes(base, pkg, description)];
}

/** The request for a whole file, with the contracts of the blocks it needs. */
async function request({ description, base }: Ask): Promise<string> {
  const { guideFor, modelGuide } = await import("./guide");
  const guide = guideFor(description, base), model = base ? modelGuide() : "";
  return userPrompt(description, base) + (guide ? `\n\n${guide}` : "") + (model ? `\n\nData model reference (relations, rules, states):\n${model}` : "");
}

/** A valid app as it will be kept: what the old one said about itself outlives an edit that forgot it. */
function kept(pkg: UtopiaPackage, base?: UtopiaPackage) {
  const out = trimTargets(pkg);
  if (base?.utopia.about && !out.utopia.about) out.utopia.about = base.utopia.about;
  return out;
}

/** A clean file that does nothing when played needs repair too; a host that cannot play it says nothing. */
const playNotes = async ({ o }: Ask, pkg: UtopiaPackage, warnings: string[]) => (o.probe && !warnings.length ? await o.probe(pkg).catch(() => []) : []);

/** The model writes the whole file, with up to two rounds of repairs. */
async function wholeFile(ask: Ask): Promise<UtopiaPackage> {
  const { ai, base, onStatus, o } = ask;
  const messages: Msg[] = [{ role: "user", content: await request(ask) }];
  let problems: string[] = [], ok: UtopiaPackage | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    onStatus?.(attempt ? `Fixing ${attempt}…` : base ? "Remixing…" : "Imagining…");
    const text = await ai.reply(messages, "medium", withLayers((await import("./prompt")).SYSTEM, base?.utopia.id)).catch((e) => { if (ok) return null; throw e; });
    const reply = text !== null ? await readApp(text, ask).catch((e) => { if (ok) return null; throw e; }) : null;
    if (!reply || text === null) return ok!; // the repair round failed or only talked back: the valid file stands
    let played: string[] = [];
    problems = reply.problems;
    if (!problems.length) { // valid: lint warnings get one repair round, and this file stands if that round fails
      const warnings = ok ? [] : await warningsFor(reply.pkg!, ask);
      ok = kept(reply.pkg!, base);
      played = await playNotes(ask, ok, warnings);
      if (!warnings.length && !played.length) return ok;
      problems = warnings.map((w) => `warning: ${w}`);
    }
    messages.push({ role: "assistant", content: text }, { role: "user", content: repairPrompt(feedback(problems, played, o.fixes?.slice(-8))) });
  }
  return ok ?? lastResort(ask, problems);
}

/** The full format didn't work out: for a new plain app the guided way still gives a working one. */
async function lastResort({ ai, description, base, onStatus }: Ask, problems: string[]) {
  const { blocksFor } = await import("./guide");
  if (!base && !blocksFor(description).length) {
    const simple = await guided(ai, description, onStatus).catch(() => null);
    if (simple) return simple;
  }
  throw new Error(`Could not build a valid app — try describing it differently.\n${problems.slice(0, 5).join("\n")}`);
}

/**
 * Guided generation: the model fills a small spec, held to its schema, and forge builds the app from it.
 * Any model can do it, on-device ones included; the app is a plain list, log, checklist or counter.
 */
export async function guided(ai: AI, description: string, onStatus?: (s: string) => void): Promise<UtopiaPackage> {
  const { SPEC_PROMPT, SPEC_SCHEMA, forge, fromFilled } = await import("./forge"); // only here, so it stays out of the start
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    onStatus?.(attempt ? "Trying again…" : "Sketching…");
    try {
      // the second try drops the schema: some servers (older Ollama, some providers) refuse one
      const text = await ai.reply([{ role: "user", content: `App idea: ${description}\nToday is ${utcDay()}.` }], "low", SPEC_PROMPT, attempt ? undefined : SPEC_SCHEMA);
      const pkg = forge(fromFilled(extractJson(text) as Parameters<typeof fromFilled>[0])) as unknown as UtopiaPackage;
      const problems = check(pkg, false, true);
      if (!problems.length) return pkg;
      last = problems[0];
    } catch (e) {
      last = (e as Error).message;
    }
  }
  throw new Error(`Could not build a valid app — try describing it differently.\n${last}`);
}

/** The `ask` op: a short text answer for a running app. */
export const ask = async (ai: AI, prompt: string, appId?: string) => {
  if (aiClosed(appId)) throw new UserError("AI is turned off for this app by whoever manages this device");
  return ai.reply([{ role: "user", content: prompt }], "low", withLayers("You are the assistant inside a small personal app. Answer concisely and practically. Plain text unless asked for JSON.", appId));
};
