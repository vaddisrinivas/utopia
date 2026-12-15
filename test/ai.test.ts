// Which server a setting reaches, and what it sends: one OpenAI-style request, Claude's own, or the browser's model.
import { afterEach, expect, it, vi } from "vitest";
import { DEVICE, ask, client } from "../packages/ai/ai";

const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
const answer = (json: object) => vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; body: string }) => {
  calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
  return { ok: true, status: 200, json: async () => json };
});
const openaiReply = { choices: [{ finish_reason: "stop", message: { content: "OK" } }] };
afterEach(() => { calls.length = 0; vi.unstubAllGlobals(); });

it("nothing set means no AI", () => expect(client()).toBeNull());

it("a key alone picks its provider", () => {
  expect(client("sk-ant-x")!.name).toBe("Claude · claude-opus-5-5");
  expect(client("AIzaX")!.name).toMatch(/^Gemini/);
  expect(client("sk-or-x", "m")!.name).toBe("OpenRouter · m");
  expect(client("sk-x")!.name).toMatch(/^OpenAI/);
});

it("a server address takes any OpenAI-style server, key optional", async () => {
  answer(openaiReply);
  expect(await ask(client("", "llama3", "http://localhost:11434/v1/")!, "hi")).toBe("OK");
  expect(calls[0].url).toBe("http://localhost:11434/v1/chat/completions");
  expect(calls[0].headers.authorization).toBeUndefined();
  expect(calls[0].body.model).toBe("llama3");
  expect(calls[0].body.messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
  await ask(client("k", "m", "https://litellm.example/v1")!, "hi");
  expect(calls[1].headers.authorization).toBe("Bearer k");
});

it("Claude keys go to Claude's API with caching, straight from the browser", async () => {
  answer({ stop_reason: "end_turn", content: [{ type: "text", text: "OK" }] });
  expect(await ask(client("sk-ant-x")!, "hi")).toBe("OK");
  expect(calls[0].url).toBe("https://api.anthropic.com/v1/messages");
  expect(calls[0].headers["x-api-key"]).toBe("sk-ant-x");
  expect(calls[0].headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
  expect(calls[0].body.system[0].cache_control.type).toBe("ephemeral");
});

it("a server error shows its message", async () => {
  vi.stubGlobal("fetch", async () => ({ ok: false, status: 401, json: async () => ({ error: { message: "bad key" } }) }));
  await expect(ask(client("sk-x")!, "hi")).rejects.toThrow("bad key");
});

it("out of credits fails at once: no retries", async () => {
  let n = 0;
  vi.stubGlobal("fetch", async () => (n++, { ok: false, status: 429, json: async () => ({ error: { message: "You have no credits remaining", code: "insufficient_quota" } }) }));
  await expect(ask(client("sk-x")!, "hi")).rejects.toThrow("no credits");
  expect(n).toBe(1);
});

it("the browser's model answers on the device, and is marked small", async () => {
  const seen: unknown[] = [];
  vi.stubGlobal("LanguageModel", {
    availability: async () => "available",
    create: async (o: { initialPrompts: unknown[] }) => (seen.push(o.initialPrompts), { prompt: async (t: string) => `echo ${t}`, destroy: () => undefined }),
  });
  const ai = client("", "", DEVICE)!;
  expect(ai.small).toBe(true);
  expect(await ask(ai, "hi")).toBe("echo hi");
  expect((seen[0] as { role: string }[])[0].role).toBe("system");
});

it("without a built-in model, the device choice says so", async () => {
  await expect(ask(client("", "", DEVICE)!, "hi")).rejects.toThrow(/no built-in AI/);
});
