import { defineNative } from "./registry";

/** The permission each older native op needs (null: none), in the order the docs list them. Each op's `run` is registered where it lives (device.ts). Pure data: package.ts reads it without loading the device modules. */
const PERMISSION: Record<string, string | null> = {
  share: "share", haptic: null, clipboard: null, speak: null, battery: null, play: null, loop: null, dropFile: "files", call: null, sms: null, email: null,
  pickImage: "camera", scan: "camera", location: "location", heading: "location", notify: "notify", openUrl: "web", steps: "motion",
  dictate: "microphone", record: "microphone", pickContact: "contacts", addEvent: "calendar", unlock: "biometrics", pickFile: "files", fetch: "web", tool: null, shareFile: "share",
  paste: null, print: null, pdf: "share", awake: null, brightness: null, device: null, network: null, locale: null, navigate: null, settings: null,
  motion: "motion", pressure: "motion", events: "calendar", address: "location", badge: "notify", savePhoto: "camera", pickVideo: "camera", nfc: "nfc", folder: "files", smsCode: "sms", connector: "web", health: "health",
  thumbnail: null, ocr: null, mediaSearch: null, picture: null, // media pipeline (media.ts): process images/text the app already holds, nothing leaves the device
  publish: null, // an event on the data channel under the app's own id (channel.ts): {"native": "publish", "args": {"event": "done", "data": …}}
  invite: null, // the app's live-share sheet (shared.ts): invite people, see who's in
};
for (const [kind, permission] of Object.entries(PERMISSION)) defineNative(kind, { permission });
