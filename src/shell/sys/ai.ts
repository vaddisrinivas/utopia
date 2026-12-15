import { DEVICE, ask, client, defaultModel, onDevice } from "../../../packages/ai/ai";
import { cloudAlways, cloudSet } from "../../../packages/ai/brain";
import { command } from "../commands";
import { library } from "../../../packages/device/device";
import app from "../../../apps/system/ai.utopia.json";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
let said = "", builtIn = ""; // the last save's test result; the browser's own model ("" where there's none)
const s = (v: unknown) => String(v ?? ""), now = () => client(library.key().trim(), library.model().trim(), library.aiUrl().trim());

/** Settings › AI: a key, a server address (OpenRouter, LiteLLM, Ollama…), or the browser's built-in model. Tested on save. */
provide("ai", "The AI in use: its status line, the model, the browser's own model, lean mode and whether the cloud always answers", () => {
  const url = library.aiUrl(), dev = url === DEVICE;
  return { lean: library.lean(), own: dev ? [] : [{ model: defaultModel(library.key(), url) }], device: dev ? [{}] : [], builtIn: builtIn && !dev ? [{}] : [], status: said || library.ai()?.name || w("No AI yet: AI features are off"), cloud: cloudSet() ? [cloudAlways() ? { label: w("Always"), variant: "primary", sub: w("The assistant always uses your key or server.") } : { label: w("Auto"), variant: "borderless", sub: w("This device's own AI answers first; your key or server when it can't, or when you tap the cloud in the chat.") }] : [] };
}, { reset: () => void (said = ""), warm: () => onDevice().then((b) => void (builtIn = b)) });
ops("ai", {
  lean: ["Switch lean (one-tool) mode", "", () => command("one_tool", { on: !library.lean() })],
  cloud: ["Switch between the device's own AI first and the cloud key or server always", "", () => command("cloud_ai", { value: cloudAlways() ? "auto" : "always" })],
  save: ["Save the key, server address and model", "key:string url:string model:string", (a) => {
    library.setKey(s(a.key));
    library.setAiUrl(s(a.url));
    library.setModel(s(a.model));
    said = !now() ? "AI is off" : s(a.url) === DEVICE && builtIn !== "available" ? "Downloading the browser's model…" : "Testing…";
  }],
  test: ["Ask the AI in use for a one-word reply; the result is the status line", "", async () => {
    const it = now();
    if (!it) return;
    try {
      said = `✓ ${it.name} · replied “${(await ask(it, "Reply with just: OK")).trim().slice(0, 40)}”`;
    } catch (e) {
      said = `✗ ${(e as Error).message.split("\n")[0]}`;
    }
  }],
});
export const ai = system("ai", app, () => ({ key: library.key(), url: library.aiUrl(), model: library.model(), more: !!(library.aiUrl() || library.model() || library.lean()) }));
