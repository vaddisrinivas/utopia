// Acceptance (RELEASE-2.7, no-key AI): with no key a browser still answers, the model loads once, errors are plain words.
import { afterEach, expect, it, vi } from "vitest";
import { deviceAI, onDevice } from "../packages/ai/ai";
import { setWebLLMLoader, WEBLLM_MODEL } from "../packages/ai/webllm";

const fake = (text: string) => { const create = vi.fn(async () => ({ choices: [{ message: { content: text } }] })); const load = vi.fn(async () => ({ chat: { completions: { create } } })); return { create, load }; };
afterEach(() => vi.unstubAllGlobals());

it("a WebGPU browser with no key and no built-in model reports a downloadable on-device AI", async () => {
  vi.stubGlobal("navigator", { gpu: {} });
  expect(await onDevice()).toBe("downloadable");
  vi.stubGlobal("navigator", {});
  expect(await onDevice()).toBe("");
});
it("the device AI answers through WebLLM, system prompt first, with no key", async () => {
  vi.stubGlobal("navigator", { gpu: {} });
  const f = fake("hello"); setWebLLMLoader(f.load);
  expect(await deviceAI().reply([{ role: "user", content: "hi" }], "low", "be brief")).toBe("hello");
  expect((f.create.mock.calls[0] as any)[0].messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
  expect(f.load).toHaveBeenCalledWith(WEBLLM_MODEL, undefined);
});
it("the model loads once for many replies", async () => {
  vi.stubGlobal("navigator", { gpu: {} });
  const f = fake("x"); setWebLLMLoader(f.load);
  await deviceAI().reply([{ role: "user", content: "a" }], "low"); await deviceAI().reply([{ role: "user", content: "b" }], "low");
  expect(f.load).toHaveBeenCalledTimes(1);
});
it("a schema is passed so guided app building works", async () => {
  vi.stubGlobal("navigator", { gpu: {} });
  const f = fake("{}"); setWebLLMLoader(f.load);
  await deviceAI().reply([{ role: "user", content: "a" }], "low", "", { type: "object" });
  expect((f.create.mock.calls[0] as any)[0].response_format.type).toBe("json_object");
});
it("a missing engine says so in plain words, then can retry", async () => {
  vi.stubGlobal("navigator", { gpu: {} });
  setWebLLMLoader(async () => { throw new Error("The in-browser AI isn't installed in this build: add a key or a server in Settings"); });
  await expect(deviceAI().reply([{ role: "user", content: "a" }], "low")).rejects.toThrow(/isn't installed/);
  const f = fake("ok"); setWebLLMLoader(f.load);
  expect(await deviceAI().reply([{ role: "user", content: "a" }], "low")).toBe("ok");
});
