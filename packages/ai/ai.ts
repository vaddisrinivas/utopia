import { SPEC_PROMPT, SPEC_SCHEMA, forge, fromFilled } from "../../packages/forge/forge";
import { aiUsed, has } from "../runtime/build";
import { guideFor } from "./guide";
import { trimTargets } from "../device/targets";
import { labelChanges, protectedChanges } from "../runtime/about";
import { aiAllowed } from "../runtime/policy";
import { check, lint, upgrade, type UtopiaPackage } from "../runtime/package";
import { SYSTEM, extractJson, repairPrompt, userPrompt } from "./prompt";
import { netFetch } from "../net/fetch";
import { webllmReply, webllmStatus } from "./webllm";
const fetch = netFetch("ai", { kind: "ai" });

export const MODEL = "claude-opus-5-5";
/** The `url` that means the browser's own model (Chrome's Gemini Nano today): no key, nothing leaves the device. */
export const DEVICE = "device";
/** Known keys, picked by prefix when no server address is set: [prefix, name, base URL, default model]. */
const KNOWN = [
  ["sk-ant-", "Claude", "https://api.anthropic.com/v1", MODEL],
  ["AIza", "Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-flash-latest"],
  ["sk-or-", "OpenRouter", "https://openrouter.ai/api/v1", "openrouter/auto"],
  ["", "OpenAI", "https://api.openai.com/v1", "gpt-5.5"],
] as const;
export const known = (key: string) => KNOWN.find(([p]) => key.startsWith(p))!;

type Msg = { role: "user" | "assistant"; content: string };
type Effort = "low" | "medium" | "high";
/** A model to talk to. `small` ones (on the device) build apps only the guided way. `schema` holds the reply to a JSON Schema. Scripts and tests make their own. */
export type AI = { name: string; small?: boolean; reply: (messages: Msg[], effort: Effort, system?: string, schema?: object) => Promise<string> };

/** One request, three retries on network errors, 429 and 5xx. */
async function post(url: string, headers: Record<string, string>, body: object, tries = 3): Promise<Record<string, any>> {
  if (!aiUsed()) throw new Error("This build's AI requests for today are used up");
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }).catch((e) => (tries > 1 ? null : Promise.reject(e)));
  const json = res ? await res.json().catch(() => ({})) : {};
  const broke = /credit|quota|billing|prepay/i.test(JSON.stringify(json)); // out of money: waiting won't help
  if ((!res || res.status >= 500 || res.status === 429) && !broke && tries > 1) return new Promise((r) => setTimeout(r, 2000)).then(() => post(url, headers, body, tries - 1));
  if (!res) throw new Error("Network error");
  const err = (Array.isArray(json) ? json[0] : json).error; // OpenRouter puts the provider's own reason in metadata.raw
  if (!res.ok) throw new Error(err?.metadata?.raw ?? err?.message ?? `${new URL(url).host} said ${res.status}`);
  return json;
}

/** Any OpenAI-style server: OpenRouter, LiteLLM, Ollama, LM Studio, OpenAI, Gemini. */
const compat = (base: string, key: string, model: string, name: string): AI => ({
  name: `${name} · ${model}`,
  reply: async (messages, effort, system, schema) => {
    const json = await post(`${base.replace(/\/$/, "")}/chat/completions`, key ? { authorization: `Bearer ${key}` } : {}, {
      model, reasoning_effort: effort, ...(schema ? { response_format: { type: "json_schema", json_schema: { name: "app", strict: true, schema } } } : {}), messages: [...(system ? [{ role: "system", content: system }] : []), ...messages],
    });
    const choice = json.choices[0];
    if (choice.finish_reason === "length") throw new Error("Reply was cut off");
    if (choice.message.refusal) throw new Error("The model declined this request");
    return choice.message.content as string;
  },
});

/** Claude's own API: keeps the long Create instructions cached and falls back on a refusal. */
const claude = (key: string, model: string): AI => ({
  name: `Claude · ${model}`,
  reply: async (messages, effort, system, schema) => {
    const msg = await post("https://api.anthropic.com/v1/messages", {
      "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01", "anthropic-dangerous-direct-browser-access": "true",
    }, {
      model, max_tokens: 32000, output_config: { effort, ...(schema ? { format: { type: "json_schema", schema } } : {}) }, fallbacks: "default", messages,
      ...(system ? { system: [{ type: "text", text: system, cache_control: { type: "ephemeral", ttl: "1h" } }] } : {}),
    });
    if (msg.stop_reason === "refusal") throw new Error("The model declined this request");
    if (msg.stop_reason === "max_tokens") throw new Error("Reply was cut off");
    return (msg.content as { type: string; text?: string }[]).map((b) => (b.type === "text" ? b.text : "")).join("");
  },
});

/** The browser's built-in model (the Prompt API), where there is one. */
type Session = { prompt(text: string, o?: { responseConstraint?: object }): Promise<string>; destroy(): void };
type BuiltIn = { availability(): Promise<string>; create(o: { initialPrompts: { role: string; content: string }[] }): Promise<Session> };
const builtIn = () => (globalThis as { LanguageModel?: BuiltIn }).LanguageModel;
/** The OS's own model through modules/utopia-voice: Apple Foundation Models (iOS, iPadOS, macOS 26+) or Gemini Nano (Android's AICore). */
type Native = { aiStatus?(): Promise<string>; aiReply?(system: string, messages: string, schema: string): Promise<string> };
const native = () => (globalThis as { expo?: { modules?: { UtopiaVoice?: Native } } }).expo?.modules?.UtopiaVoice;
/** "available", "downloadable" (fetched on first use) or "" when this device has no model of its own. */
export const onDevice = async () => {
  const n = native();
  return (n?.aiStatus ? await n.aiStatus().catch(() => "") : await builtIn()?.availability().catch(() => "")) || webllmStatus(); // the browser's own model, else WebLLM
};
const device: AI = {
  name: "On this device",
  small: true,
  reply: async (messages, _effort, system, schema) => {
    const n = native();
    if (n?.aiReply) return n.aiReply(system ?? "", JSON.stringify(messages), schema ? JSON.stringify(schema) : "");
    const lm = builtIn();
    if (!lm && webllmStatus()) return webllmReply(messages, system, schema);
    if (!lm || !(await onDevice()).match(/available|download/)) throw new Error("This device has no built-in AI");
    // The built-in model has a small input quota and says so with a QuotaExceededError ("The input is too large"): ask again with the system text and the request shortened (ends kept), up to 3 times.
    const fit = (t: string, k: number) => (k === 1 || t.length < 400 ? t : `${t.slice(0, Math.floor(t.length / k / 3))}\n…\n${t.slice(-Math.floor((t.length / k) * 2 / 3))}`);
    for (let k = 1; ; k *= 2) {
      let s: Session | undefined;
      try {
        s = await lm.create({ initialPrompts: [...(system ? [{ role: "system", content: fit(system, k) }] : []), ...messages.slice(0, -1).map((m) => ({ ...m, content: fit(m.content, k) }))] });
        return await s.prompt(fit(messages.at(-1)!.content, k), schema ? { responseConstraint: schema } : undefined);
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
export function client(key = "", model = "", url = ""): AI | null {
  if (url === DEVICE) return has("ai", "device") ? device : null;
  if (url) return has("ai", "custom") && aiAllowed(new URL(url).host) ? compat(url, key, model || "default", new URL(url).host) : null; // a managed policy (policy.ts) or the build (build.ts) may limit providers
  if (!key) return null;
  const [, name, base, fallback] = known(key);
  if (!aiAllowed(name) || !has("ai", name.toLowerCase())) return null;
  return name === "Claude" ? claude(key, model || fallback) : compat(base, key, model || fallback, name);
}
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
export async function generate(ai: AI, description: string, base?: UtopiaPackage, onStatus?: (s: string) => void): Promise<UtopiaPackage> {
  if (ai.small) {
    if (base) throw new Error("The on-device model can make new apps but not change one: add a key or a server in Settings");
    return guided(ai, description, onStatus);
  }
  const guide = guideFor(description, base);
  const messages: Msg[] = [{ role: "user", content: userPrompt(description, base) + (guide ? `\n\n${guide}` : "") }];
  let problems: string[] = [], ok: UtopiaPackage | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    onStatus?.(attempt ? `Fixing ${attempt}…` : base ? "Remixing…" : "Imagining…");
    const text = await ai.reply(messages, "medium", SYSTEM);
    let pkg: unknown;
    try {
      pkg = extractJson(text);
      const talk = talkOf(pkg);
      if (talk) throw talk;
      problems = check(pkg, false, true); // the model writes the runtime's own shape (the prompt teaches it); spec 2 is read too
      if (!problems.length) pkg = upgrade(pkg); // a spec 2 reply is compiled to the runtime shape before it is linted, protected-checked and kept
      if (!problems.length && base) problems = protectedChanges(base, pkg as UtopiaPackage).map((n) => `${n} is protected (utopia.about.protected): leave it exactly as it was`);
    } catch (e) {
      if (e instanceof Talk) throw e;
      problems = [(e as Error).message];
    }
    if (!problems.length) { // valid: lint warnings get one repair round, and this file stands if that round fails
      const warnings = ok ? [] : [...lint(pkg as UtopiaPackage), ...(base ? labelChanges(base, pkg as UtopiaPackage).map((l) => `label changed, keep the person's wording unless asked: ${l}`) : [])];
      ok = trimTargets(pkg as UtopiaPackage);
      if (base?.utopia.about && !ok.utopia.about) ok.utopia.about = base.utopia.about; // what the app says about itself outlives an edit that forgot it
      if (!warnings.length) return ok;
      problems = warnings.map((w) => `warning: ${w}`);
    }
    messages.push({ role: "assistant", content: text }, { role: "user", content: repairPrompt(problems.slice(0, 30).join("\n")) });
  }
  if (ok) return ok;
  if (!base && !guide) { // the full format didn't work out: the guided way still gives a working app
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
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    onStatus?.(attempt ? "Trying again…" : "Sketching…");
    try {
      // the second try drops the schema: some servers (older Ollama, some providers) refuse one
      const text = await ai.reply([{ role: "user", content: `App idea: ${description}\nToday is ${new Date().toISOString().slice(0, 10)}.` }], "low", SPEC_PROMPT, attempt ? undefined : SPEC_SCHEMA);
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
export const ask = (ai: AI, prompt: string) =>
  ai.reply([{ role: "user", content: prompt }], "low", "You are the assistant inside a small personal app. Answer concisely and practically. Plain text unless asked for JSON.");
