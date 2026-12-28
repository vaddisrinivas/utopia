// NFC tags (native `nfc`): react-native-nfc-manager on phones, Web NFC in Android Chrome. One tag is waited for at a time, for 30 s at most;
// {cancel: true}, leaving the app's screen, or the app going to the background ends the wait, and a tag held after that is left alone.
import { UserError, w } from "@utopia/util/say";
import { hold } from "@utopia/util/held";
import { unutf8 } from "@utopia/util/bytes";
import { wait } from "@utopia/util/waiting";
import { defineNative, type Call } from "./registry";
import { isAndroid, isIOS } from "@utopia/util/platform";

/** Where the phone library comes from (a test swaps it); loaded on first use, as a browser has no use for it. */
export const driver = { nfc: () => import("react-native-nfc-manager") };
const WAIT = 30_000;
let waiting: AbortController | null = null;

async function session(app: string, prompt: string, work: (ended: AbortSignal) => Promise<unknown>): Promise<unknown> {
  if (waiting) throw new UserError("Already waiting for a tag");
  const ac = (waiting = new AbortController());
  let late = false;
  const ended = new Promise<undefined>((done, fail) => ac.signal.addEventListener("abort", () => (late ? fail(new UserError("No tag was found in 30 seconds")) : done(undefined))));
  const timer = setTimeout(() => ((late = true), ac.abort()), WAIT);
  const shown = isIOS() ? () => undefined : wait(prompt, () => ac.abort()); // an iPhone draws its own
  const drop = hold(app, "nfc", "nfc", () => ac.abort());
  let away: { remove(): void } | undefined;
  try {
    const { AppState } = await import("react-native");
    away = AppState.addEventListener("change", (s) => void (s === "background" && ac.abort()));
    return await Promise.race([work(ac.signal), ended]);
  } finally {
    clearTimeout(timer);
    shown();
    drop();
    away?.remove();
    waiting = null;
    ac.abort(); // stops the reader, whatever happened
  }
}

type Reader = { scan(o: { signal: AbortSignal }): Promise<void>; write(m: unknown, o: { signal: AbortSignal }): Promise<void>; onreading: (e: { serialNumber: string; message: { records: { data: DataView }[] } }) => void; onreadingerror: () => void };

/** What a record says: a text and a link have a form of their own, a contact card or an app's record is plain text. */
const recordText = ({ uri, text }: Awaited<ReturnType<typeof driver.nfc>>["Ndef"], rec: { type: unknown; payload: unknown }) => {
  const type = String.fromCharCode(...(rec.type as number[])), bytes = Uint8Array.from(rec.payload as number[]);
  return type === "U" ? uri.decodePayload(bytes) : type === "T" ? text.decodePayload(bytes) : unutf8(bytes);
};
defineNative("nfc", { run: async ({ a, web, app }: Call) => {
  // write: "<text or url>" writes a tag; otherwise hold a tag to read → {id, text} (text records and links).
  // A url like utopia://run/<app>/<action> written here opens Utopia and runs it through the action links (same consent).
  if (a.cancel) return void waiting?.abort();
  const toWrite = a.write != null ? String(a.write) : undefined;
  const isUri = (s: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(mailto|tel|sms|geo):/i.test(s);
  const prompt = String(a.prompt ?? (toWrite !== undefined ? w("Hold a tag to write it") : w("Hold a tag near the phone")));
  if (web) {
    const R = (globalThis as unknown as { NDEFReader?: new () => Reader }).NDEFReader;
    if (!R) throw new UserError("NFC isn't available in this browser");
    return session(app, prompt, async (signal) => {
      const r = new R();
      if (toWrite !== undefined) return void (await r.write(isUri(toWrite) ? { records: [{ recordType: "url", data: toWrite }] } : toWrite, { signal }));
      await r.scan({ signal });
      return new Promise((done, fail) => {
        r.onreading = (e) => done({ id: e.serialNumber, text: e.message.records[0] ? new TextDecoder().decode(e.message.records[0].data) : "" });
        r.onreadingerror = () => fail(new UserError("Couldn't read that tag"));
      });
    });
  }
  return session(app, prompt, async (ended) => {
    const N = await driver.nfc();
    if (!(await N.default.isSupported())) throw new UserError("This phone has no NFC");
    await N.default.start();
    if (isAndroid() && !(await N.default.isEnabled())) throw new UserError("NFC is off: turn it on in Settings");
    if (ended.aborted) return undefined;
    ended.addEventListener("abort", () => void N.default.cancelTechnologyRequest().catch(() => undefined)); // fails when nothing is being waited for
    await N.default.requestTechnology(N.NfcTech.Ndef, { alertMessage: prompt });
    if (ended.aborted) return undefined;
    if (toWrite !== undefined) {
      const msg = N.Ndef.encodeMessage([isUri(toWrite) ? N.Ndef.uriRecord(toWrite) : N.Ndef.textRecord(toWrite)]);
      if (!msg) throw new UserError("Couldn't build that tag");
      await N.default.writeNdefMessage(msg);
      return "written";
    }
    const tag = await N.default.getTag(), rec = tag?.ndefMessage?.[0];
    return { id: tag?.id ?? "", text: rec ? recordText(N.Ndef, rec) : "" };
  });
} });
