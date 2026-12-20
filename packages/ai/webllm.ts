// No-key AI on the web: WebLLM runs a small model in the browser on WebGPU. The engine is behind an interface so tests use a fake;
// the real one is loaded on first use from "@mlc-ai/web-llm" (not a dependency yet: until it is added, loading says so plainly).
export const WEBLLM_MODEL = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
/** Approximate one-time download of that model (estimate from the MLC model card, not measured here). */
export const WEBLLM_SIZE_MB = 880;
type M = { role: string; content: string };
export interface WebLLMEngine { chat: { completions: { create(o: { messages: M[]; response_format?: object }): Promise<{ choices: { message: { content: string | null } }[] }> } } }
export type WebLLMLoader = (model: string, progress?: (fraction: number, text: string) => void) => Promise<WebLLMEngine>;

import { loadWebLLM } from "./webllm-load";
let loader: WebLLMLoader = async (model, progress) => {
  const lib = await loadWebLLM().catch(() => { throw new Error("The in-browser AI isn't installed in this build: add a key or a server in Settings"); });
  return lib.CreateMLCEngine(model, { initProgressCallback: (r: { progress: number; text: string }) => progress?.(r.progress, r.text) });
};
/** Tests: swap the engine loader. */
export const setWebLLMLoader = (l: WebLLMLoader) => void ((loader = l), (engine = undefined));

let engine: Promise<WebLLMEngine> | undefined;
/** "downloadable" where this browser has WebGPU (the model is fetched once, then cached), "" elsewhere. */
export const webllmStatus = () => ((globalThis as { navigator?: { gpu?: unknown } }).navigator?.gpu ? "downloadable" : "");

/** Reply like the other AIs do; the model loads on the first call (`progress` reports the download). */
export async function webllmReply(messages: M[], system?: string, schema?: object, progress?: (f: number, t: string) => void): Promise<string> {
  engine ??= loader(WEBLLM_MODEL, progress).catch((e) => ((engine = undefined), Promise.reject(e)));
  const r = await (await engine).chat.completions.create({
    messages: [...(system ? [{ role: "system", content: system }] : []), ...messages],
    ...(schema ? { response_format: { type: "json_object", schema: JSON.stringify(schema) } } : {}),
  });
  return r.choices[0]?.message.content ?? "";
}
