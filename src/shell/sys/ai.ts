import { DEVICE, ask, client, defaultModel, onDevice } from "@utopia/ai/ai";
import { cloudAlways, cloudSet } from "@utopia/ai/brain";
import { command } from "../commands";
import { library } from "@utopia/device/device";
import { auditLog, movedOn, undoLast } from "@utopia/runtime/safety";
import { readConfig, writeConfig } from "@utopia/runtime/appsettingsConfig";
import { addSkill, CAP, fits, userLayer } from "@utopia/ai/layers";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
import { locale } from "@utopia/util/say";
import { lazyApp, limit } from "./kit";
const app = lazyApp("ai");
let sure = 0, said = "", builtIn = ""; // the undo point asked about once; the last save's test result; the browser's own model ("" where there's none)
const s = (v: unknown) => String(v ?? ""), now = () => client(library.key().trim(), library.model().trim(), library.aiUrl().trim());

/** Settings › AI: a key, a server address (OpenRouter, LiteLLM, Ollama…), or the browser's built-in model. Tested on save. */
provide("ai", "The AI in use: its status line, the model, the browser's own model, lean mode and whether the cloud always answers", () => {
  const url = library.aiUrl(), dev = url === DEVICE;
  const log = auditLog().slice(0, 8).map((e) => ({ text: `${new Date(e.at).toLocaleString(locale())} · ${e.cap} · ${e.ok ? w("allowed") : w(e.why ?? "refused")}` }));
  return { notes: (userLayer().skills ?? []).map((k) => ({ text: `${k.name}: ${k.description}`, name: k.name })), audit: log, canUndo: auditLog().some((e) => e.undo) ? [{}] : [], lean: library.lean(), own: dev ? [] : [{ model: defaultModel(library.key(), url) }], device: dev ? [{}] : [], builtIn: builtIn && !dev ? [{}] : [], status: said || library.ai()?.name || w("No AI yet: AI features are off"), cloud: cloudSet() ? [cloudAlways() ? { label: w("Always"), variant: "primary", sub: w("The assistant always uses your key or server.") } : { label: w("Auto"), variant: "borderless", sub: w("This device's own AI answers first; your key or server when it can't, or when you tap the cloud in the chat.") }] : [] };
}, { reset: () => void (said = ""), warm: () => onDevice().then((b) => void (builtIn = b)) });
ops("ai", {
  agent: ["Save the assistant's limits: calls a day, monthly cost, and what a job may run unattended (comma-separated)", "calls?:string cost?:string unattended?:string", (a) => {
    const list = s(a.unattended).split(",").map((x) => x.trim()).filter(Boolean);
    writeConfig("agent", { callsPerDay: limit(a.calls), monthlyCost: limit(a.cost), unattended: list.length ? list : undefined });
  }],
  notes: ["Save your own notes for the assistant (added after its built-in rules, up to 4000 characters)", "prompt?:string", (a) => void writeConfig("ai.prompt", fits(s(a.prompt), CAP.prompt))],
  skillAdd: ["Add one of your own skills for the assistant: a kebab-case name, a one-line description and the guide text", "name:string description?:string body:string", (a) => {
    writeConfig("ai.skills", addSkill(userLayer().skills, { name: s(a.name).trim(), description: s(a.description), body: s(a.body) }));
  }],
  skillDrop: ["Remove one of your own skills by name", "name:string", (a) => void writeConfig("ai.skills", (userLayer().skills ?? []).filter((x) => x.name !== s(a.name)))],
  undo: ["Take back the assistant's newest change that kept a version; asks once more when the app was changed since; says what happened", "", () => {
    const u = auditLog().find((e) => e.undo)?.undo;
    if (u && sure !== u.at && movedOn(u)) return (sure = u.at), w("{name} was changed after this. Tap again to undo those changes too.", { name: library.get(u.app)?.name ?? u.app });
    return undoLast((id, at) => library.restore(id, at)) ? w("Undone") : w("Nothing to undo");
  }],
  lean: ["Switch lean (one-tool) mode", "", () => command("one_tool", { on: !library.lean() })],
  cloud: ["Switch between the device's own AI first and the cloud key or server always", "", () => command("cloud_ai", { value: cloudAlways() ? "auto" : "always" })],
  save: ["Save the key, server address and model", "key:string url:string model:string", (a) => {
    library.setKey(s(a.key));
    library.setAiUrl(s(a.url));
    library.setModel(s(a.model));
    said = !now() ? w("AI is off") : s(a.url) === DEVICE && builtIn !== "available" ? w("Downloading the browser's model…") : w("Testing…");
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
