// Several records on an NFC tag at once (native nfcWrite): links, text, a phone number, a mail address, a place, a contact card, a Wi-Fi login, an Android app; and locking the tag for good. Phones, and Chrome on
// Android. The `nfc` native reads, and writes one text or link. The wait ends after 30 s, when the app's screen closes or goes to the background, or with {cancel: true}.
import { UserError, w } from "@utopia/util/say";
import { utf8 } from "@utopia/util/bytes";
import { isAndroid } from "@utopia/util/platform";
import type { Call } from "./registry";
import { driver } from "./nfc";
import { until } from "./until";
import { appMistake } from "./appMistake";

export type Rec = { kind: "text"; text: string; lang: string } | { kind: "url"; url: string } | { kind: "mime"; mime: string; data: Uint8Array } | { kind: "app"; pkg: string };
const LINK: Record<string, (v: string) => string> = { phone: (v) => `tel:${v.replace(/[^\d+]/g, "")}`, sms: (v) => `sms:${v.replace(/[^\d+]/g, "")}`, email: (v) => `mailto:${v}`, geo: (v) => `geo:${v.replace(/\s+/g, "")}` }, SCHEME = /^[a-z][a-z0-9+.-]*:\S/i;
/** A Wi-Fi login as phones read it from a tag (Wi-Fi Simple Configuration: type, length, value): the name, WPA2 with AES or open, the password. */
export function wifi(ssid: string, password: string): Uint8Array {
  const tlv = (type: number, v: ArrayLike<number>) => [type >> 8, type & 255, v.length >> 8, v.length & 255, ...Array.from(v)];
  return Uint8Array.from(tlv(0x100e, [...tlv(0x1026, [1]), ...tlv(0x1045, utf8(ssid)), ...tlv(0x1003, [0, password ? 0x20 : 1]), ...tlv(0x100f, [0, password ? 8 : 1]), ...tlv(0x1027, utf8(password)), ...tlv(0x1020, Array(6).fill(255))]));
}
/** What the app gave as records: a string (a link when it has a scheme), an object {type, value, …}, or a list of them. */
export function recordsOf(v: unknown): Rec[] {
  const list = Array.isArray(v) ? v : v == null || v === "" ? [] : [v];
  if (!list.length) throw new UserError("There is nothing to write on the tag");
  return list.map((r): Rec => {
    if (typeof r === "string") return SCHEME.test(r) ? { kind: "url", url: r } : { kind: "text", text: r, lang: "en" };
    const o = (r ?? {}) as Record<string, unknown>, type = String(o.type ?? "text"), value = String(o.value ?? "").trim();
    if (type === "wifi") { if (!o.ssid) throw new UserError("The Wi-Fi network needs a name"); return { kind: "mime", mime: "application/vnd.wfa.wsc", data: wifi(String(o.ssid), String(o.password ?? "")) }; }
    if (!["text", "url", "mime", "app", ...Object.keys(LINK)].includes(type)) throw appMistake(`An NFC record's type must be text, url, phone, sms, email, geo, mime, wifi or app, not "${type}"`);
    if (!value) throw new UserError("There is nothing to write on the tag");
    if (type === "url" && !SCHEME.test(value)) throw new UserError("That isn't a whole web address: write it like https://example.com");
    if (type === "mime" && !/^[\w.+-]+\/[\w.+-]+$/.test(String(o.mime))) throw appMistake("A mime record needs mime, like text/vcard");
    return Object.hasOwn(LINK, type) ? { kind: "url", url: LINK[type](value) } : type === "url" ? { kind: "url", url: value } : type === "mime" ? { kind: "mime", mime: String(o.mime), data: utf8(value) } : type === "app" ? { kind: "app", pkg: value } : { kind: "text", text: value, lang: String(o.lang ?? "en") };
  });
}
const webRecord = (r: Rec) => (r.kind === "text" ? { recordType: "text", data: r.text, lang: r.lang } : r.kind === "url" ? { recordType: "url", data: r.url } : r.kind === "app" ? { recordType: "android.com:pkg", data: r.pkg } : { recordType: "mime", mediaType: r.mime, data: r.data });
type Writer = { write(m: unknown, o: { signal: AbortSignal }): Promise<void>; makeReadOnly?(o: { signal: AbortSignal }): Promise<void> };
type Written = { written: number; locked: boolean };
let stopping: AbortController | null = null;

async function onWeb(rs: Rec[], lock: boolean, signal: AbortSignal): Promise<void> {
  const R = (globalThis as { NDEFReader?: new () => Writer }).NDEFReader;
  if (!R) throw new UserError("NFC isn't available in this browser");
  const t = new R();
  if (lock && !t.makeReadOnly) throw new UserError("This browser can't lock a tag");
  await t.write({ records: rs.map(webRecord) }, { signal });
  if (lock) await t.makeReadOnly!({ signal });
}
async function onPhone(rs: Rec[], lock: boolean, prompt: unknown, signal: AbortSignal): Promise<void> {
  const N = await driver.nfc(), D = N.Ndef;
  if (!(await N.default.isSupported())) throw new UserError("This phone has no NFC");
  await N.default.start();
  if (isAndroid() && !(await N.default.isEnabled())) throw new UserError("NFC is off: turn it on in Settings");
  const bytes = D.encodeMessage(rs.map((r) => (r.kind === "text" ? D.textRecord(r.text, r.lang as never) : r.kind === "url" ? D.uriRecord(r.url) : r.kind === "mime" ? D.record(D.TNF_MIME_MEDIA, r.mime, [], [...r.data]) : D.androidApplicationRecord(r.pkg))));
  if (signal.aborted) return;
  signal.addEventListener("abort", () => void N.default.cancelTechnologyRequest().catch(() => undefined)); // fails when nothing is being waited for
  await N.default.requestTechnology(N.NfcTech.Ndef, { alertMessage: String(prompt ?? (lock ? w("Hold a tag to write it and lock it for good") : w("Hold a tag to write it"))) });
  if (signal.aborted) return;
  const room = (await N.default.getTag())?.maxSize;
  if (room && bytes.length > room) throw new UserError("That takes {need} bytes and this tag holds {room}: use a bigger tag, or write less", { need: bytes.length, room });
  await N.default.writeNdefMessage(bytes);
  if (lock) await N.default.ndefHandler.makeReadOnly();
}
export const ops = {
  nfcWrite: async ({ a, web, app }: Call): Promise<Written | undefined> => {
    if (a.cancel) return void stopping?.abort();
    const rs = recordsOf(a.records), lock = a.lock === true;
    if (stopping) throw new UserError("Already waiting for a tag");
    const ac = (stopping = new AbortController()), { AppState } = await import("react-native");
    try {
      return await until<Written | undefined>(app, "nfcWrite", "nfc", 30_000, () => { throw new UserError("No tag was found in 30 seconds"); }, (done, fail) => {
        const away = AppState.addEventListener("change", (s) => void (s === "background" && ac.abort()));
        ac.signal.addEventListener("abort", () => done(undefined));
        (web ? onWeb(rs, lock, ac.signal) : onPhone(rs, lock, a.prompt, ac.signal)).then(() => done({ written: rs.length, locked: lock }), fail);
        return () => (away.remove(), ac.abort());
      });
    } finally { stopping = null; }
  },
};
