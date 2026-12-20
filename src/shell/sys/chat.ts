import { ops, provide, system } from "../capabilities";
import { lazyApp } from "./kit";
const app = lazyApp("chat");

type Engine = typeof import("../../../packages/ai/chat");
// The AI SDK under Ask Utopia is big: its engine (packages/ai/chat.ts) loads when the screen opens (and a few seconds after start-up), not with the first load.
let engine: Engine | undefined, loading: Promise<Engine> | undefined;
const load = () => (loading ??= import("../../../packages/ai/chat").then((m) => (engine = m), (e) => ((loading = undefined), Promise.reject(e)))); // a failed import is not kept: the next try loads again
setTimeout(() => void load(), 3000);
const to = async <T>(f: (e: Engine) => T) => f(await load());

/** `/chat?q=…`: Ask, add, change, install or open anything by chat; risky steps wait for a tap, changes can be undone. Newest answer first, the composer above. */
provide("chat", "The conversation with Ask Utopia: answers with their tool steps, approvals, meters, and the lists that can keep an answer as a note", () => engine?.view() ?? {}, {
  reset: () => void engine?.open(),
  warm: (p) => load().then((e) => e.open(p?.q)), // a first visit loads the engine, then starts clean
});
ops("chat", {
  send: ["Send a message", "text:string", (a) => to((e) => e.send(String(a.text ?? "")))],
  approve: ["Allow or refuse one step that waits for a tap", "id:string ok:boolean", (a) => to((e) => e.act.approve(String(a.id), !!a.ok))],
  allow: ["Allow every step of an answer that waits for a tap", "m:string", (a) => to((e) => e.act.allow(String(a.m)))],
  undo: ["Undo what a step changed", "m:string j:number", (a) => to((e) => e.act.undo(String(a.m), Number(a.j)))],
  cloud: ["Send the next request to your cloud key, or back to this device's AI", "", () => to((e) => e.act.cloud())],
  dictate: ["Say a message", "", () => to((e) => e.act.dictate())],
  speak: ["Read an answer aloud", "m:string", (a) => to((e) => e.act.speak(String(a.m)))],
  make: ["Start Create from an answer and the question before it", "m:string prev:string", (a) => to((e) => e.act.make(String(a.m), String(a.prev)))],
  saving: ["Choose an answer to keep as a note (empty closes the choice)", "m:string", (a) => to((e) => e.act.saving(String(a.m ?? "")))],
  save: ["Keep the chosen answer as a note in a list", "app:string key:string", (a) => to((e) => e.act.save(String(a.app), String(a.key)))],
});
export const chat = system("chat", app);
