// The native side of voice (src/utopia/voice.ts; docs/guide/voice.md): hands the index of apps and actions to modules/utopia-voice when it
// changes, and answers what Siri, Shortcuts or Gemini ask while Utopia runs. No module (web, tests, a build without it): nothing happens.
import { requireOptionalNativeModule } from "expo";
import { AppState } from "react-native";
import { assistant } from "../utopia/agent";
import { library } from "../utopia/device";
import { voice, voiceIndex, type VoiceAsk, type VoiceDone } from "../utopia/voice";
import { BRAND } from "../brand";
import { toast } from "../renderer/ui";

type Sub = { remove(): void };
type Native = { setIndex(json: string, scheme: string): void; reply(id: string, json: string): void; addListener(e: "ask", f: (r: { id: string; json: string }) => void): Sub };
const mod = requireOptionalNativeModule<Native>("UtopiaVoice");

/** The assistant's answer, when an AI is set: Siri says it. */
const ai = async (text: string) => (await assistant()?.generate({ prompt: text }))?.text || null;

let last = "";
const write = () => {
  const json = JSON.stringify(voiceIndex());
  if (json === last) return;
  last = json;
  mod?.setIndex(json, BRAND.scheme);
};

export function startVoice() {
  if (!mod) return () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => (clearTimeout(timer), (timer = setTimeout(write, 2000)));
  const offSave = library.onSave(soon); // a first save follows an install; a rename or new action comes with an update
  const away = AppState.addEventListener("change", (s) => void (s !== "active" && write()));
  const asks = mod.addListener("ask", async ({ id, json }) => {
    const done: VoiceDone = await voice(JSON.parse(json) as VoiceAsk, true, ai).catch((e: Error) => ({ ok: false, text: e.message }));
    mod.reply(id, JSON.stringify(done));
    if (AppState.currentState === "active" && !done.open) toast(done.text); // seen when Utopia is in front
  });
  write();
  return () => (offSave(), away.remove(), asks.remove(), clearTimeout(timer));
}
