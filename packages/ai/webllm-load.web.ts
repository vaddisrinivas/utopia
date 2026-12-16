// Web only: a static import so the web bundle splits WebLLM into its own lazy chunk (ADR 0065).
export const loadWebLLM = () => import("@mlc-ai/web-llm");
