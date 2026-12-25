// A recording turned into text (native transcribe) with the phone's own speech recognition, on the device unless the app says `cloud: true`. iPhone and iPad read the file as it is; Android 13 and newer gets
// it as raw sound (modules/utopia-device). A browser has nothing for files.
import { UserError, speechTag } from "@utopia/util/say";
import { isAndroid } from "@utopia/util/platform";
import type { Call } from "./registry";
import { argText, driver, openable } from "./deviceModule";
import { until } from "./until";

const LIMIT = 15 * 60_000;
type Heard = { transcript: string; isFinal: boolean };
/** Final results are pieces in a row; an unfinished one counts only when nothing final follows it. */
export const joinPieces = (all: Heard[]) => all.filter((e, i) => e.isFinal || i === all.length - 1).map((e) => e.transcript.trim()).filter(Boolean).join(" ");

export const ops = {
  transcribe: async (c: Call) => {
    const uri = argText(c, "uri");
    if (!uri) throw new UserError("Choose a recording first");
    if (c.web) throw new UserError("A browser can't turn a recording into text: open Utopia on your phone");
    const { ExpoSpeechRecognitionModule: STT } = await import("expo-speech-recognition"), { File } = await import("expo-file-system"), { Platform } = await import("react-native"), m = driver.device();
    if (!STT.isRecognitionAvailable()) throw new UserError("Speech recognition isn't available on this device");
    if (isAndroid() && (Number(Platform.Version) < 33 || !m?.decodeAudio)) throw new UserError("Turning a recording into text needs Android 13 or newer");
    if (!(await STT.requestPermissionsAsync()).granted) throw new UserError("Speech recognition is turned off for Utopia in Settings");
    if ((await STT.getStateAsync()) !== "inactive") throw new UserError("Utopia is already listening: try again in a moment");
    const src = await openable(uri), pcm = isAndroid() ? await m!.decodeAudio!(src) : null;
    try {
      const heard: Heard[] = [];
      const text = await until(c.app, "transcribe", "microphone", LIMIT, () => { throw new UserError("That recording took too long to read"); }, (done: (t: string) => void, fail) => {
        const subs = [
          STT.addListener("result", (e) => void heard.push({ transcript: e.results[0]?.transcript ?? "", isFinal: e.isFinal })),
          STT.addListener("error", (e) => (e.error === "no-speech" ? done(joinPieces(heard)) : fail(e.error === "language-not-supported" ? new UserError("This phone can't read that language without a network") : new Error(e.message)))),
          STT.addListener("end", () => done(joinPieces(heard))),
        ];
        STT.start({ lang: String(c.a.lang ?? speechTag()), interimResults: false, continuous: true, addsPunctuation: true, requiresOnDeviceRecognition: c.a.cloud !== true,
          audioSource: pcm ? { uri: pcm.uri, audioChannels: 1, sampleRate: pcm.sampleRate } : { uri: src } });
        return () => (subs.forEach((s) => s.remove()), STT.abort());
      });
      return text === undefined ? undefined : { text };
    } finally {
      if (pcm) { const f = new File(pcm.uri); if (f.exists) f.delete(); } // the raw sound of what was said doesn't stay
    }
  },
};
