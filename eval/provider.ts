// Providers for `npm run eval:apps` that the app's own client (packages/ai/ai.ts) does not speak: Azure OpenAI deployments.
// Contract first: AzureConfig is the one typed shape; everything else reads it. Pure (fetch is injected), so the request shape is tested offline.
import type { AI } from "../packages/ai/ai";

export type Provider = "auto" | "azure";
/** An Azure OpenAI resource. The model id passed to the eval is the deployment name. */
export type AzureConfig = { base: string; key: string; apiVersion: string };
export const AZURE_DEFAULT_API_VERSION = "2025-04-01-preview";

/** EVAL_AZURE_BASE (https://<resource>.openai.azure.com or .cognitiveservices.azure.com), EVAL_AZURE_API_KEY, EVAL_AZURE_API_VERSION (optional). Null when base or key is missing. */
export const azureFromEnv = (env: Record<string, string | undefined>): AzureConfig | null => {
  const base = env.EVAL_AZURE_BASE?.trim(), key = env.EVAL_AZURE_API_KEY?.trim();
  if (!base || !key) return null;
  const u = new URL(base);
  if (u.protocol !== "https:" || !/\.(openai|cognitiveservices)\.azure\.com$/.test(u.hostname)) throw new Error("EVAL_AZURE_BASE must be an https *.openai.azure.com or *.cognitiveservices.azure.com address"); // the key only goes to Azure
  return { base: u.origin, key, apiVersion: env.EVAL_AZURE_API_VERSION?.trim() || AZURE_DEFAULT_API_VERSION };
};

/** The chat-completions URL of one deployment. */
export const azureUrl = (c: AzureConfig, deployment: string) => `${c.base}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(c.apiVersion)}`;

/** An AI over one Azure deployment; same request body as the app's OpenAI-style client, `api-key` header instead of Bearer. Retries 429 and 5xx twice. */
export const azureAI = (c: AzureConfig, deployment: string, fetchImpl: typeof fetch = (...a) => globalThis.fetch(...a), wait = 2000): AI => ({
  name: `Azure · ${deployment}`,
  reply: async (messages, effort, system, schema) => {
    const body = JSON.stringify({ reasoning_effort: effort, ...(schema ? { response_format: { type: "json_schema", json_schema: { name: "app", strict: true, schema } } } : {}), messages: [...(system ? [{ role: "system", content: system }] : []), ...messages] });
    for (let tries = 3; ; tries--) {
      const res = await fetchImpl(azureUrl(c, deployment), { method: "POST", headers: { "content-type": "application/json", "api-key": c.key }, body }).catch(() => null);
      if ((!res || res.status === 429 || res.status >= 500) && tries > 1) { await new Promise((r) => setTimeout(r, wait)); continue; }
      if (!res) throw new Error("Network error");
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message ?? `${new URL(c.base).host} said ${res.status}`);
      const choice = json.choices?.[0];
      if (!choice) throw new Error("Azure returned no choices");
      if (choice.finish_reason === "length") throw new Error("Reply was cut off");
      if (choice.message?.refusal) throw new Error("The model declined this request");
      return choice.message.content as string;
    }
  },
});

/** The judge model: `self` (or empty, with Azure) means the generator's own deployment, so no dated or second-vendor id is needed; default elsewhere is the haiku alias. */
export const resolveJudge = (judge: string | undefined, model: string, provider: Provider): string => (!judge || judge === "self" ? (provider === "azure" ? model : "claude-haiku-4-5") : judge);
