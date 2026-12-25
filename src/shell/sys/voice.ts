import { router } from "expo-router";
import { toast } from "@utopia/core/ui";
import { trustKey } from "@utopia/device/quick";
import { names, voice, type VoiceAsk, type VoiceDone } from "@utopia/device/voice";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { lazyApp } from "./kit";
const app = lazyApp("voice");

let r: VoiceAsk = { do: "open" }, mine = false, first: VoiceDone | null = null;
const finish = (d: VoiceDone) => (d.open && !d.open.startsWith("voice") ? router.replace(`/${d.open}` as never) : (toast(d.text), router.replace("/")));

/**
 * `utopia://voice/<open|run|add|ask>?app=…&action=…&text=…` (packages/device/voice.ts): Google Assistant's shortcuts and the iPhone's fallback
 * when Utopia wasn't running. Opening goes straight on, a question waits in the assistant's box; a change asks every time, since a link can come from anywhere — unless it
 * carries this device's key (a quick action's link, packages/device/quick.ts), which runs like a tap (a destructive one still asks).
 */
provide("voice", "What an assistant or link asked for (add, run) while it waits for a yes", () => {
  if (!first) return { wait: [{}], ask: [] };
  const { app, action: act, destructive } = names(r);
  return { wait: [], ask: [{ title: r.do === "add" ? w("Add “{text}” to {app}?", { text: r.text, app }) : w("Run {act} in {app}?", { act, app }), label: r.do === "add" ? w("Add it") : w("Run it"), text: r.do === "run" && r.text ? [{ text: w("With “{text}”.", { text: r.text }) }] : [], args: r.do === "run" && Object.keys(r.args ?? {}).length ? [{ text: Object.entries(r.args!).map(([k, v]) => `${k}: ${v}`).join(", ") }] : [], destructive: destructive ? [{}] : [] }] };
}, {
  reset: (p = {}) => {
    const { do: d, app, action, text, key, ...args } = p; // the rest: a shell command's named values (utopia://voice/run?app=shell&action=set_theme&value=dark)
    first = null; mine = !!key && key === trustKey(); // a quick action's own link (launcher shortcut, Routines): runs like a tap
    r = { do: (["open", "run", "add", "ask"].includes(d) ? d : "open") as VoiceAsk["do"], app, action, text, args };
  },
  warm: () => voice(r, mine).then((d) => (d.open?.startsWith("voice") ? void (first = d) : void finish(d))),
});
ops("voice", { go: ["Say yes: run what was asked", "", async () => finish(await voice(r, true, undefined, true))] }); // a person said yes here
export const voiceApp = system("voice", app);
