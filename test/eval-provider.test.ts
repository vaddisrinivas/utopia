// Offline proof of the Azure request shape the eval sends (eval/provider.ts): no network, fetch is mocked.
import { describe, expect, it, vi } from "vitest";
import { summarize, summaryMarkdown, type Run } from "../packages/ai/appEval";
import { AZURE_DEFAULT_API_VERSION, azureAI, azureFromEnv, azureUrl, resolveJudge } from "../eval/provider";

const cfg = { base: "https://res.openai.azure.com", key: "k-test", apiVersion: "2025-04-01-preview" };
const ok = (content: string, extra = {}) => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content }, ...extra }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), { status: 200 });

describe("eval azure provider", () => {
  it("reads the endpoint from env, defaults the api-version, and only accepts Azure hosts", () => {
    expect(azureFromEnv({})).toBeNull();
    expect(azureFromEnv({ EVAL_AZURE_BASE: "https://res.cognitiveservices.azure.com/", EVAL_AZURE_API_KEY: "k" })).toEqual({ base: "https://res.cognitiveservices.azure.com", key: "k", apiVersion: AZURE_DEFAULT_API_VERSION });
    expect(azureFromEnv({ EVAL_AZURE_BASE: cfg.base, EVAL_AZURE_API_KEY: "k", EVAL_AZURE_API_VERSION: "2024-10-21" })?.apiVersion).toBe("2024-10-21");
    expect(() => azureFromEnv({ EVAL_AZURE_BASE: "https://evil.example.com", EVAL_AZURE_API_KEY: "k" })).toThrow(/azure/i);
    expect(() => azureFromEnv({ EVAL_AZURE_BASE: "http://res.openai.azure.com", EVAL_AZURE_API_KEY: "k" })).toThrow(/https/);
  });

  it("posts to the deployment's chat-completions URL with api-key, never Bearer", async () => {
    const f = vi.fn(async () => ok("hello"));
    const out = await azureAI(cfg, "gpt-6-luna", f as unknown as typeof fetch).reply([{ role: "user", content: "hi" }], "low", "be brief", { type: "object" });
    expect(out).toBe("hello");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://res.openai.azure.com/openai/deployments/gpt-6-luna/chat/completions?api-version=2025-04-01-preview");
    expect(azureUrl(cfg, "gpt-6-luna")).toBe(url);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/json", "api-key": "k-test" });
    const body = JSON.parse(init.body as string);
    expect(body.model).toBeUndefined(); // the deployment is in the path
    expect(body.reasoning_effort).toBe("low");
    expect(body.messages).toEqual([{ role: "system", content: "be brief" }, { role: "user", content: "hi" }]);
    expect(body.response_format.json_schema).toMatchObject({ name: "app", strict: true, schema: { type: "object" } });
  });

  it("retries 429 then succeeds; surfaces Azure's own error without the key", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 429 })).mockResolvedValueOnce(ok("late"));
    expect(await azureAI(cfg, "d", f as unknown as typeof fetch, 0).reply([], "low")).toBe("late");
    expect(f).toHaveBeenCalledTimes(2);
    const bad = vi.fn(async () => new Response(JSON.stringify({ error: { message: "DeploymentNotFound" } }), { status: 404 }));
    await expect(azureAI(cfg, "d", bad as unknown as typeof fetch).reply([], "low")).rejects.toThrow("DeploymentNotFound");
    expect(bad).toHaveBeenCalledTimes(1);
  });

  it("a cut-off reply is an error, not a short app", async () => {
    const f = vi.fn(async () => ok("{", { finish_reason: "length" }));
    await expect(azureAI(cfg, "d", f as unknown as typeof fetch).reply([], "low")).rejects.toThrow("cut off");
  });
});

describe("eval scorecard summary", () => {
  const run = (mode: "guided" | "freehand", pass: boolean, ms: number, usd: number) => ({ mode, pass, ms, usd }) as Run;
  it("aggregates success, latency percentiles and cost per mode", () => {
    const rows = summarize([run("guided", true, 2000, 0.01), run("guided", false, 10000, 0.03), run("freehand", false, 4000, 0.02)]);
    expect(rows.map((r) => r.mode)).toEqual(["guided", "freehand", "all"]);
    expect(rows[0]).toMatchObject({ runs: 2, passed: 1, successRate: 0.5, p50s: 2, p95s: 10, usd: 0.04, usdPerPass: 0.04 });
    expect(rows[1].usdPerPass).toBeNull();
    expect(summaryMarkdown(rows)).toContain("| guided | 1/2 | 50% | 2 | 10 | 0.040 | 0.04 |");
  });
  it("judge: self or empty means the Azure deployment, an explicit id wins", () => {
    expect(resolveJudge(undefined, "gpt-6-luna", "azure")).toBe("gpt-6-luna");
    expect(resolveJudge("self", "gpt-6-luna", "azure")).toBe("gpt-6-luna");
    expect(resolveJudge(undefined, "gpt-6-luna", "auto")).toBe("claude-haiku-4-5");
    expect(resolveJudge("self", "gpt-6-luna", "auto")).toBe("claude-haiku-4-5");
    expect(resolveJudge("my-judge", "m", "azure")).toBe("my-judge");
  });
});
