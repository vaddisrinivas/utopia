import { DEVICE, ask, client, defaultModel, onDevice } from "../../../packages/ai/ai";
import { cloudAlways, cloudSet } from "../../../packages/ai/brain";
import { command } from "../commands";
import { library } from "../../../packages/device/device";
import { auditLog, undoLast } from "../../../packages/ai/safety";
import { readConfig, writeConfig } from "../../../packages/runtime/appsettingsConfig";
import { userLayer } from "../../../packages/ai/layers";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
import { lazyApp } from "./kit";
const app = lazyApp("ai");
let said = "", builtIn = ""; // the last save's test result; the browser's own model ("" where there's none)
const s = (v: unknown) => String(v ?? ""), now = () => client(library.key().trim(), library.model().trim(), library.aiUrl().trim());

/** Settings › AI: a key, a server address (OpenRouter, LiteLLM, Ollama…), or the browser's built-in model. Tested on save. */
provide("ai", "The AI in use: its status line, the model, the browser's own model, lean mode and whether the cloud always answers", () => {
  const url = library.aiUrl(), dev = url === DEVICE;
  const log = auditLog().slice(0, 8).map((e) => ({ text: `${new Date(e.at).toLocaleString()} · ${e.cap} · ${e.ok ? "ok" : e.why ?? "refused"}` }));
  return { notes: (userLayer().skills ?? []).map((k) => ({ text: `${k.name}: ${k.description}`, name: k.name })), audit: log, canUndo: auditLog().some((e) => e.undo) ? [{}] : [], lean: library.lean(), own: dev ? [] : [{ model: defaultModel(library.key(), url) }], device: dev ? [{}] : [], builtIn: builtIn && !dev ? [{}] : [], status: said || library.ai()?.name || w("No AI yet: AI features are off"), cloud: cloudSet() ? [cloudAlways() ? { label: w("Always"), variant: "primary", sub: w("The assistant always uses your key or server.") } : { label: w("Auto"), variant: "borderless", sub: w("This device's own AI answers first; your key or server when it can't, or when you tap the cloud in the chat.") }] : [] };
}, { reset: () => void (said = ""), warm: () => onDevice().then((b) => void (builtIn = b)) });
ops("ai", {
  agent: ["Save the assistant's limits: calls a day, monthly cost, and what a job may run unattended (comma-separated)", "calls?:string cost?:string unattended?:string", (a) => {
    const num = (v: unknown) => (s(v).trim() === "" ? undefined : Number(v)), list = s(a.unattended).split(",").map((x) => x.trim()).filter(Boolean);
    writeConfig("agent", { callsPerDay: num(a.calls), monthlyCost: num(a.cost), unattended: list.length ? list : undefined });
  }],
  notes: ["Save your own notes for the assistant (added after its built-in rules, up to 4000 characters)", "prompt?:string", (a) => void writeConfig("ai.prompt", s(a.prompt).slice(0, 4000))],
  skillAdd: ["Add one of your own skills for the assistant: a kebab-case name, a one-line description and the guide text", "name:string description?:string body:string", (a) => {
    const k = userLayer().skills ?? [];
    writeConfig("ai.skills", [...k.filter((x) => x.name !== s(a.name)), { name: s(a.name).trim(), description: s(a.description), body: s(a.body) }].slice(-8));
  }],
  skillDrop: ["Remove one of your own skills by name", "name:string", (a) => void writeConfig("ai.skills", (userLayer().skills ?? []).filter((x) => x.name !== s(a.name)))],
  undo: ["Take back the assistant's newest change that kept a version; says what happened", "", () => (undoLast((id, at) => library.restore(id, at)) ? w("Undone") : w("Nothing to undo"))],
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
export const ai = system("ai", app, () => ({ key: library.key(), url: library.aiUrl(), model: library.model(), calls: String((readConfig("agent.callsPerDay") as number | undefined) ?? ""), cost: String((readConfig("agent.monthlyCost") as number | undefined) ?? ""), unatt: ((readConfig("agent.unattended") as string[] | undefined) ?? []).join(", "), prompt: userLayer().prompt ?? "", more: !!(library.aiUrl() || library.model() || library.lean()) }));
