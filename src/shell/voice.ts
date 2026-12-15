// The native side of voice (packages/device/voice.ts; docs/guide/voice.md): hands the index of apps and actions to modules/utopia-voice when it
// changes, and answers what Siri, Shortcuts or Gemini ask while Utopia runs. On Android it also hands over the glance (packages/device/glance.ts)
// the watch and Android Auto draw, and answers what they send the same way. No module (web, tests, a build without it): nothing happens.
import { requireOptionalNativeModule } from "expo";
import { AppState } from "react-native";
import { probeDevice } from "../../packages/ai/brain";
import { library } from "../../packages/device/device";
import { glance } from "../../packages/device/glance";
import { linkOf, onQuick, withApps } from "../../packages/device/quick";
import { watchAsks, watchGlanceTo } from "./watch";
import { startWatchMail } from "./watchmail";
import type { WatchAsk } from "../../packages/device/watch";
import { voice, voiceIndex, type VoiceAsk, type VoiceDone } from "../../packages/device/voice";
import { BRAND } from "../brand";
import { toast } from "../renderer/ui";
import { t } from "./strings";

type Sub = { remove(): void };
type Native = { setIndex(json: string, scheme: string): void; setGlance?(json: string): void; reply(id: string, json: string): void; addListener(e: "ask", f: (r: { id: string; json: string }) => void): Sub };
const mod = requireOptionalNativeModule<Native>("UtopiaVoice");

/** The assistant's answer (this device's model first, brain.ts), when there is an AI: Siri says it. */
const ai = async (text: string) => (await (await import("./chat")).assistant({ messages: [{ role: "user", content: text }] })?.generate({ prompt: text }))?.text || null; // on demand: the AI SDK stays out of the first load

const carWords = () => ({ today: t("car.today"), apps: t("car.apps"), actions: t("car.actions"), numbers: t("car.numbers"), open: t("car.open"), phone: t("car.phone"), confirm: t("car.confirm"), empty: t("car.empty"), nothing: t("car.nothing") });

let last = "", lastGlance = "";
const write = () => {
  const json = JSON.stringify({ ...voiceIndex(), quick: withApps().map((q) => ({ key: q.key, label: q.label, url: linkOf(q) })) }); // Android: quick actions as launcher shortcuts
  if (json !== last) mod?.setIndex((last = json), BRAND.scheme);
  const g = glance();
  watchGlanceTo(g); // an Apple Watch (WatchConnectivity); no watch module, nothing happens
  const out = { ...g, words: carWords() }, key = JSON.stringify({ ...out, at: 0 }); // the car draws these in the person's language (Android Auto, CarPlay)
  if (mod?.setGlance && key !== lastGlance) mod.setGlance(((lastGlance = key), JSON.stringify(out)));
};

export function startVoice() {
  if (!mod) return () => undefined;
  void probeDevice(); // Apple Intelligence / Gemini Nano: ready before the first ask
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => (clearTimeout(timer), (timer = setTimeout(write, 2000)));
  const offSave = library.onSave(soon), offQuick = onQuick(soon); // a first save follows an install; a rename or new action comes with an update
  const away = AppState.addEventListener("change", (s) => void (s !== "active" && write()));
  const asks = mod.addListener("ask", async ({ id, json }) => {
    const { do: d, app, action, text, args, via, ...named } = JSON.parse(json) as VoiceAsk & Record<string, string>; // a command's own intent sends its values by name
    const car = via === "car"; // Android Auto and CarPlay: their own caller, and what needs a yes waits for the phone
    const done: VoiceDone = await voice({ do: d, app, action, text, args: { ...args, ...named } }, true, ai, false, car ? "car" : "voice").catch((e: Error) => ({ ok: false, text: e.message }));
    if (car && done.ok && done.open?.startsWith("voice/")) done.text = t("car.confirm");
    mod.reply(id, JSON.stringify(done));
    if (AppState.currentState === "active" && !done.open) toast(done.text); // seen when Utopia is in front
  });
  const seen = new Set<string>(); // a watch resends an ask until it hears back, and sends it by the link and the mailbox: run each id once
  const wrist = async ({ id, ...a }: WatchAsk) => {
    if (id && seen.has(id)) return "";
    if (id) { seen.add(id); if (seen.size > 100) seen.delete(seen.values().next().value!); }
    return (await voice(a, true, ai, false, "watch").catch((e: Error) => ({ ok: false, text: e.message }))).text; // a watch is the same person's wrist: run like Siri, as its own caller
  };
  const watch = watchAsks(wrist), alone = startWatchMail(wrist); // over the link, and through the relay's mailbox for a watch on its own
  write();
  return () => (offSave(), offQuick(), away.remove(), asks.remove(), watch(), alone(), clearTimeout(timer));
}
