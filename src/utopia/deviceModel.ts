// This device's model (ai.ts' device AI: Apple Foundation Models, Gemini Nano, Chrome's built-in model) as an AI SDK model, so the same
// tool loop, approvals and chat run on it. A small model can't call tools by itself: each step it is shown the request, what happened so
// far and a short list of tools (the tool search already picked them), and answers in JSON: one tool to call with its args, or a reply.
import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4Content, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { AI } from "./ai";
import { extractJson } from "./prompt";

type Part = { type: string; text?: string; toolName?: string; input?: unknown; output?: { value?: unknown } };
const clip = (v: unknown, n = 600) => (typeof v === "string" ? v : JSON.stringify(v ?? "")).slice(0, n);

/** The conversation as plain lines, tool calls and their results included. */
function transcript(prompt: LanguageModelV4CallOptions["prompt"]): string {
  return prompt.filter((m) => m.role !== "system").map((m) => (m.content as Part[]).map((p) =>
    p.type === "text" ? `${m.role === "user" ? "Person" : "You"}: ${p.text}`
      : p.type === "tool-call" ? `You called ${p.toolName} ${clip(p.input)}`
        : p.type === "tool-result" ? `${p.toolName} said: ${clip(p.output?.value)}` : "").filter(Boolean).join("\n")).join("\n");
}

/** What the model is asked for each step: the tools in a line each, and the JSON to reply with. */
function stepPrompt(o: LanguageModelV4CallOptions): string {
  const tools = (o.tools ?? []).flatMap((t) => (t.type === "function" ? [`- ${t.name}: ${t.description ?? ""} args ${JSON.stringify((t.inputSchema as { properties?: object }).properties ?? {})}`] : []));
  return `${transcript(o.prompt)}\n\nTools:\n${tools.join("\n")}\n\nReply with JSON only: {"tool": "<a tool's name>", "args": {…}} to use one, or {"reply": "<your answer to the person>"} when done or when no tool fits.`;
}

/** The reply as AI SDK content: a tool call when it names one of the tools, else text. */
export function parseStep(text: string, names: string[], id = `d${Date.now().toString(36)}`): LanguageModelV4Content[] {
  let j = null as { tool?: string; args?: unknown; reply?: string } | null;
  try { j = extractJson(text) as typeof j; } catch { /* plain words: the answer */ }
  if (j?.tool && names.includes(j.tool)) return [{ type: "tool-call", toolCallId: id, toolName: j.tool, input: JSON.stringify(j.args ?? {}) }];
  return [{ type: "text", text: (j?.reply ?? text).trim() }];
}

const usage = { inputTokens: { total: undefined, noCache: undefined, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: undefined, text: undefined, reasoning: undefined } };

export function deviceModel(ai: AI): LanguageModelV4 {
  const generate = async (o: LanguageModelV4CallOptions) => {
    const system = o.prompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");
    const names = (o.tools ?? []).map((t) => t.name);
    const content = parseStep(await ai.reply([{ role: "user", content: stepPrompt(o) }], "low", system), names);
    return { content, finishReason: { unified: content[0].type === "tool-call" ? "tool-calls" as const : "stop" as const, raw: undefined }, usage, warnings: [] };
  };
  return {
    specificationVersion: "v4", provider: "device", modelId: ai.name, supportedUrls: {},
    doGenerate: generate,
    doStream: async (o) => {
      const r = await generate(o), c = r.content[0];
      const parts: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] },
        ...(c.type === "text" ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: c.text }, { type: "text-end", id: "t" }] as LanguageModelV4StreamPart[] : [c as LanguageModelV4StreamPart]),
        { type: "finish", usage, finishReason: r.finishReason }];
      return { stream: new ReadableStream({ start: (ctl) => (parts.forEach((p) => ctl.enqueue(p)), ctl.close()) }) };
    },
  };
}
