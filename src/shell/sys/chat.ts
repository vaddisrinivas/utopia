import { library } from "@utopia/device/device";
import { wasHanded } from "@utopia/util/handed";
import { ops, provide, system } from "../capabilities";
import { lazyApp } from "./kit";
const app = lazyApp("chat");

type Engine = typeof import("@utopia/device/chat");
// The AI SDK under Ask Utopia is big: its engine (packages/device/chat.ts) loads when the screen opens (and a few seconds after start-up), not with the first load.
let engine: Engine | undefined, loading: Promise<Engine> | undefined;
const load = () => (loading ??= import("@utopia/device/chat").then((m) => (engine = m), (e) => ((loading = undefined), Promise.reject(e)))); // a failed import is not kept: the next try loads again
setTimeout(() => void load().catch(() => {}), 3000); // nobody asked yet: the screen's own load says what failed
const to = async <T>(f: (e: Engine) => T) => f(await load());

/** `/chat?q=…`: Ask, add, change, install or open anything by chat; risky steps wait for a tap, changes can be undone. Newest answer first, the composer above. */
provide("chat", "The conversation with Ask Utopia: answers with their tool steps, approvals, meters, and the lists that can keep an answer as a note", () => engine?.view() ?? {}, {
  reset: (p) => (void (mine = wasHanded(p?.q)), void (typed = mine && library.ai() ? "" : p?.q ?? ""), void engine?.open()),
  warm: (p) => load().then((e) => e.open(mine ? p?.q : undefined)), // a first visit loads the engine, then starts clean
});
let typed = "", mine = false; // the line brought here (`?q=`) by a link, or while there is no AI to send it to: it waits in the box; the line came from Utopia itself
ops("chat", {
  send: ["Send a message; returns the words back when they could not be sent", "text:string", (a) => to(async (e) => { const text = String(a.text ?? ""); const went = await e.send(text); return !went || e.view().error.length ? text : ""; }), "string"],
  approve: ["Allow or refuse one step that waits for a tap", "id:string ok:boolean", (a) => to((e) => e.act.approve(String(a.id), !!a.ok))],
  allow: ["Allow every step of an answer that waits for a tap", "m:string", (a) => to((e) => e.act.allow(String(a.m)))],
  undo: ["Undo what a step changed", "m:string j:number", (a) => to((e) => e.act.undo(String(a.m), Number(a.j)))],
  cloud: ["Send the next request to your cloud key, or back to this device's AI", "", () => to((e) => e.act.cloud())],
  dictate: ["Say a message", "", () => to((e) => e.act.dictate()), "string"],
  speak: ["Read an answer aloud", "m:string", (a) => to((e) => e.act.speak(String(a.m)))],
  make: ["Start Create from an answer and the question before it", "m:string prev:string", (a) => to((e) => e.act.make(String(a.m), String(a.prev)))],
  saving: ["Choose an answer to keep as a note (empty closes the choice)", "m:string", (a) => to((e) => e.act.saving(String(a.m ?? "")))],
  save: ["Keep the chosen answer as a note in a list", "app:string key:string", (a) => to((e) => e.act.save(String(a.app), String(a.key)))],
});
export const chat = system("chat", app, () => ({ text: typed }));
