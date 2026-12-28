// Ask Utopia, the engine behind the `chat` capability (src/shell/sys/chat.ts): the AI SDK's chat loop on this device, with every answer's tool steps,
// approvals, brain and meter. Loaded a moment after start-up (the AI SDK is big), not with the app's first load.
import { Chat } from "@ai-sdk/react";
import { DirectChatTransport, getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, type ChatTransport, type UIMessage } from "ai";
import { router } from "expo-router";
import { screenApp } from "@utopia/ai/genui";
import { assistant, asking, lastBrain, refused, reversible, type Changed } from "@utopia/ai/agent";
import { cloudAlways, cloudSet, probeDevice } from "@utopia/ai/brain";
import { library } from "@utopia/util/libraryPort";
import { native } from "@utopia/util/nativePort";
import { meter, meterText, type Meter } from "@utopia/ai/freehand";
import { addSpend, spendOf, spendText } from "@utopia/runtime/spend";
import { movedOn, overSpent, type Points } from "@utopia/runtime/safety";
import { howToFix } from "@utopia/util/failure";
import { createRoute, noteTargets, saveNote } from "./saveAnswer";
import { toast } from "@utopia/util/toast";
import { tell } from "@utopia/util/changes";
import { w } from "@utopia/util/say";

/** A fresh assistant per message, so apps installed mid-chat bring their actions; its words pick its tools and its brain. Each answer carries its meter: tokens, cost, time. */
let cloudNow = false, t0 = 0, saving = "", asked = false, doubt = "", points: Points = new Map(); // the Cloud switch (this request goes to your cloud key); the answer being saved as a note; the opening line was sent; the step whose Undo waits for a yes; this message's undo points
const cloudModel = () => (lastBrain?.where === "cloud" ? library.model() || lastBrain.ai.name : "");
/** Why a cloud model may not answer now (the monthly limit); this device's own costs nothing. */
const tooDear = () => (lastBrain?.where === "cloud" ? overSpent() : null);
const metered = { messageMetadata: ({ part }: { part: { type: string; totalUsage?: object } }) => part.type === "start" ? ((t0 = Date.now()), undefined) : part.type === "finish" ? { meter: meter(part.totalUsage ?? {}, cloudModel(), Date.now() - t0) } : undefined };
export const NO_AI = "No AI"; // the one error a send without an AI throws; howToFix says it in plain words
const transport: ChatTransport<UIMessage> = { sendMessages: (o) => { const agent = assistant({ messages: o.messages, cloud: cloudNow, points }), no = agent ? tooDear() : NO_AI; if (!agent || no) return Promise.reject(new Error(no!)); return new DirectChatTransport({ agent, ...(metered as object) }).sendMessages(o as never); }, reconnectToStream: async () => null };
const brains = new Map<string, string>(); // answer id → which brain gave it
const said = (m?: UIMessage) => (m?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join("").trim();
const meterOf = (m: UIMessage) => (m.metadata as { meter?: Meter } | undefined)?.meter;
/** A show_screen answer's screen, ready for AppPreview (empty for any other step). */
const shown = (out: unknown) => { const s = typeof out === "object" && out ? (out as { screen?: Parameters<typeof screenApp>[0] }).screen : undefined; return s ? screenApp(s) : ""; };
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
const waiting = (m: UIMessage) => m.parts.flatMap((p) => (isToolUIPart(p) && p.state === "approval-requested" ? [p] : []));

const make = () => {
  const c = new Chat<UIMessage>({ transport, sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: ({ message }) => { const m = meterOf(message); if (m) addSpend(m); if (lastBrain) brains.set(message.id, lastBrain.label); } });
  for (const on of ["~registerMessagesCallback", "~registerStatusCallback", "~registerErrorCallback"] as const) c[on](tell); // the screen reads again as it streams
  return c;
};
let chat = make();
const find = (id: string) => chat.messages.find((m) => m.id === id)!;
const busy = () => chat.status === "submitted" || chat.status === "streaming";

/** What the screen shows, newest answer first (the composer is above the list). */
export const view = () => {
  const msgs = chat.messages, key = !!assistant();
  return {
    noKey: one(!key || (chat.error && !cloudSet()), {}), start: one(key && !msgs.length, {}), thinking: one(busy() && !chat.error, {}), error: chat.error ? [{ text: howToFix(chat.error, true) }] : [],
    spend: one(msgs.length && spendOf().requests, { text: w("This month on your key: {text}", { text: spendText(spendOf()) }) }),
    cloud: one(cloudSet() && !cloudAlways(), { label: cloudNow ? "Use this device's AI" : "Use your cloud AI for this", variant: cloudNow ? "primary" : "borderless" }),
    rows: msgs.map((m, i) => ({
      id: m.id, mine: one(m.role === "user" && said(m), { said: said(m) }), theirs: one(m.role !== "user" && said(m), { id: m.id, said: said(m) }),
      steps: m.parts.flatMap((p, j) => {
        if (!isToolUIPart(p)) return [];
        const name = getToolName(p).replace(/_/g, " "), out = p.state === "output-available" ? (p.output as Changed | string) : null, n = waiting(m).length, back = typeof out === "object" && out ? [out.undo ?? []].flat() : [];
        return [p.state === "approval-requested"
          ? { screen: [], ask: [{ id: p.approval.id, text: asking(getToolName(p), p.input), note: { undo: w("You can undo this."), away: w("This can't be undone here."), outside: w("This changes an outside service: undoing it means making a change there.") }[reversible(getToolName(p))], many: one(n > 1, { m: m.id, label: w("Allow all {n}", { n }) }) }], text: "", undo: [] }
          : { ask: one(doubt === `${m.id}/${j}`, { id: doubt, text: w("{name} was changed after this. Undo takes those changes back too.", { name: back.filter(movedOn).map((u) => library.get(u.app)?.name ?? u.app).join(", ") }), note: "", many: [] }), screen: one(shown(out), { app: shown(out) }), text: p.state === "output-error" ? w("{name} failed", { name }) : p.state === "output-denied" ? w("{name} skipped", { name }) : typeof out === "object" && out ? out.text : w("Used {name}", { name }), undo: one(back.length && doubt !== `${m.id}/${j}`, { m: m.id, j }) }];
      }),
      brain: m.role === "assistant" && brains.get(m.id) ? [{ text: brains.get(m.id) }] : [], meter: meterOf(m) ? [{ text: meterText(meterOf(m)!) }] : [],
      actions: one(m.role === "assistant" && said(m), { m: m.id, prev: said(msgs[i - 1]) }),
    })).reverse(),
    saveTo: one(saving, { targets: noteTargets(said(find(saving))).map((x) => ({ m: saving, app: x.app.utopia.id, key: x.key, title: x.app.name, sub: x.key, icon: x.app.utopia.icon ?? "", label: w("Save to {name} {key}", { name: x.app.name, key: x.key }) })), none: one(!noteTargets(said(find(saving))).length, {}) }),
  };
};

export const send = async (text: string) => { if (!text.trim() || busy()) return false; points = new Map(); await chat.sendMessage({ text: text.trim() }); return true; }; // false: not taken, the box gets the words back
/** A new visit: nothing of the last one, then the line handed over from Home or Siri (handed.ts) goes straight on, once. */
export const open = (q?: string) => { chat = make(); saving = ""; cloudNow = false; asked = false; doubt = ""; void probeDevice().then(tell); if (q) void start(q); };
const start = async (q: string) => { if (asked || !assistant()) return; asked = true; await send(q); };
const undos = (m: string, j: number) => { const p = find(m).parts[j]; return isToolUIPart(p) && p.state === "output-available" ? [(p.output as Changed).undo ?? []].flat() : []; };
const restore = (m: string, j: number) => undos(m, j).forEach((u) => library.restore(u.app, u.at));
/** One question from Siri, a watch or a car: the answer to say, or null when nothing was done and the chat should take it. Once something changed or waits for a yes, the words are never sent again: it says what was done and what is left. */
export const answer = async (text: string): Promise<string | null> => {
  const agent = assistant({ messages: [{ role: "user", content: text }] }), no = agent && tooDear(), at = Date.now(), done: string[] = [];
  if (!agent || no) return no;
  let left = false;
  const r = await agent.generate({ prompt: text, onStepFinish: (s) => {
    addSpend(meter(s.usage, cloudModel(), Date.now() - at));
    for (const p of s.content) if (p.type === "tool-approval-request") left = true; else if (p.type === "tool-result" && (p.output as Changed | null)?.ok) done.push((p.output as Changed).text);
  } }).catch(() => void (left = done.length > 0));
  return [r?.text || done.join(". "), left ? w("The rest is not done yet: ask for it in Utopia.") : ""].filter(Boolean).join(" ") || null;
};
export const act = {
  approve: (id: string, approved: boolean) => {
    if (id === doubt) { doubt = ""; const [m, j] = id.split("/"); return void (approved && restore(m, Number(j))); }
    if (!approved) for (const p of chat.messages.flatMap(waiting)) if (p.approval.id === id) refused(getToolName(p), p.input);
    void chat.addToolApprovalResponse({ id, approved });
  },
  allow: (m: string) => waiting(find(m)).forEach((p) => void chat.addToolApprovalResponse({ id: p.approval.id, approved: true })),
  undo: (m: string, j: number) => void (undos(m, j).some(movedOn) ? (doubt = `${m}/${j}`) : restore(m, j)), // changed since, by hand or by sync: a yes first
  cloud: () => void (cloudNow = !cloudNow),
  dictate: async () => { try { const heard = String((await native("dictate", {})) ?? ""); return !heard || (await send(heard)) ? "" : heard; } catch (e) { toast(howToFix(e)); } return ""; }, // a mic that fails says why in plain words, never the raw error
  speak: (m: string) => void native("speak", said(find(m))),
  make: (m: string, prev: string) => router.push(createRoute(prev, said(find(m)))),
  saving: (m: string) => void (saving = m),
  save: (app: string, key: string) => { const a = library.get(app); if (a) toast(w("Saved to {p1}", { p1: saveNote(a, key, said(find(saving))) })); saving = ""; },
};
