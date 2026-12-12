// The native side of voice (src/utopia/voice.ts; docs/guide/voice.md): hands the index of apps and actions to modules/utopia-voice when it
// changes, and answers what Siri, Shortcuts or Gemini ask while Utopia runs. On Android it also hands over the glance (src/utopia/glance.ts)
// the watch and Android Auto draw, and answers what they send the same way. No module (web, tests, a build without it): nothing happens.
import { requireOptionalNativeModule } from "expo";
import { AppState } from "react-native";
import { probeDevice } from "../utopia/brain";
import { library } from "../utopia/device";
import { glance } from "../utopia/glance";
import { linkOf, onQuick, withApps } from "../utopia/quick";
import { voice, voiceIndex, type VoiceAsk, type VoiceDone } from "../utopia/voice";
import { BRAND } from "../brand";
import { toast } from "../renderer/ui";

type Sub = { remove(): void };
type Native = { setIndex(json: string, scheme: string): void; setGlance?(json: string): void; reply(id: string, json: string): void; addListener(e: "ask", f: (r: { id: string; json: string }) => void): Sub };
const mod = requireOptionalNativeModule<Native>("UtopiaVoice");

/** The assistant's answer (this device's model first, brain.ts), when there is an AI: Siri says it. */
const ai = async (text: string) => (await (await import("./Chat")).assistant({ messages: [{ role: "user", content: text }] })?.generate({ prompt: text }))?.text || null; // on demand: the AI SDK stays out of the first load

let last = "", lastGlance = "";
const write = () => {
  const json = JSON.stringify({ ...voiceIndex(), quick: withApps().map((q) => ({ key: q.key, label: q.label, url: linkOf(q) })) }); // Android: quick actions as launcher shortcuts
  if (json !== last) mod?.setIndex((last = json), BRAND.scheme);
  if (!mod?.setGlance) return;
  const g = glance(), key = JSON.stringify({ ...g, at: 0 });
  if (key !== lastGlance) mod.setGlance(((lastGlance = key), JSON.stringify(g)));
};

export function startVoice() {
  if (!mod) return () => undefined;
  void probeDevice(); // Apple Intelligence / Gemini Nano: ready before the first ask
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => (clearTimeout(timer), (timer = setTimeout(write, 2000)));
  const offSave = library.onSave(soon), offQuick = onQuick(soon); // a first save follows an install; a rename or new action comes with an update
  const away = AppState.addEventListener("change", (s) => void (s !== "active" && write()));
  const asks = mod.addListener("ask", async ({ id, json }) => {
    const { do: d, app, action, text, args, ...named } = JSON.parse(json) as VoiceAsk & Record<string, string>; // a command's own intent sends its values by name
    const done: VoiceDone = await voice({ do: d, app, action, text, args: { ...args, ...named } }, true, ai).catch((e: Error) => ({ ok: false, text: e.message }));
    mod.reply(id, JSON.stringify(done));
    if (AppState.currentState === "active" && !done.open) toast(done.text); // seen when Utopia is in front
  });
  write();
  return () => (offSave(), offQuick(), away.remove(), asks.remove(), clearTimeout(timer));
}
