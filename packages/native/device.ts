import { AudioModule, RecordingPresets, createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync, type AudioRecorder } from "expo-audio";
import * as Battery from "expo-battery";
import * as Brightness from "expo-brightness";
import * as Device from "expo-device";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as Localization from "expo-localization";
import * as MediaLibrary from "expo-media-library";
import * as Network from "expo-network";
import * as Print from "expo-print";
import { MarkdownIt } from "react-native-markdown-display";
import * as Calendar from "expo-calendar/legacy";
import { CameraView, Camera, type BarcodeType } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import * as Contacts from "expo-contacts/legacy";
import * as LocalAuth from "expo-local-authentication";
import { ExpoSpeechRecognitionModule as STT } from "expo-speech-recognition";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { Accelerometer, Barometer, Pedometer } from "expo-sensors";
import * as Sharing from "expo-sharing";
import * as Speech from "expo-speech";
import { Alert, AppState, Linking, Platform, Share } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core"; // what "expo" re-exports; unit tests can load this one
import { webPasskey } from "./webPasskey";
import { isLocked } from "../device/applock";
import { setHardware } from "../runtime/descriptor";
import { speechTag } from "../../src/shell/strings";
import { webHeading, webMotion } from "./webSensors";
import { parsePackage, type UtopiaPackage } from "../runtime/package";
import { v1to2 } from "../spec/src/v1to2";
import { appYaml, parseText } from "../blocks/yaml";
import { fullApp } from "../blocks/shortForm";
import { fileName, fileOf, filesIn, folderFiles, readFile, sum, type Store } from "../sync/folder";
import { gltfProblem } from "../blocks/scene3d";
import { modelExt } from "../ai/text3d";
import { openFolder } from "./store";
import { homeStore } from "../sync/sealed";
import { remind, when } from "./reminders";
import { keepStorage } from "./persist";
import { b64, unb64 } from "../blocks/base64";
import { runTool, ToolStopped, type FileIO, type Shown } from "../ai/toolhost";
import { w } from "../../src/shell/strings/localize";
import { runConnector } from "../runtime/connectors";
import { daysBack, healthConnect, healthKit, HEALTH_TYPES, type HealthType } from "./health";
import { makePicture, type PictureArgs } from "./picture";
import { ocrImage, search as searchMedia, thumbnail, type MediaItem } from "./media";
import type { Solo } from "../device/solo"; // the runtime pieces load lazily in addToLauncher: solo.ts pulls the theme, which some node tests don't mock
import { link } from "../../src/brand";
import { sendFile } from "./files";
import { giveFile, showPlaying } from "./browser";
import { desktop, desktopFile, fileUrl, onDesktop } from "./desktop";
import { parseRule, ruleText, type Rule } from "../blocks/calendar";
import { appData } from "../sync/drive";
import { blobKey, fetchBlob, NO_HOME } from "../sync/blobs";
import { defineNative, natives, type Call } from "./registry";

import { library, raw } from "../device/device";
import { isAndroid, isIOS, isWeb, pick } from "../device/platform";
import { netFetch } from "../net/fetch";
const fetch = netFetch("shell");
export async function sharePackage(pkg: UtopiaPackage) {
  const json = appYaml(v1to2(pkg as never) as never), name = `${pkg.utopia.id}.utopia.yaml`; // YAML is the default file (ADR 0077); JSON is still read everywhere
  if (isWeb()) {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([json], { type: "application/yaml" })), download: name });
    a.click();
    return;
  }
  const file = new File(Paths.cache, name);
  await file.write(json);
  await Sharing.shareAsync(file.uri, { mimeType: "application/yaml", dialogTitle: `Share ${pkg.name}` });
}

try { setHardware({ name: Device.deviceName, model: Device.modelName, memory: Device.totalMemory }); } catch { /* no device module (tests, a stripped build): the descriptor falls back */ } // the descriptor reads these (the runtime holds no native module)

export async function pickPackage(): Promise<UtopiaPackage | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ["application/json", "*/*"], copyToCacheDirectory: true });
  return res.canceled ? null : readPackage(res.assets[0].uri);
}
/** An app file at `uri` (picked, shared in, or opened with Utopia). */
export const readPackage = async (uri: string) => parsePackage(fullApp(parseText(await readText(uri)))); // JSON, YAML or short form
/** A picked or shared file's text. */
export const readText = (uri: string) => (isWeb() ? fetch(uri).then((r) => r.text()) : new File(uri).text());
/** Pick a text file (JSON by default): its text, or null if cancelled. */
export async function pickText(types = ["application/json"]): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: [...types, "*/*"], copyToCacheDirectory: true });
  return res.canceled ? null : readText(res.assets[0].uri);
}

/** Native ops a package may call (gated by its declared permissions at install). */
/** Web: shrink a picked photo to a small JPEG data URL so it fits in local storage. Native: copy it out of the picker cache (a media file). */
async function keepPhoto(uri: string, app: string) {
  if (!isWeb()) return keep(uri, "jpg", app);
  const img = Object.assign(document.createElement("img"), { src: uri });
  await img.decode();
  const k = Math.min(1, 800 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: img.width * k, height: img.height * k });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.7);
}

// Reminders show even while Utopia is open.
// A mode that holds notifications back (modes.ts) lists them only: no banner, no sound, for apps it doesn't allow.
if (!isWeb()) Notifications.setNotificationHandler({ handleNotification: async (n) => {
  const r = n.request.content.data?.remind as { id?: string; urgency?: string } | undefined, calm = r?.id === "digest" && (await import("../ai/here")).working(); // the day's summary waits while you are working in an app
  const loud = !calm && !(await import("../device/modes")).hushed(String(n.request.content.data?.app ?? ""), r?.urgency);
  return { shouldShowBanner: loud, shouldShowList: true, shouldPlaySound: loud, shouldSetBadge: false };
} });
const timeout = <T,>(p: Promise<T>, ms: number, msg: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
/** A native choice sheet; resolves the picked index, or -1 on cancel. */
const choose = (title: string, options: string[]) =>
  new Promise<number>((done) => Alert.alert(title, undefined, [...options.map((text, i) => ({ text, onPress: () => done(i) })), { text: "Cancel", style: "cancel" as const, onPress: () => done(-1) }], { cancelable: true, onDismiss: () => done(-1) }));
// Media files (names in folder.ts): what an app picks or records is kept on this device and, up to 25 MB, named by its
// bytes, f-<app>-<hash>.<ext>, so a connected folder gets a copy (library.syncFolder) and other devices fetch it on first use.
// Phones keep it in their documents folder; the web inlines it in the app's data, or with keep:false (long audio) keeps it
// in the browser's own storage. The relay never carries these files: the folder does, and while sync is on, the storage you
// picked holds them sealed (blobs.ts).
const MEDIA = "utopia.media"; // not "utopia-…": the service worker clears those on each release
const MAX = 25 * 2 ** 20;
const mediaKey = (id: string) => new URL(`/__media/${id}`, location.origin).href;
const doc = (n: string) => new File(Paths.document, n);
/** Kept in the last minute: maybe not in the app's saved data yet, so no clean-up touches it. */
const fresh = new Map<string, number>();
const mediaWeb = {
  get: async (n: string) => {
    const r = await (await caches.open(MEDIA)).match(mediaKey(n));
    return r ? { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "" } : null;
  },
  put: async (n: string, b: Uint8Array, mime: string) => {
    await (await caches.open(MEDIA)).put(mediaKey(n), new Response(b as Uint8Array<ArrayBuffer>, { headers: mime ? { "content-type": mime } : {} }));
    void keepStorage(); // ask the browser to keep it when space runs low
  },
  /** A URL a player can open, or null when it isn't here: an object URL (revoke it when done). */
  url: async (n: string) => {
    const r = await (await caches.open(MEDIA)).match(mediaKey(n));
    return r ? URL.createObjectURL(await r.blob()) : null;
  },
  drop: async (n: string) => void (await (await caches.open(MEDIA)).delete(mediaKey(n))),
};
const mediaPhone = {
  get: async (n: string) => (doc(n).exists ? { bytes: await doc(n).bytes(), mime: doc(n).type ?? "" } : null),
  put: async (n: string, b: Uint8Array, _mime: string) => doc(n).write(b),
  url: async (n: string) => (doc(n).exists ? doc(n).uri : null),
  drop: async (n: string) => void (doc(n).exists && doc(n).delete()),
};
/** This device's media files, by name. */
const media = () => pick({ web: mediaWeb, native: mediaPhone });
export const kept = { get: (n: string) => media().get(n), put: (n: string, b: Uint8Array, mime: string) => media().put(n, b, mime), url: (n: string) => media().url(n), drop: (n: string) => media().drop(n) };
/**
 * Keeps a temp file (picked or recorded). `media` (keep:false) gives "media:<name>" on every platform and refuses files
 * over 25 MB; otherwise phones give the copy's file:// URI (named by its bytes; a bigger one stays on this device only,
 * as before) and the web inlines it as a data URL.
 */
async function keep(uri: string, ext: string, app: string, media = false): Promise<string> {
  const big = () => new Error("That file is over 25 MB, too big to keep in an app. Choose a smaller one.");
  if (isWeb()) {
    const blob = await (await fetch(uri)).blob();
    if (!media) return new Promise<string>((done) => Object.assign(new FileReader(), { onload: (e: ProgressEvent<FileReader>) => done(String(e.target!.result)) }).readAsDataURL(blob));
    if (blob.size > MAX) throw big();
    const bytes = new Uint8Array(await blob.arrayBuffer()), n = fileName(app, sum(bytes), ext || (/webm|ogg|wav/.exec(blob.type)?.[0] ?? "m4a"));
    await kept.put(n, bytes, blob.type);
    fresh.set(n, Date.now());
    return `media:${n}`;
  }
  const src = new File(uri), over = (src.size ?? 0) > MAX;
  if (over && media) throw big();
  const n = over ? `file-${Date.now()}.${ext}` : fileName(app, await src.digest("SHA-256"), ext), dest = doc(n); // the phone hashes it without loading it
  if (!dest.exists) await src.copy(dest);
  fresh.set(n, Date.now());
  return media ? `media:${n}` : dest.uri;
}
/** Media files named here: app data and sync clashes; `all` adds History, which keeps this device's copy for a restore. */
export const named = (all: boolean) => filesIn([library.ids().map((id) => [raw(id), all && library.history(id)]), library.conflicts()]); // sealed data lists its files
/** Drops media files no data here names any more: from the store, given `rm`, and from this device unless History names them. Returns the names to check next round. */
export async function sweep(names: Iterable<string>, rm?: (n: string) => Promise<void>) {
  const data = named(false), next = [...data];
  let all: Set<string> | undefined;
  for (const n of names) {
    if (data.has(n)) continue;
    if (Date.now() - (fresh.get(n) ?? 0) < 60_000) next.push(n); // kept just now: maybe not saved yet
    else await Promise.all([rm?.(n), !(all ??= named(true)).has(n) && kept.drop(n)]);
  }
  return next;
}
/** Where sealed media files go while sync is on: your Google account (when it is your sync), else OneDrive, Dropbox, then your folder (Drime, Drive, WebDAV too). */
export async function blobHome(ask = false): Promise<Store | null> {
  const c = library.syncConfig();
  if (!c) return null;
  const { openCloud } = await import("../sync/clouds"); // its sign-in code loads only here
  return (c.relay === "google" && (await appData(ask).catch(() => null))) || openCloud("onedrive") || openCloud("dropbox") || (await openFolder(ask).catch(() => null));
}
/** A media file this device doesn't have yet, once, then kept here: sealed from your storage (sync on), else plain from the folder. */
async function fetchFile(n: string) {
  const c = library.syncConfig(), home = await blobHome(true), s = await homeStore(await openFolder(true), library.vaultCode()).catch(() => null);
  if (!home && !s) throw new Error(NO_HOME);
  const b = (home && c && (await fetchBlob(home, blobKey(library.nearSpace()!.key), n).catch(() => null))) || (s && (await readFile(s, n)));
  if (!b) throw new Error(`That file hasn't reached ${(home ?? s)!.name} yet. Sync the device that added it, then try again`);
  await kept.put(n, b, "");
  return (await kept.url(n))!;
}
/** Keeps a 3D model (glb or gltf, 25 MB at most) as the app's own file: "media:<name>", for a Scene3D or ARScene node's `src`. Refuses anything else. */
export async function keepModel(app: string, bytes: Uint8Array): Promise<string> {
  const ext = modelExt(bytes), problem = ext ? gltfProblem(bytes) : "That file isn't a glTF model (glb or gltf)";
  if (!ext || problem) throw new Error(problem);
  const n = fileName(app, sum(bytes), ext);
  await kept.put(n, bytes, ext === "glb" ? "model/gltf-binary" : "model/gltf+json");
  fresh.set(n, Date.now());
  return `media:${n}`;
}
/** A model's `src` as something a loader can fetch: a kept file ("media:…") as this device's URL for it (fetched from the folder first when this device lacks it), anything else as it is. */
export async function modelUri(src: string): Promise<string> {
  const n = fileOf(src);
  return n ? (await kept.url(n)) ?? fetchFile(n) : src;
}
async function playable(uri: string) {
  if (uri.startsWith("blob:")) await fetch(uri).catch(() => Promise.reject(new Error("That sound is gone since the page reloaded: add it again")));
  const n = fileOf(uri);
  if (n && !(!isWeb() && uri.startsWith("file:") && new File(uri).exists)) return (await kept.url(n)) ?? fetchFile(n); // another phone's file:// too
  if (!uri.startsWith("media:")) return uri;
  const hit = await caches.open(MEDIA).then((c) => c.match(mediaKey(uri.slice(6)))).catch(() => undefined);
  if (!hit) throw new Error("That sound isn't on this device any more: add it again");
  return URL.createObjectURL(await hit.blob());
}
let recorder: AudioRecorder | null = null;
/** The running {"native": "loop"}: ends it early (stop, or another loop starting). */
let looping: ((why: string) => void) | null = null;
/** "90", "45m", "1h", "2hr", "1h30m", "1h 30", "1.5h" → minutes (0 when unreadable). */
export const minutesOf = (v: unknown) => {
  const s = String(v ?? "").trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = /^(?:(\d+(?:\.\d+)?)\s*h(?:rs?|ours?)?)?\s*(?:(\d+)\s*(?:m(?:in(?:ute)?s?)?)?)?$/.exec(s);
  return m && (m[1] || m[2]) ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : 0;
};
/** When a loop stops: after `for` (minutes or "1h30m"), at `until` ("HH:MM", the next one to come), else never. */
export const loopEndsAt = (a: Record<string, unknown>, now = new Date()) => {
  const mins = minutesOf(a.for);
  if (mins > 0) return now.getTime() + mins * 60_000;
  const m = /^(\d{1,2}):(\d{2})/.exec(String(a.until ?? ""));
  if (!m) return Infinity;
  const t = new Date(now);
  t.setHours(+m[1], +m[2], 0, 0);
  if (t <= now) t.setDate(t.getDate() + 1);
  return t.getTime();
};
/** The web's camera sheet (src/renderer/ScanSheet.tsx) answers `scan` here while it's mounted. */
export const webScan: { open?: (types: BarcodeType[]) => Promise<string | undefined> } = {};
const need = async (ok: Promise<{ granted: boolean }>, what: string) => {
  if (!(await ok).granted) throw new Error(`${what} is turned off for Utopia in Settings`);
};
/** The one-time code in a text: a 4–10 character run of letters and digits with a digit in it (Google's rule for SMS User Consent), nearest a word like "code", digits first; "482 913" counts as one. */
export function codeIn(text: string) {
  const t = text.replace(/\b(\d{3})[ -](\d{3})\b/g, "$1$2"), key = /\b(code|otp|pin|passcode|password|verification)\b/i.exec(t)?.index;
  const score = (m: RegExpMatchArray) => (key == null ? 0 : Math.abs(m.index! - key) * 2) + (/^\d+$/.test(m[0]) ? 0 : 1);
  return [...t.matchAll(/[A-Za-z0-9]+/g)].filter(([r]) => r.length >= 4 && r.length <= 10 && /\d/.test(r)).sort((a, b) => score(a) - score(b))[0]?.[0];
}
// The phone calendar's repeat (expo-calendar) and an RRULE, both ways: what one can say that the other can (no BYSETPOS on a phone).
const FREQ = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" } as Record<Rule["freq"], Calendar.Frequency>; // Calendar.Frequency's values, without reading it at load
const recurrence = (rule: unknown): Calendar.RecurrenceRule | undefined => {
  const r = parseRule(rule);
  return r ? { frequency: FREQ[r.freq], interval: r.interval, ...(r.count ? { occurrence: r.count } : {}), ...(r.until ? { endDate: `${r.until}T23:59:59` } : {}),
    ...(r.byday?.length ? { daysOfTheWeek: r.byday.map((b) => ({ dayOfTheWeek: b.d + 1, ...(b.n ? { weekNumber: b.n } : {}) })) } : {}), ...(r.bymonthday?.length ? { daysOfTheMonth: r.bymonthday } : {}), ...(r.bymonth?.length ? { monthsOfTheYear: r.bymonth } : {}) } : undefined;
};
const rrule = (x: Calendar.RecurrenceRule | null | undefined): string => {
  const f = x && (Object.keys(FREQ) as (keyof typeof FREQ)[]).find((k) => FREQ[k] === x.frequency);
  if (!x || !f) return "";
  const r: Rule = { freq: f, interval: x.interval || 1, ...(x.occurrence ? { count: x.occurrence } : {}), ...(x.endDate ? { until: new Date(x.endDate).toISOString().slice(0, 10) } : {}),
    ...(x.daysOfTheWeek?.length ? { byday: x.daysOfTheWeek.map((d) => ({ n: d.weekNumber ?? 0, d: d.dayOfTheWeek - 1 })) } : {}), ...(x.daysOfTheMonth?.length ? { bymonthday: x.daysOfTheMonth } : {}), ...(x.monthsOfTheYear?.length ? { bymonth: x.monthsOfTheYear.map(Number) } : {}) };
  return ruleText(r);
};
const q = (o: Record<string, unknown>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");

/** Tool files: data URLs on the web, real files on phones. */
const toolFiles: FileIO = {
  read: async (uri) => (uri.startsWith("data:") ? unb64(uri.slice(uri.indexOf(",") + 1)) : await new File(uri).bytes()),
  write: async (f) => {
    if (isWeb()) return `data:${f.mime || "application/octet-stream"};base64,${b64(f.data)}`;
    const out = new File(Paths.document, `${Date.now().toString(36)}-${f.name}`);
    out.write(f.data);
    return out.uri;
  },
};

let door = false; // registered on first use; capabilities.ts is imported lazily: a static import made a cycle (capabilities -> runner/headless -> device -> this file) that handed headless runs the real native() past test mocks
export const toolDoor = async () => door || (door = true, (await import("../runtime/capabilities")).handle("tool.call", async ({ tool, input }, caller) => { // the one tool door: only a tool the caller's app lists in `uses` (or a built-in tool app), run in the tools' own sandbox: its inputs, files through toolFiles, no network
  const { mayCall } = await import("../tools/uses"), no = mayCall(caller.id, tool);
  if (no) return { ok: false, code: "denied", text: no };
  if ((await import("../tools/data")).isDataTool(tool)) { // the data family: pure functions on the rows given, nothing else
    try { return { ok: true, value: (await import("../tools/data")).runDataTool(tool, input) }; } catch (e) { return { ok: false, code: "failed", text: (e as Error).message }; }
  }
  const run = runTool(tool, input, toolFiles);
  if (!run) return { ok: false, code: "failed", text: `No tool ${tool}` };
  return run.then((value) => ({ ok: true, value }), (e: Error) => ({ ok: false, code: "failed", text: e instanceof ToolStopped ? stopped(e) : e.message }));
}));

// --- battery and network, for workflow triggers (flows.ts): read now, and heard while Utopia runs ---
type WebBattery = EventTarget & { level: number; charging: boolean };
const webBattery = () => (globalThis.navigator as unknown as { getBattery?: () => Promise<WebBattery> } | undefined)?.getBattery?.(); // Chromium only
/** The battery now: percent and whether it's plugged in; null where this device can't tell (a browser without the Battery API). */
export async function power(): Promise<{ level: number; charging: boolean } | null> {
  if (isWeb()) {
    const b = await webBattery();
    return b ? { level: Math.round(b.level * 100), charging: b.charging } : null;
  }
  const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
  const S = Battery.BatteryState;
  return level < 0 ? null : { level: Math.round(level * 100), charging: [S.CHARGING, S.FULL, S.NOT_CHARGING].includes(state) }; // plugged in, charging or not
}
/** The network now: online, and on Wi-Fi (a browser knows that only on Android Chrome). */
export async function net(): Promise<{ online: boolean; wifi: boolean }> {
  if (isWeb()) {
    const on = globalThis.navigator?.onLine !== false, c = (globalThis.navigator as unknown as { connection?: { type?: string } } | undefined)?.connection;
    return { online: on, wifi: on && c?.type === "wifi" };
  }
  const n = await Network.getNetworkStateAsync();
  return { online: n.isInternetReachable ?? !!n.isConnected, wifi: !!n.isConnected && n.type === Network.NetworkStateType.WIFI };
}
/** Calls `f` when the battery changes; returns what stops it. */
export function onPower(f: () => void): () => void {
  if (!isWeb()) {
    const subs = [Battery.addBatteryLevelListener(f), Battery.addBatteryStateListener(f)];
    return () => subs.forEach((s) => s.remove());
  }
  let b: WebBattery | undefined, stopped = false;
  void webBattery()?.then((x) => {
    if (stopped) return;
    b = x;
    ["levelchange", "chargingchange"].forEach((e) => x.addEventListener(e, f));
  }, () => undefined);
  return () => void ((stopped = true), b && ["levelchange", "chargingchange"].forEach((e) => b!.removeEventListener(e, f)));
}
/** Calls `f` when the network changes; returns what stops it. */
export function onNet(f: () => void): () => void {
  if (!isWeb()) {
    const s = Network.addNetworkStateListener(f);
    return () => s.remove();
  }
  ["online", "offline"].forEach((e) => globalThis.addEventListener?.(e, f));
  return () => ["online", "offline"].forEach((e) => globalThis.removeEventListener?.(e, f));
}

/** `app`: the app calling, when the host knows it (reminders are kept per app). */
export async function native(kind: string, args: unknown, app = ""): Promise<unknown> {
  const def = natives.get(kind);
  if (!def?.run) throw new Error(`Unknown native ${kind}`);
  const a = (args ?? {}) as Record<string, unknown>;
  // the Mac app: the ops its shell lists as native answer here with the phones' shape (desktop/mac/ops); the rest run in the page as on the web
  const m = desktopApp() ? await desktop() : null;
  if (m?.native.includes(kind)) return m.call(kind, typeof args === "string" ? { text: args } : typeof args === "number" ? { count: args } : typeof args === "boolean" ? { on: args } : a);
  const why = await def.available?.();
  if (why) throw new Error(why);
  return def.run({ kind, args, a, text: typeof args === "string" ? args : String(a.text ?? a.message ?? ""), web: isWeb(), app });
}

// Each native registers here (registry.ts; its permission is in catalog.ts, which package.ts reads without loading the device modules).
defineNative("tool", { run: async ({ a, app }: Call) => {
{ // a built-in tool (packages/tools, if Utopia has them): through the action engine as `tool.call` (ADR 0065), which lets only the tools the app lists in `uses` run
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // two frames: "Running…" is on screen before heavy work holds the JS thread
  await toolDoor();
  const r = await (await import("../runtime/capabilities")).execute<Shown>("tool.call", { tool: String(a.id), input: (a.input ?? {}) as Record<string, unknown> }, { kind: "app", id: app });
  return r.ok ? r.value : { ok: false, text: `⚠️ ${r.text}`, files: [] };
}
} });
defineNative("publish", { run: async ({ a, app }: Call) => {
// an event on the data channel, under the calling app's own id (channel.ts checks it)
  return (await import("../sync/channel")).open(app).publish(String(a.event ?? ""), a.data);
} });
defineNative("connector", { run: async ({ a, app }: Call) => {
// an outside service the app lists, on the account you connected (connectors.ts): never the token itself
  return runConnector(app, library.get(app)?.utopia.connectors, a);
} });
defineNative("shareFile", { run: async ({ a, web }: Call) => {
{ // a tool's result: its file if it made one, else its text; or text an app made, as a named file ({name, text, mime})
  if (typeof a.name === "string" && a.name && typeof a.text === "string") return sendFile(a.name.replace(/[\\/:]/g, "-"), a.text, String(a.mime ?? "text/plain"));
  const f = (a as Partial<Shown>).files?.[0];
  if (!f) return native("share", String(a.text ?? ""));
  if (web) return void (await giveFile(f.uri, f.name, f.mime));
  return void (await Sharing.shareAsync(f.uri, { mimeType: f.mime || undefined, dialogTitle: f.name }));
}
} });
const BUZZ = { light: 15, medium: 30, heavy: 50, success: 40, warning: 60, error: 80, select: 8 } as const;
defineNative("haptic", { run: async ({ web, a }: Call) => {
  const kind = (typeof a.kind === "string" && a.kind in BUZZ ? a.kind : "light") as keyof typeof BUZZ, pattern = Array.isArray(a.pattern) ? (a.pattern as number[]) : null;
  if (web) return void navigator.vibrate?.(pattern ?? BUZZ[kind]);
  if (pattern) { for (const [i, ms] of pattern.entries()) if (i % 2 === 0) { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); await new Promise((r) => setTimeout(r, ms + (pattern[i + 1] ?? 0))); } return; }
  if (kind === "select") return void Haptics.selectionAsync();
  if (kind === "success" || kind === "warning" || kind === "error") return void Haptics.notificationAsync(Haptics.NotificationFeedbackType[kind === "success" ? "Success" : kind === "warning" ? "Warning" : "Error"]);
  return void Haptics.impactAsync(Haptics.ImpactFeedbackStyle[kind === "light" ? "Light" : kind === "medium" ? "Medium" : "Heavy"]);
} });
defineNative("share", { run: async ({ text, web }: Call) => {
  if (web) return navigator.share ? navigator.share({ text }).catch(() => undefined) : Clipboard.setStringAsync(text).then(() => undefined);
  return void (await Share.share({ message: text }));
} });
defineNative("clipboard", { run: async ({ text }: Call) => {
  return void (await Clipboard.setStringAsync(text));
} });
defineNative("speak", { run: async ({ text, a }: Call) => {
  return void Speech.speak(text, { language: typeof a.lang === "string" ? a.lang : speechTag(), rate: typeof a.rate === "number" ? a.rate : undefined, pitch: typeof a.pitch === "number" ? a.pitch : undefined });
} });
defineNative("openUrl", { run: async ({ args, a }: Call) => {
  return void Linking.openURL(String(typeof args === "string" ? args : a.url));
} });
defineNative("pickImage", { run: async ({ a, web, app }: Call) => {
{
  const m = web ? await desktopFile("pickImage") : undefined; // the Mac app's open panel
  if (m !== undefined) return m ? keepPhoto(m, app) : undefined;
  // camera:true → let the person choose camera or library; camera:false → library only
  const pick = web || !a.camera ? 1 : await choose("Add a photo", ["Take photo", "Choose from library"]);
  if (pick < 0) return undefined;
  if (pick === 0) await need(ImagePicker.requestCameraPermissionsAsync(), "Camera");
  const r = pick === 0 ? await ImagePicker.launchCameraAsync({ quality: 0.6 }) : await ImagePicker.launchImageLibraryAsync({ quality: 0.6 });
  return r.canceled ? undefined : keepPhoto(r.assets[0].uri, app);
}
} });
defineNative("location", { run: async () => {
{
  if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Location is turned off for Utopia in Settings");
  const pos = await timeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 15000, "No GPS fix").catch(() => Location.getLastKnownPositionAsync());
  if (!pos) throw new Error("Couldn't find where you are. Try again outside or with Wi-Fi on.");
  return { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) };
}
} });
defineNative("heading", { run: async ({ web }: Call) => {
{
  if (web) return webHeading();
  if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Compass isn't available here");
  const h = await timeout(Location.getHeadingAsync(), 8000, "No compass reading (no magnetometer?)").catch((e) => { throw new Error(e?.message || "This device has no compass"); });
  const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
  if (!(deg >= 0)) throw new Error("This device has no compass");
  return Math.round(deg);
}
} });
defineNative("dictate", { run: async ({ a }: Call) => {
{
  if (!STT.isRecognitionAvailable()) throw new Error("Speech recognition isn't available on this device");
  await need(STT.requestPermissionsAsync(), "Speech recognition");
  return new Promise((done, fail) => {
    let heard = "";
    const subs = [
      STT.addListener("result", (e) => void (heard = e.results[0]?.transcript ?? heard)),
      STT.addListener("error", (e) => (off(), e.error === "no-speech" ? done("") : fail(new Error(e.message)))),
      STT.addListener("end", () => (off(), done(heard))),
    ];
    const off = () => subs.forEach((x) => x.remove());
    STT.start({ lang: String(a.lang ?? speechTag()), interimResults: true, continuous: false });
  });
}
} });
defineNative("record", { run: async ({ a, web, app }: Call) => {
{
  // first call starts, second call stops and returns the saved audio
  const m = web && !recorder ? await onDesktop<"recording" | { data: string; mime: string }>("record") : undefined; // the Mac app records
  if (m !== undefined) return m === "recording" ? m : keep(fileUrl(m), "", app, a.keep === false);
  if (recorder) {
    const r = recorder;
    recorder = null;
    await r.stop();
    return r.uri ? keep(r.uri, web ? "" : "m4a", app, a.keep === false) : undefined; // the web's recording type gives its extension
  }
  await need(requestRecordingPermissionsAsync(), "Microphone");
  await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
  recorder = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
  await recorder.prepareToRecordAsync();
  recorder.record();
  return "recording";
}
} });
/** A local audio file as the Mac app's play takes it. */
const macAudio = async (src: string, title: unknown) => {
  const blob = await (await fetch(src)).blob();
  return { data: b64(await blob.arrayBuffer()), mime: blob.type, title };
};
defineNative("play", { run: async ({ args, a, web }: Call) => {
  await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  const src = await playable(String(typeof args === "string" ? args : a.uri));
  const m = web ? await desktop() : null; // the Mac app plays it, with Now Playing
  if (m?.has("play")) return void (await m.call("play", /^https?:/.test(src) ? { url: src, title: a.title } : await macAudio(src, a.title)));
  const player = createAudioPlayer(src);
  if (web) showPlaying(String(a.title ?? "Utopia"), player);
  return void player.play();
} });
defineNative("dropFile", { run: async ({ args, a, web }: Call) => {
{ // frees a file pickFile/record kept, once the app no longer needs it
  const uri = String(typeof args === "string" ? args : (a.uri ?? "")), n = fileOf(uri);
  if (n) { // once the app has saved its change; kept while anything here still names it (the same file twice, History)
    fresh.delete(n);
    setTimeout(() => void sweep([n]).catch(() => undefined), 2000);
    return true;
  }
  if (uri.startsWith("media:")) return caches.open(MEDIA).then((c) => c.delete(mediaKey(uri.slice(6))));
  if (!web && uri.startsWith(Paths.document.uri)) return (new File(uri).delete(), true);
  return false;
}
} });
defineNative("loop", { run: async ({ a }: Call) => {
{
  // Plays a queue of sounds in order, each its own number of `times` (or one `uri`), round after round: `rounds` times
  // (one uri: `times`), `for` a while or `until` a clock time; with the screen off too (background audio + lock-screen
  // controls). With nothing to play it only waits (YouTube loops). Resolves {played, why: count|time|stopped} at the end.
  looping?.("stopped");
  if (a.stop) return "stopped";
  const list = (Array.isArray(a.queue) ? a.queue : a.uri ? [{ uri: a.uri, title: a.title }] : []) as Record<string, unknown>[];
  const queue = await Promise.all(list.filter((q) => q?.uri).map(async (q) => {
    const uri = await playable(String(q.uri));
    return { uri, made: uri !== String(q.uri), title: String(q.title || q.name || a.title || "Audio loop"), times: Math.max(1, Math.floor(Number(q.times) || 1)) };
  }));
  const rounds = Math.floor(Number(Array.isArray(a.queue) ? a.rounds : a.times) || 0), endsAt = loopEndsAt(a);
  if (queue.length) await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix", allowsRecording: false });
  const player = queue.length ? createAudioPlayer(queue[0].uri) : null;
  let played = 0, at = 0, reps = 0, round = 0;
  const show = () => player?.setActiveForLockScreen(true, { title: queue[at].title, artist: "Utopia" });
  return new Promise((done) => {
    const end = (why: string) => {
      if (looping !== end) return;
      looping = null;
      clearTimeout(timer);
      sub?.remove();
      player?.pause();
      player?.setActiveForLockScreen(false);
      player?.remove();
      queue.forEach((q) => q.made && URL.revokeObjectURL(q.uri));
      done({ played, why });
    };
    const timer = endsAt < Infinity ? setTimeout(() => end("time"), endsAt - Date.now()) : undefined;
    const sub = player?.addListener("playbackStatusUpdate", (st) => {
      if (Date.now() >= endsAt) return end("time"); // timers may sleep with the screen off; playback updates keep coming
      if (!st.didJustFinish) return;
      played++;
      if (++reps < queue[at].times) return void player.seekTo(0).then(() => player.play());
      reps = 0;
      if (++at >= queue.length && ((at = 0), rounds && ++round >= rounds)) return end("count");
      if (queue.length === 1) return void player.seekTo(0).then(() => player.play());
      player.replace(queue[at].uri);
      show();
      player.play();
    });
    looping = end;
    if (!player) return;
    player.loop = !rounds && queue.length === 1 && queue[0].times === 1; // gapless when there's nothing to count
    show();
    player.play();
  });
}
} });
defineNative("pickContact", { run: async ({ web }: Call) => {
{
  if (web) {
    const nav = navigator as unknown as { contacts?: { select: (f: string[]) => Promise<{ name?: string[]; tel?: string[]; email?: string[] }[]> } };
    if (!nav.contacts) throw new Error("Contact picking isn't available in this browser");
    const [c] = await nav.contacts.select(["name", "tel", "email"]);
    return c && { name: c.name?.[0] ?? "", phone: c.tel?.[0] ?? "", email: c.email?.[0] ?? "" };
  }
  const c = await Contacts.presentContactPickerAsync();
  return c ? { name: c.name || [c.firstName, c.lastName].filter(Boolean).join(" "), phone: c.phoneNumbers?.[0]?.number ?? "", email: c.emails?.[0]?.email ?? "" } : undefined;
}
} });
defineNative("addEvent", { run: async ({ a, text, web }: Call) => {
{
  const start = when(a.at ?? a.start ?? new Date().toISOString()), end = new Date(start.getTime() + (Number(a.minutes) || 60) * 6e4);
  const title = String(a.title ?? "Event");
  if (web) {
    const t = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, "");
    const ics = `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:${Date.now()}@utopia\nDTSTAMP:${t(new Date())}\nDTSTART:${t(start)}\nDTEND:${t(end)}\nSUMMARY:${title}\nDESCRIPTION:${String(a.notes ?? "")}\nEND:VEVENT\nEND:VCALENDAR`;
    Object.assign(document.createElement("a"), { href: `data:text/calendar,${encodeURIComponent(ics)}`, download: "event.ics" }).click();
    return "added";
  }
  const r = await Calendar.createEventInCalendarAsync({ title, startDate: start, endDate: end, notes: a.notes ? String(a.notes) : undefined, location: a.place ? String(a.place) : undefined, allDay: a.allDay === true || undefined, timeZone: a.tz ? String(a.tz) : undefined, recurrenceRule: recurrence(a.rule) });
  return r.action === "saved" ? "added" : undefined;
}
} });
defineNative("unlock", { run: async ({ a, web }: Call) => {
{
  if (web) {
    const r = await webPasskey();
    if (r !== "none") return r === "ok";
    throw new Error("Face ID / fingerprint isn't set up on this device");
  }
  if (!(await LocalAuth.hasHardwareAsync()) || !(await LocalAuth.isEnrolledAsync())) throw new Error("Face ID / fingerprint isn't set up on this device");
  return (await LocalAuth.authenticateAsync({ promptMessage: String(a.reason ?? "Unlock") })).success;
}
} });
defineNative("scan", { run: async ({ web }: Call) => {
{
  const codes: BarcodeType[] = ["qr", "ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "pdf417", "datamatrix"];
  await need(Camera.requestCameraPermissionsAsync(), "Camera");
  if (web) {
    if (!webScan.open) throw new Error("Scanning needs the app's screen open");
    return webScan.open(codes);
  }
  return new Promise((done) => {
    // Android's scanner is its own screen: coming back without a code means it was closed.
    const end = (v?: string) => (sub.remove(), back.remove(), done(v));
    const sub = CameraView.onModernBarcodeScanned((e) => (isIOS() && CameraView.dismissScanner(), end(e.data)));
    const back = AppState.addEventListener("change", (s) => s === "active" && setTimeout(end, 800));
    CameraView.launchScanner({ barcodeTypes: codes });
  });
}
} });
defineNative("battery", { run: async ({ web }: Call) => {
{
  const level = web ? (await (navigator as unknown as { getBattery?: () => Promise<{ level: number }> }).getBattery?.())?.level : await Battery.getBatteryLevelAsync();
  if (level == null || level < 0) throw new Error("Battery level isn't available here");
  return Math.round(level * 100);
}
} });
defineNative("call", { run: async ({ args, a }: Call) => {
  return void Linking.openURL(`tel:${String(typeof args === "string" ? args : a.phone).replace(/[^\d+]/g, "")}`);
} });
defineNative("sms", { run: async ({ a }: Call) => {
  return void Linking.openURL(`sms:${String(a.phone ?? "").replace(/[^\d+]/g, "")}${isIOS() ? "&" : "?"}${q({ body: a.text })}`);
} });
defineNative("email", { run: async ({ a }: Call) => {
  return void Linking.openURL(`mailto:${String(a.to ?? "")}?${q({ subject: a.subject, body: a.text })}`);
} });
defineNative("fetch", { run: async ({ args, a, app }: Call) => {
{
  const url = String(typeof args === "string" ? args : a.url);
  const r = await timeout(netFetch(app || "shell")(url, { headers: { accept: "application/json" } }), 15000, "The site didn't answer");
  if (!r.ok) throw new Error(r.status === 404 ? "Not found" : `${new URL(url).hostname} said ${r.status}`);
  const body = await r.text();
  if (body.length > 1_000_000) throw new Error("That reply is too big");
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}
} });
defineNative("pickFile", { run: async ({ a, text, web, app }: Call) => {
{
  if (a.text === true) { // a text file's words, not a kept copy: {name: "", text} (.ics, .csv)
    const text = await pickText(Array.isArray(a.types) ? a.types.map(String) : ["*/*"]);
    return text == null ? undefined : { name: "", text: text.slice(0, 1_000_000) };
  }
  const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
  if (r.canceled) return undefined;
  const f = r.assets[0];
  if (a.text) return { name: f.name, size: f.size ?? 0, text: await (web ? fetch(f.uri).then((x) => x.text()) : new File(f.uri).text()) }; // text: true → its words, nothing kept (a bank statement to parse)
  // keep:false: a media file (media:…), so a long track isn't copied into the app's saved data
  return { name: f.name, size: f.size ?? 0, uri: await keep(f.uri, /\.([^.]+)$/.exec(f.name)?.[1] ?? "bin", app, a.keep === false) };
}
} });
defineNative("steps", { run: async ({ web }: Call) => {
{
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (isAndroid()) { // Android keeps step history in Health Connect
    const HC = require("react-native-health-connect") as typeof import("react-native-health-connect");
    if (!(await HC.initialize())) throw new Error("Step counting needs Health Connect");
    const steps = (l: { recordType: string }[]) => l.some((p) => p.recordType === "Steps");
    if (!steps(await HC.getGrantedPermissions()) && !steps(await HC.requestPermission([{ accessType: "read", recordType: "Steps" }]))) {
      HC.openHealthConnectSettings(); // Android won't ask twice: send the person to the switch
      throw new Error("Turn on Steps for Utopia in Health Connect, then try again");
    }
    return (await HC.aggregateRecord({ recordType: "Steps", timeRangeFilter: { operator: "between", startTime: start.toISOString(), endTime: new Date().toISOString() } })).COUNT_TOTAL ?? 0;
  }
  if (web || !(await Pedometer.isAvailableAsync()) || !(await Pedometer.requestPermissionsAsync()).granted) throw new Error("Step counting isn't available on this device");
  return (await Pedometer.getStepCountAsync(start, new Date())).steps;
}
} });
defineNative("health", { run: async ({ args, a }: Call) => {
{ // health.ts: per-day numbers, or workouts; phones and iPads only
  const type = String(typeof args === "string" ? args : a.type) as HealthType;
  if (!HEALTH_TYPES.includes(type)) throw new Error(`Health data type must be one of ${HEALTH_TYPES.join(", ")}`);
  if (isAndroid()) return healthConnect(require("react-native-health-connect"), type, daysBack(a.days));
  if (isIOS()) return healthKit(require("@kingstinct/react-native-healthkit"), type, daysBack(a.days));
  throw new Error("Health data isn't available here: only iPhone, iPad and Android phones have it");
}
} });
defineNative("paste", { run: async () => {
  return (await Clipboard.getStringAsync()) || "";
} });
for (const k of ["print", "pdf"]) defineNative(k, { run: async ({ kind, args, a, web }: Call) => {
{
  // text or markdown (or html) → the system print sheet, or a PDF to share; the web prints, where "Save as PDF" is one tap
  const src = String(a.html ?? a.text ?? args ?? ""), title = a.title ? `<h1>${String(a.title)}</h1>` : "";
  const html = `<html><body style="font: 15px -apple-system, Roboto, sans-serif; padding: 24px">${title}${/^\s*</.test(src) ? src : MarkdownIt({ linkify: true }).render(src)}</body></html>`;
  if (kind === "pdf" && web) { // the Mac app writes the PDF where the person chooses (null: they didn't)
    const saved = await onDesktop<string | null>("pdf", { html, title: a.title });
    if (saved !== undefined) return saved ?? undefined;
  }
  if (kind === "print" || web) return void (await Print.printAsync({ html }));
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
  return uri;
}
} });
defineNative("awake", { run: async ({ args, a }: Call) => {
// keep the screen on (args false turns it back off); best effort: a refused wake lock never stops the app's action
  try {
    if (args === false || a.on === false) return await deactivateKeepAwake("utopia"), false;
    return await activateKeepAwakeAsync("utopia"), true;
  } catch {
    return false;
  }
} });
defineNative("brightness", { run: async ({ args, a, web }: Call) => {
{
  if (web) throw new Error("Screen brightness needs the Utopia phone app");
  if (args == null) return Math.round((await Brightness.getBrightnessAsync()) * 100);
  const level = Math.min(100, Math.max(0, Number(a.level ?? args)));
  await Brightness.setBrightnessAsync(level / 100);
  return level;
}
} });
defineNative("device", { run: async () => {
  return { model: Device.modelName ?? "", brand: Device.brand ?? "", os: Platform.OS, version: Device.osVersion ?? "", kind: ["unknown", "phone", "tablet", "desktop", "tv"][Device.deviceType ?? 0] };
} });
defineNative("network", { run: async () => {
{
  const n = await Network.getNetworkStateAsync();
  return { online: n.isInternetReachable ?? !!n.isConnected, type: String(n.type ?? "unknown").toLowerCase() };
}
} });
defineNative("locale", { run: async () => {
{
  const [l] = Localization.getLocales(), [cal] = Localization.getCalendars();
  return { language: l?.languageTag ?? "en", region: l?.regionCode ?? "", currency: l?.currencyCode ?? "", timezone: cal?.timeZone ?? "", hour24: !!cal?.uses24hourClock };
}
} });
defineNative("motion", { run: async ({ a, web }: Call) => {
{
  // tilt right now ({x, y, z} in g), or {"shake": seconds} → true once the phone is shaken, false if not in time
  const shake = Number(a.shake) || 0;
  if (web) return webMotion(shake);
  if (!(await Accelerometer.isAvailableAsync())) throw new Error("This device has no motion sensor");
  Accelerometer.setUpdateInterval(80);
  return new Promise((done) => {
    const end = (v: unknown) => (sub.remove(), clearTimeout(t), done(v));
    const t = shake ? setTimeout(() => end(false), shake * 1000) : undefined;
    const sub = Accelerometer.addListener(({ x, y, z }) => (!shake ? end({ x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2) }) : Math.hypot(x, y, z) > 2.2 && end(true)));
  });
}
} });
defineNative("pressure", { run: async ({ web }: Call) => {
{
  if (web || !(await Barometer.isAvailableAsync())) throw new Error("This device has no barometer");
  return new Promise((done) => {
    const sub = Barometer.addListener(({ pressure }) => (sub.remove(), done({ hPa: +pressure.toFixed(1), altitude: Math.round(44330 * (1 - (pressure / 1013.25) ** 0.1903)) })));
  });
}
} });
defineNative("events", { run: async ({ a, web }: Call) => {
{
  if (web) throw new Error("Reading your calendar needs the Utopia phone app");
  if ((await Calendar.requestCalendarPermissionsAsync()).status !== "granted") throw new Error("Calendar is turned off for Utopia in Settings");
  const ids = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map((x) => x.id);
  const list = await Calendar.getEventsAsync(ids, new Date(Date.now() - (Number(a.back) || 0) * 864e5), new Date(Date.now() + (Number(a.days) || 7) * 864e5));
  return list
    .map((e) => ({ id: e.id, title: e.title, start: new Date(e.startDate).toISOString(), end: new Date(e.endDate).toISOString(), place: e.location ?? "", allDay: !!e.allDay, notes: e.notes ?? "", updated: e.lastModifiedDate ? new Date(e.lastModifiedDate).toISOString() : "", rule: rrule(e.recurrenceRule) }))
    .sort((x, y) => x.start.localeCompare(y.start)).slice(0, Math.min(500, Number(a.max) || 50));
}
} });
defineNative("address", { run: async ({ a, web }: Call) => {
{
  if (web) throw new Error("Street addresses need the Utopia phone app");
  if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Location is turned off for Utopia in Settings");
  const at = a.lat != null ? { latitude: Number(a.lat), longitude: Number(a.lng) } : (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })).coords;
  const [p] = await Location.reverseGeocodeAsync(at);
  return p && { name: p.name ?? "", street: [p.streetNumber, p.street].filter(Boolean).join(" "), city: p.city ?? "", region: p.region ?? "", country: p.country ?? "", postal: p.postalCode ?? "", text: [p.name, p.city, p.country].filter(Boolean).join(", ") };
}
} });
defineNative("navigate", { run: async ({ args, a }: Call) => {
{
  const to = encodeURIComponent(a.lat != null ? `${a.lat},${a.lng}` : String(a.to ?? args));
  return void Linking.openURL(isIOS() ? `https://maps.apple.com/?daddr=${to}` : `https://www.google.com/maps/dir/?api=1&destination=${to}`);
}
} });
defineNative("badge", { run: async ({ args, a, web }: Call) => {
{
  const n = Math.max(0, Math.round(Number(a.count ?? args) || 0));
  if (web) await (navigator as unknown as { setAppBadge?: (n: number) => Promise<void> }).setAppBadge?.(n);
  else await Notifications.setBadgeCountAsync(n);
  return n;
}
} });
defineNative("savePhoto", { run: async ({ args, a, web }: Call) => {
{
  const uri = String(a.uri ?? args);
  if (web) {
    const saved = await onDesktop<string>("savePhoto", { data: b64(await (await fetch(uri)).arrayBuffer()) }); // Photos, through the Mac app
    return saved ?? void Object.assign(document.createElement("a"), { href: uri, download: "photo.jpg" }).click();
  }
  if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw new Error("Saving to Photos is turned off for Utopia in Settings");
  await MediaLibrary.saveToLibraryAsync(uri);
  return "saved";
}
} });
defineNative("pickVideo", { run: async ({ a, web, app }: Call) => {
{
  const m = web ? await desktopFile("pickVideo") : undefined;
  if (m !== undefined) return m ? keep(m, "mp4", app) : undefined;
  const pick = web || !a.camera ? 1 : await choose("Add a video", ["Record video", "Choose from library"]);
  if (pick < 0) return undefined;
  if (pick === 0) await need(ImagePicker.requestCameraPermissionsAsync(), "Camera");
  const opts = { mediaTypes: ["videos" as const], videoMaxDuration: Number(a.seconds) || 60 };
  const r = pick === 0 ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  return r.canceled ? undefined : keep(r.assets[0].uri, "mp4", app);
}
} });
defineNative("thumbnail", { run: async ({ args, a, web }: Call) => {
{ // media.ts: a small thumbnail for an attachment (pickImage/pickFile/folder). Web makes one with a canvas; phones keep the full-res file, which Image/Media renders downscaled.
  const uri = String(typeof args === "string" ? args : a.uri ?? "");
  if (!uri) throw new Error("thumbnail needs an image uri");
  return web ? ((await onDesktop<string>("thumbnail", { data: b64(await (await fetch(uri)).arrayBuffer()), size: Number(a.size) || 256 })) ?? thumbnail(uri, Number(a.size) || 256)) : uri;
}
} });
defineNative("ocr", { run: async ({ args, a, text, web }: Call) => {
{ // text from a photo, on the device: Apple Vision / ML Kit (expo-text-extractor) on phones, Vision through the Mac app, else the browser's own detector
  const uri = String(typeof args === "string" ? args : a.uri ?? "");
  if (!uri) throw new Error("ocr needs an image uri");
  if (!web) {
    const ocr = requireOptionalNativeModule<{ isSupported: boolean; extractTextFromImage(uri: string): Promise<string[]> }>("ExpoTextExtractor"); // expo-text-extractor
    if (!ocr?.isSupported) throw new Error("Reading text from photos isn't available in this Utopia build on this device");
    return (await ocr.extractTextFromImage(uri)).join("\n");
  }
  const m = desktopApp() ? await desktop() : null;
  const text = m?.has("ocr") ? await m.call<string>("ocr", { data: b64(await (await fetch(uri)).arrayBuffer()) }) : await ocrImage(uri);
  if (text === null) throw new Error("This browser can't read text from images");
  return text;
}
} });
defineNative("mediaSearch", { run: async ({ args, a }: Call) => {
// on-device ranking over media text (OCR, captions, transcripts, file names); nothing leaves the device → [{id, score}] best first
  return searchMedia(String(a.query ?? (typeof args === "string" ? args : "")), Array.isArray(a.items) ? (a.items as MediaItem[]) : [], Number(a.limit) || 20);
} });
// picture.tsx: an Svg / Skia / VegaChart drawing as a PNG kept in the app's files → its uri (for Image, a widget, a notification's `image`)
defineNative("picture", { run: async ({ a, app }: Call) => keep(await makePicture(a as PictureArgs, library.get(app)?.utopia.hosts ?? []), "png", app) });
defineNative("nfc", { run: async ({ a, web }: Call) => {
{
  // write: "<text or url>" writes a tag; otherwise hold a tag to read → {id, text} (text records and links).
  // A url like utopia://run/<app>/<action> written here opens Utopia and runs it through the action links (same consent).
  const toWrite = a.write != null ? String(a.write) : undefined;
  const isUri = (s: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(mailto|tel|sms|geo):/i.test(s);
  if (web) {
    const R = (globalThis as unknown as { NDEFReader?: new () => { scan(): Promise<void>; write(m: unknown): Promise<void>; onreading: (e: { serialNumber: string; message: { records: { data: DataView }[] } }) => void } }).NDEFReader;
    if (!R) throw new Error("NFC isn't available in this browser");
    const r = new R();
    if (toWrite !== undefined) return void (await r.write(isUri(toWrite) ? { records: [{ recordType: "url", data: toWrite }] } : toWrite));
    await r.scan();
    return new Promise((done) => (r.onreading = (e) => done({ id: e.serialNumber, text: e.message.records[0] ? new TextDecoder().decode(e.message.records[0].data) : "" })));
  }
  const N = require("react-native-nfc-manager") as typeof import("react-native-nfc-manager");
  if (!(await N.default.isSupported())) throw new Error("This phone has no NFC");
  await N.default.start();
  try {
    await N.default.requestTechnology(N.NfcTech.Ndef, { alertMessage: String(a.prompt ?? (toWrite !== undefined ? "Hold a tag to write it" : "Hold a tag near the phone")) });
    if (toWrite !== undefined) {
      const msg = N.Ndef.encodeMessage([isUri(toWrite) ? N.Ndef.uriRecord(toWrite) : N.Ndef.textRecord(toWrite)]);
      if (!msg) throw new Error("Couldn't build that tag");
      await N.default.writeNdefMessage(msg);
      return "written";
    }
    const tag = await N.default.getTag(), rec = tag?.ndefMessage?.[0], bytes = rec ? Uint8Array.from(rec.payload as number[]) : null;
    return { id: tag?.id ?? "", text: !bytes ? "" : String.fromCharCode(...(rec!.type as number[])) === "U" ? N.Ndef.uri.decodePayload(bytes) : N.Ndef.text.decodePayload(bytes) };
  } finally {
    void N.default.cancelTechnologyRequest().catch(() => undefined);
  }
}
} });
defineNative("smsCode", { run: async ({ a, text }: Call) => {
{ // the code in the next text the person approves: Google's SMS User Consent (modules/utopia-sms), so never READ_SMS
  const sms = isAndroid() ? requireOptionalNativeModule<{ receive(): Promise<string | null> }>("UtopiaSms") : null;
  if (!sms) throw new Error(isAndroid() ? "Reading codes from texts needs the newest Utopia app" : `Reading a code from a text isn't possible on this device: ${isIOS() ? "tap the code the keyboard offers" : "type the code"}`);
  const msg = await sms.receive(); // null: declined; it fails after 5 minutes without a text
  if (msg == null) return undefined;
  const code = codeIn(msg);
  if (!code) throw new Error("That text has no code in it");
  return code;
}
} });
defineNative("settings", { run: async ({ web }: Call) => {
  if (web) throw new Error("There are no device settings to open here. Use your browser's site settings");
  return void Linking.openSettings();
} });
defineNative("folder", { run: async () => {
{
  // the person's own files in their Utopia folder → [{id, name, url}] for Media / Image
  const s = await openFolder(); // your own files: never sealed
  if (!s) throw new Error("Connect a folder in Utopia Settings first");
  return folderFiles(s);
}
} });
defineNative("notify", { run: async ({ a, app }: Call) => {
// reminders.ts; returns the reminder's id. It reaches the inbox when it comes due, so callers don't note it.
  return remind(isLocked(app) && a.cancel == null ? { ...a, title: library.get(app)?.name ?? "Reminder", body: "Locked: open the app to see it" } : a, app || "utopia"); // a locked app's reminders carry none of its data
} });

// --- T12 · child apps on the device's own launcher ---
// Each app the person chose becomes its own icon on the system launcher, opening Utopia straight into that app (solo) and sharing
// this one library. What each platform can do differs, so addToLauncher says plainly what happened or hands back the steps to show.
const CHILD_CACHE = "utopia.child"; // per-app PWA manifests the service worker serves (public/sw.js); not "utopia-…", so releases leave it
let installPrompt: (Event & { prompt: () => Promise<void> }) | null = null;
if (isWeb() && typeof window !== "undefined")
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e as typeof installPrompt; });
const desktopApp = () => typeof window !== "undefined" && !!((window as unknown as { utopiaMac?: unknown; utopiaDesktop?: unknown }).utopiaMac ?? (window as unknown as { utopiaDesktop?: unknown }).utopiaDesktop); // the Mac app and the Windows and Linux app are the web build in a system web view
const macApp = () => typeof window !== "undefined" && !!(window as unknown as { utopiaMac?: unknown }).utopiaMac; // the Mac app is the web build in a WKWebView
const soloOf = (p: UtopiaPackage): Solo => ({ app: p.utopia.id, name: p.name, icon: p.utopia.icon, color: p.utopia.color });

/** What a platform can do with a child app, and when it can't do it itself, the steps to show the person. `done` true means it's on its way. */
export type Launch = { done: boolean; title: string; steps?: string[] };
/** Add an app to the device's own launcher as its own child app (its name and icon), opening Utopia into it in solo mode. */
export async function addToLauncher(pkg: UtopiaPackage): Promise<Launch> {
  const s = soloOf(pkg);
  if (isAndroid()) return addChildAndroid(s);
  if (isIOS()) return { done: false, title: `Add ${s.name} to your Home Screen`, steps: iosSteps(s) };
  if (macApp()) return { done: false, title: `Add ${s.name} to the Dock`, steps: macSteps(s) };
  return addChildWeb(s); // web (and Windows/Mac browsers)
}

const childIcons = (s: Solo, draw: typeof import("../device/solo").drawIcon) => {
  const png = (n: number, round?: boolean) => draw(s, n, round) ?? "";
  return [
    { src: png(192), sizes: "192x192", type: "image/png", purpose: "any" },
    { src: png(512), sizes: "512x512", type: "image/png", purpose: "any" },
    { src: png(512, false), sizes: "512x512", type: "image/png", purpose: "maskable" },
  ].filter((i) => i.src);
};
async function addChildWeb(s: Solo): Promise<Launch> {
  const { childManifest, childManifestUrl, drawIcon } = await import("../device/solo");
  const base = process.env.EXPO_BASE_URL ?? "", root = `${location.origin}${base}/`;
  const m = childManifest(s, root, childIcons(s, drawIcon)), url = childManifestUrl(root, s.app);
  try { await (await caches.open(CHILD_CACHE)).put(url, new Response(JSON.stringify(m), { headers: { "content-type": "application/manifest+json" } })); } catch { /* no Cache API: the link below still carries the manifest */ }
  const link = document.querySelector('link[rel="manifest"]'), prev = link?.getAttribute("href") ?? `${base}/manifest.webmanifest`;
  link?.setAttribute("href", url); // the browser's Install now adds this app, not Utopia
  if (installPrompt) {
    await installPrompt.prompt().catch(() => undefined);
    installPrompt = null;
    link?.setAttribute("href", prev); // Utopia is installable again
    return { done: true, title: `Installing ${s.name}` };
  }
  return { done: false, title: `Install ${s.name} as its own app`, steps: [
    "Open your browser's menu (⋮ or the install icon in the address bar).",
    `Choose Install ${s.name}, or Add to Home Screen.`,
    "It lands on your device with its own name and icon, and shares this library.",
  ] };
}
async function addChildAndroid(s: Solo): Promise<Launch> {
  const mod = requireOptionalNativeModule<{ pinShortcut(o: { id: string; label: string; url: string }): Promise<boolean> }>("UtopiaShortcuts");
  if (!mod?.pinShortcut) return { done: false, title: `Add ${s.name} to your Home Screen`, steps: [
    "This build doesn't include home-screen shortcuts yet — update Utopia to add them.",
    "Meanwhile, open Utopia as one app (Settings) and your launcher keeps it on the home screen.",
  ] };
  const { androidShortcut } = await import("../device/solo");
  const ok = await mod.pinShortcut(androidShortcut(s)).catch(() => false);
  return ok
    ? { done: true, title: `Added ${s.name} to your Home Screen`, steps: ["Some launchers add a small Utopia badge — that's Android's rule."] }
    : { done: false, title: "Your launcher didn't add the shortcut", steps: ["Some launchers ask you to confirm it.", "If nothing appeared, your launcher may not allow pinned shortcuts."] };
}
const childDeepLink = (id: string) => link(`app/${encodeURIComponent(id)}?solo=1`); // same as solo.childLink; inlined so these step builders stay sync and theme-free
const iosSteps = (s: Solo): string[] => [
  `Open ${s.name} in Safari, tap Share, then Add to Home Screen — it gets ${s.name}'s own name and icon.`,
  "iOS gives each Home Screen web app its own storage, so set up sync (a folder or share code) on first open to join this library.",
  `Or, in the Shortcuts app, add a shortcut named ${s.name} that opens the URL ${childDeepLink(s.app)}.`,
];
const macSteps = (s: Solo): string[] => [
  `Make a tiny app of its own: run  scripts/mac-child.sh "${s.name}" ${s.app}`,
  `It writes ~/Applications/${s.name}.app, which opens Utopia straight into ${s.name} and shares this library.`,
  "The Dock shows the child app with its own name and icon while its window is open.",
];

/** What registerPush() did, so Settings can say plainly where push works. */
export type PushRegister = { ok: boolean; token?: string; why?: string };
/**
 * Push from outside (N7): registers this device's Expo push token and keeps it in the synced registry, so the always-on runner
 * (packages/runner/*) can reach the phone while it's closed. Phones only. The web uses its own in-app/local notifications (reminders.ts),
 * and a Mac/Windows build can push to the owner's phones but can't be pushed to itself — so here they report that, change nothing,
 * and need no project id. Needs the EAS project id (app.json `extra.eas.projectId`), empty by default, so a build without one is
 * told rather than left to throw. Safe to call again: a refreshed token replaces the old.
 */
export async function registerPush(): Promise<PushRegister> {
  if (Platform.OS !== "ios" && Platform.OS !== "android")
    return { ok: false, why: "Push from outside works on phones only. This device uses its own in-app notifications." };
  try {
    const perm = (await Notifications.getPermissionsAsync()).granted || (await Notifications.requestPermissionsAsync()).granted;
    if (!perm) return { ok: false, why: "Turn on notifications for Utopia to get push from outside." };
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId || Constants.easConfig?.projectId;
    if (!projectId) return { ok: false, why: "No Expo project id is set for this build, so push from outside is off." };
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    if (!token) return { ok: false, why: "The phone didn't return a push token. Try again." };
    library.push.remember(token, Platform.OS);
    return { ok: true, token };
  } catch (e) {
    return { ok: false, why: e instanceof Error ? e.message : String(e) };
  }
}

/** Why a tool was stopped, in the person's language. */
const stopped = (e: ToolStopped) => {
  const n = e.why === "time" ? Math.round(e.limit / 1000) : e.why === "text" ? e.limit : Math.round(e.limit / 1048576);
  return e.why === "time" ? w("This tool took longer than {n} seconds, so it was stopped. Try a smaller file.", { n })
    : e.why === "input" ? w("The files were bigger than this tool may read ({n} MB), so it was stopped. Try a smaller file.", { n })
    : e.why === "output" ? w("The tool was making more than {n} MB of files, so it was stopped.", { n })
    : w("The tool's text result was longer than {n} characters, so it was stopped.", { n });
};
