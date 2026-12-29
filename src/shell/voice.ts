// The native side of voice (packages/device/voice.ts; docs/guide/voice.md): hands the index of apps and actions to modules/utopia-voice when it
// changes, and answers what Siri, Shortcuts or Gemini ask while Utopia runs. On Android it also hands over the glance (packages/device/glance.ts)
// the watch and Android Auto draw, and answers what they send the same way. No module (web, tests, a build without it): nothing happens.
import { requireOptionalNativeModule } from "expo";
import { AppState } from "react-native";
import { probeDevice } from "@utopia/ai/brain";
import { router } from "expo-router";
import { tell } from "@utopia/native/reminders";
import { library } from "@utopia/device/device";
import { resolveIcon } from "@utopia/device/home";
import { glyphChar } from "@utopia/ui/glyph";
import { isAndroid } from "@utopia/util/platform";
import { glance } from "@utopia/device/glance";
import { linkOf, onQuick, withApps } from "@utopia/device/quick";
import { watchAsks, watchGlanceTo } from "@utopia/device/watchLink";
import { startWatchMail } from "@utopia/device/watchPost";
import { askSeen, once, type WatchAsk } from "@utopia/device/watch";
import { findApp, voice, voiceIndex, type VoiceAsk, type VoiceDone } from "@utopia/device/voice";
import { BRAND } from "@utopia/util/brand";
import { ls } from "@utopia/util/store";
import { mayShow } from "@utopia/runtime/shut";
import { onRules } from "@utopia/net/rules";
import { withoutWork } from "@utopia/ai/ai";
import { PHONE_FIND, SWEPT } from "@utopia/sync/osSearch";
import { desktop } from "@utopia/sync/desktop";
import { toast } from "@utopia/core/ui";
import { carHeld, carWords } from "../parts/car";
import { said, w } from "./strings/localize";
import { onLocks } from "@utopia/sync/applock";

type Sub = { remove(): void };
type Native = { setIndex(json: string, scheme: string): void; setGlance?(json: string, watch: string): void; reply(id: string, json: string): void; addListener(e: "ask", f: (r: { id: string; json: string }) => void): Sub };
const mod = requireOptionalNativeModule<Native>("UtopiaVoice");

/** The assistant's answer (this device's model first, brain.ts), when there is an AI: Siri says it. */
const ai = (text: string) => withoutWork(async () => (await import("@utopia/device/chat")).answer(text)); // without a managed workspace's apps: what is said aloud is out of Utopia. On demand: the AI SDK stays out of the first load

/** Android's launcher is handed an app's icon as something it can draw (the icon font's letter, or an emoji) and the app's colour. */
const drawn = <A extends { id: string; icon?: string }>(a: A) => {
  const p = isAndroid() ? library.get(a.id) : null, l = p && resolveIcon(p), name = l?.glyph ?? l?.emoji ?? "";
  return l ? { ...a, icon: glyphChar(name) || name, ...(l.color && { color: l.color }) } : a;
};

let last = "", lastGlance = "";
const write = () => {
  const index = voiceIndex(), json = JSON.stringify({ ...index, apps: index.apps.map(drawn), quick: withApps().filter((q) => (mayShow(q.ask.app ?? "", "kept") || !(q.ask.text || Object.keys(q.ask.args ?? {}).length))).map((q) => ({ key: q.key, label: q.label, url: linkOf(q) })) }); // Android: quick actions as launcher shortcuts; not one that carries values for an app that may not be shown there
  if (json !== last) mod?.setIndex((last = json), BRAND.scheme);
  const wrist = glance(20, true), far = { ...wrist, words: carWords() }; // drawn in the person's language (Android Auto, CarPlay)
  watchGlanceTo(wrist); // an Apple Watch (WatchConnectivity); no watch module, nothing happens
  const key = JSON.stringify({ ...far, at: 0 });
  if (mod?.setGlance && key !== lastGlance) mod.setGlance(((lastGlance = key), JSON.stringify(far)), JSON.stringify(far)); // the car's, a file on this phone, and a Wear OS watch's: both without a managed workspace's apps
};

/** What a car or a watch leaves for the phone, a step that needs a yes or a question: a notification that opens it; the confirm screen itself when Utopia is in front. */
const onPhone = (d: VoiceDone, app?: string) => {
  const yes = d.open?.startsWith("voice/");
  if (d.ok && yes && AppState.currentState === "active") router.push(`/${d.open}` as never);
  else if (d.ok && (yes || d.open?.startsWith("chat"))) tell(d.text, d.open, findApp(app ?? "")?.utopia.id);
  return d;
};

/** What Siri or the car says aloud and the system shows: of a locked app or a managed workspace's no word of an entry. `app` as an id or as said. */
const aloud = (d: VoiceDone, app = ""): VoiceDone => (mayShow(findApp(app)?.utopia.id ?? "", "kept") ? d : { ...d, text: d.ok && d.open == null ? w("Done") : w("Open it to see") });

export function startVoice() {
  if (ls().getItem(PHONE_FIND)) void import("@utopia/native/phoneSearch").then((m) => m.startPhoneSearch()); // ADR 0169: only while a switch is, or was, on
  if (!ls().getItem(SWEPT)) void desktop(); // the Mac app's first start of 2.8.8: its old Spotlight rows go (ADR 0169); phones never had any
  if (!mod) return () => undefined;
  if (isAndroid()) void import("@utopia/native/useCover").then((m) => m.coverAtStart());
  void probeDevice(); // Apple Intelligence / Gemini Nano: ready before the first ask
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => (clearTimeout(timer), (timer = setTimeout(write, 2000)));
  const offSave = library.onSave(soon), offQuick = onQuick(soon), offRules = onRules(write), offLocks = onLocks(write); // a first save follows an install; a rename or new action comes with an update
  const away = AppState.addEventListener("change", (s) => void (s !== "active" && write()));
  const repeat = askSeen({ get: (k) => ls().getItem(k), set: (k, v) => ls().setItem(k, v) }); // a watch resends until it hears back
  const asks = mod.addListener("ask", async ({ id, json }) => {
    const { do: d, app, action, text, args, via, ...named } = JSON.parse(json) as VoiceAsk & Record<string, string>; // a command's own intent sends its values by name
    const car = via === "car"; // Android Auto and CarPlay: their own caller, and what needs a yes waits for the phone
    if (via === "watch") {
      if (repeat(named.id ?? "")) return void mod.reply(id, JSON.stringify({ ok: true, text: "" }));
      delete named.id;
    }
    const done: VoiceDone = await voice({ do: d, app, action, text, args: { ...args, ...named } }, true, ai, false, car ? "car" : "voice").catch((e) => ({ ok: false, text: said(e, false) }));
    const held = car && onPhone(aloud(done, app), app).ok && carHeld(done);
    if (held) return void mod.reply(id, JSON.stringify(held));
    mod.reply(id, JSON.stringify(aloud(done, app)));
    if (AppState.currentState === "active" && !done.open) toast(done.text); // seen when Utopia is in front
  });
  const wrist = once(async ({ id: _id, ...a }: WatchAsk) => onPhone(await voice(a, true, ai, false, "watch").catch((e) => ({ ok: false, text: said(e, false) })), a.app).text, repeat); // each id once (a watch resends); the same person's wrist, run like Siri, as its own caller
  const watch = watchAsks(wrist), alone = startWatchMail(wrist); // over the link, and through the relay's mailbox for a watch on its own
  write();
  return () => (offSave(), offQuick(), offRules(), offLocks(), away.remove(), asks.remove(), watch(), alone(), clearTimeout(timer));
}
