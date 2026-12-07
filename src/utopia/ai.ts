import Anthropic from "@anthropic-ai/sdk";
import { check, type UtopiaPackage } from "./package";
import { SYSTEM, extractJson, repairPrompt, userPrompt } from "./prompt";

export const MODEL = "claude-opus-5-5";
/** OpenAI-compatible providers, picked by key prefix: [prefix, name, base URL, default model]. */
const COMPAT = [
  ["AIza", "Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-flash-latest"],
  ["sk-or-", "OpenRouter", "https://openrouter.ai/api/v1", "openrouter/auto"],
  ["", "OpenAI", "https://api.openai.com/v1", "gpt-5.5"],
] as const;
const compat = (key: string) => COMPAT.find(([p]) => key.startsWith(p))!;

type Msg = { role: "user" | "assistant"; content: string };
/** Anthropic SDK client, or an OpenAI key. */
export type AI = (Anthropic | { openai: string }) & { model?: string };

/** Bring-your-own-key client. Runs on device (browser included); the key only goes to its provider. `sk-ant-…` → Claude, `AIza…` → Gemini, `sk-or-…` → OpenRouter, others → OpenAI. */
export const client = (apiKey?: string, model?: string): AI =>
  Object.assign(apiKey && !apiKey.startsWith("sk-ant-") ? { openai: apiKey } : new Anthropic({ apiKey, dangerouslyAllowBrowser: true }), { model: model || undefined });
export const provider = (key: string) => (!key ? "" : key.startsWith("sk-ant-") ? `Anthropic · ${MODEL}` : `${compat(key)[1]} · ${compat(key)[3]}`);
export const defaultModel = (key: string) => (!key || key.startsWith("sk-ant-") ? MODEL : compat(key)[3]);

async function openai(key: string, model: string, messages: Msg[], effort: string, system?: string, tries = 3): Promise<string> {
  const res = await fetch(`${compat(key)[2]}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, reasoning_effort: effort, messages: [...(system ? [{ role: "system", content: system }] : []), ...messages] }),
  }).catch((e) => (tries > 1 ? null : Promise.reject(e)));
  if (!res || res.status >= 500 || res.status === 429) {
    if (tries > 1) return new Promise((r) => setTimeout(r, 2000)).then(() => openai(key, model, messages, effort, system, tries - 1));
  }
  if (!res) throw new Error("Network error");
  const json = await res.json();
  if (!res.ok) throw new Error((Array.isArray(json) ? json[0] : json).error?.message ?? `${compat(key)[1]} said ${res.status}`);
  const choice = json.choices[0];
  if (choice.finish_reason === "length") throw new Error("Reply was cut off");
  if (choice.message.refusal) throw new Error("The model declined this request");
  return choice.message.content as string;
}

async function reply(ai: AI, messages: Msg[], effort: "low" | "medium" | "high", system?: string) {
  if ("openai" in ai) return openai(ai.openai, ai.model ?? compat(ai.openai)[3], messages, effort, system);
  const params = {
    model: ai.model ?? MODEL,
    max_tokens: 64000,
    output_config: { effort },
    ...(system ? { system: [{ type: "text" as const, text: system, cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }] } : {}),
    messages,
  };
  // First-party API: server-side refusal fallback. Foundry (used by build scripts) has no `fallbacks`.
  const msg = "resource" in ai
    ? await ai.messages.stream(params).finalMessage()
    : await ai.beta.messages.stream({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }).finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("The model declined this request");
  if (msg.stop_reason === "max_tokens") throw new Error("Reply was cut off");
  return (msg.content as { type: string; text?: string }[]).map((b) => (b.type === "text" ? b.text : "")).join("");
}

/**
 * Describe → app (or change an existing app). Validates against the format and feeds problems back
 * until the file is admissible. `onStatus` reports progress for the UI.
 */
export async function generate(ai: AI, description: string, base?: UtopiaPackage, onStatus?: (s: string) => void): Promise<UtopiaPackage> {
  const messages: Msg[] = [{ role: "user", content: userPrompt(description, base) }];
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    onStatus?.(attempt ? `Fixing ${attempt}…` : base ? "Remixing…" : "Imagining…");
    const text = await reply(ai, messages, "medium", SYSTEM);
    let pkg: unknown;
    try {
      pkg = extractJson(text);
      problems = check(pkg);
    } catch (e) {
      problems = [(e as Error).message];
    }
    if (!problems.length) return pkg as UtopiaPackage;
    messages.push({ role: "assistant", content: text }, { role: "user", content: repairPrompt(problems.slice(0, 30).join("\n")) });
  }
  throw new Error(`Could not build a valid app — try describing it differently.\n${problems.slice(0, 5).join("\n")}`);
}

/** The `ask` op: a short text answer for a running app. */
export const ask = (ai: AI, prompt: string) =>
  reply(ai, [{ role: "user", content: prompt }], "low", "You are the assistant inside a small personal app. Answer concisely and practically. Plain text unless asked for JSON.");

/** Shell chat: a conversation about everything in the person's apps. */
export const chat = (ai: AI, messages: Msg[], system: string) => reply(ai, messages, "low", system);
