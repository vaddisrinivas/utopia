import { byRecord } from "@utopia/sync/conflicts";
import { diagnose, reminders, type Reminder } from "@utopia/native/reminders";
import { DAY_CAP, type Source } from "@utopia/device/attention";
import { library } from "@utopia/device/device";
import { mayOpen } from "@utopia/net/rules";
import { isShut } from "@utopia/runtime/shut";
import { hushed } from "@utopia/device/modes";
import { tell } from "@utopia/util/changes";
import { readJson, writeJson } from "@utopia/util/store";
import { toast } from "@utopia/util/toast";
import { ops, provide, system } from "../capabilities";
import { waitingRows } from "./agents";
import { makeRequests } from "@utopia/sync/requests";

import { w, nm } from "../strings/localize"; import { plain } from "@utopia/util/say";
import { ago as agoText, locale } from "../strings";
import { lazyApp } from "./kit";
const app = lazyApp("inbox");
const ago = agoText;

/** Why a note is here, in words: who set it and when it was due. */
const wise = (s: Source | undefined, name: string) => {
  if (!s) return "";
  const due = s.due ? new Date(s.due).toLocaleString(locale()) : "";
  if (s.kind === "reminder") return s.repeat ? w("Why now: {name} set this to repeat ({repeat}); this one was due {due}", { name, repeat: s.repeat, due }) : w("Why now: {name} set this reminder for {due}", { name, due });
  return s.kind === "workflow" ? w("Why now: your workflow ran") : s.kind === "schedule" ? w("Why now: {name} ran on its schedule", { name }) : "";
};
/** What is in the way of a reminder, in words (attention.ts whyNot's codes). */
const reason = (c: string) => c === "off" ? w("Notifications are turned off for Utopia in your device settings.") : c === "unsupported" ? w("This device can't show notifications.") : c === "quiet" ? w("A quiet mode is holding notifications back.")
  : c === "never" ? w("It was never handed to your device: open Utopia once so it can be planned.") : c === "capped" ? w("Over today's limit of {cap} interruptions: it waits here instead.", { cap: DAY_CAP })
  : c === "digest" ? w("Marked low priority: it comes in the day's summary, and here.") : w("Its time has passed.");
/** An app closed on this device, or locked: what came out of it says so instead of its words. */
const closed = (id: string) => { const a = library.get(id); return a && isShut(id) ? w("{name} is closed on this device", { name: nm(a) }) : ""; };
let seen = 0; // when the inbox was looked at before this time: what came since says New
/** When a note came, New in front of it if that was after the last look; and the reminder it opens at. */
const came = (at: number) => [at > seen && w("New"), ago(at)].filter(Boolean).join(" · "), entryOf = (s?: Source) => (s?.kind === "reminder" ? s.id?.replace(/(~snooze)+$/, "") : undefined);
let coming: { r: Reminder; lines: { text: string }[] }[] = []; // the reminders still to come and why one might not (async: read when the inbox opens)

/** `/inbox`: one inbox for every app, reminders they set and what your workflows did; opening it marks them seen (home's badge). Each says why it came, and the reminders still to come say why one might not. */
provide("inbox", "What apps and workflows left in the inbox, the conflicts waiting, and the reminders still to come (opening it marks them seen)", () => {
    const notes = library.inbox().map((x) => { const a = library.get(x.app), shut = (x.src || !mayOpen(x.app)) && closed(x.app) /* what Utopia itself says about a locked app stays */, n = shut ? { app: x.app, at: x.at, title: shut, body: "", src: undefined } : x; return { icon: a?.utopia.icon ?? "", color: a?.utopia.color ?? "", title: n.title, body: n.body ? [{ text: plain(n.body) }] : [], why: wise(n.src, a ? nm(a) : n.app) ? [{ text: wise(n.src, a ? nm(a) : n.app) }] : [], ago: came(n.at), open: a ? [{ app: n.app, entry: entryOf(n.src), label: w("Open {name}: {title}", { name: a.name, title: n.title }) }] : [] }; });
    const n = byRecord(library.conflicts().filter((c) => !c.done)).length;
    const waiting = waitingRows(), asked = makeRequests(globalThis.localStorage).list().filter((r) => r.status === "open" || r.status === "conflict");
    return { requests: asked.map((r) => ({ id: r.id, title: w("{from} asks to change {record}", { from: r.from, record: `${nm(library.get(r.app), r.app)} · ${r.record}` }), body: closed(r.app) || Object.entries(r.change).map(([k, v]) => `${k}: ${v === null ? w("(remove)") : String(v)}`).join(", ") })), waiting, waitHead: waiting.length ? [{}] : [], conflicts: n ? [{ text: n === 1 ? w("Two devices changed the same thing. Both versions are kept until you choose.") : w("{n} things were changed on two devices. Both versions are kept until you choose.", { n }), label: w("Review conflicts") }] : [], notes, empty: notes.length || waiting.length || asked.length ? [] : [{}], any: notes.length ? [{}] : [], coming: coming.map(({ r, lines }) => ({ head: `${closed(r.app) || r.title} · ${nm(library.get(r.app), r.app)} · ${new Date(r.at).toLocaleString(locale())}`, lines })) };
}, { warm: async () => {
    seen = Number(readJson("utopia:inboxSeen", 0)) || 0;
    writeJson("utopia:inboxSeen", Date.now());
    coming = await Promise.all(reminders().sort((x, y) => x.at - y.at).slice(0, 8).map(async (r) => {
      const why = await diagnose(r, hushed(r.app, r.urgency)).catch(() => []);
      return { r, lines: (why.length ? why.map(reason) : [w("Nothing is in the way.")]).map((text) => ({ text })) };
    }));
} });
ops("inbox", { clear: ["Clear the inbox; its toast has Undo", "", () => {
  const was = library.inbox().reverse(), had = library.ids(); // oldest first: each goes back in front of the ones before it
  const gone = (id: string) => had.includes(id) && !library.ids().includes(id) && !library.trash().some((x) => x.id === id); // erased meanwhile: its words stay gone
  library.clearInbox();
  toast(w("Cleared"), () => (was.forEach((n) => gone(n.app) || library.note(n, n.at)), tell()));
}] });
export const inbox = system("inbox", app);
