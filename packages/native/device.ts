import { log } from "@utopia/net/log";
import { UserError, nm, notAllowed, speechTag, w } from "@utopia/util/say";
import { toast } from "@utopia/util/toast";
import { icsLeftOut, parseRule } from "@utopia/blocks/calendar";
import { AudioModule, RecordingPresets, createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync, type AudioRecorder } from "expo-audio";
import * as Battery from "expo-battery";
import * as Brightness from "expo-brightness";
import * as Device from "expo-device";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as Localization from "expo-localization";
import * as MediaLibrary from "expo-media-library";
import * as Network from "expo-network";
import * as Print from "expo-print";
import { CameraView, Camera, type BarcodeType } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import * as LocalAuth from "expo-local-authentication";
import { ExpoSpeechRecognitionModule as STT } from "expo-speech-recognition";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { HAPTIC_MS } from "@utopia/util/feel";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { Accelerometer, Barometer, Pedometer } from "expo-sensors";
import * as Sharing from "expo-sharing";
import * as Speech from "expo-speech";
import { Alert, AppState, Linking, Platform, Share } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core"; // what "expo" re-exports; unit tests can load this one
import { webPasskey } from "@utopia/sync/webPasskey";
import { canCheck, isLocked } from "@utopia/sync/applock";
import { hasLocked, openRows } from "@utopia/runtime/shut";
import { setHardware } from "@utopia/runtime/descriptor";
import { hold } from "@utopia/util/held";
import { openOut } from "@utopia/util/openOut";
import { copyText } from "./copyText";
import { webHeading, webMotion } from "./webSensors";
import { until } from "./until";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { v1to2 } from "@utopia/spec/src/v1to2";
import { appYaml, parseText } from "@utopia/blocks/yaml";
import { fullApp } from "@utopia/blocks/shortForm";
import { fileName, fileOf, folderFiles, readFile, sum } from "@utopia/sync/folder";
import { gltfProblem } from "@utopia/blocks/scene3d";
import { modelExt } from "@utopia/ai/text3d";
import { openFolder } from "@utopia/sync/store";
import { homeStore } from "@utopia/sync/sealed";
import { shownFor } from "./deviceModule";
import { remind, when } from "./reminders";
import { hand, mayDrop, mustOwn, nameFor, ownArgs, owns, sinceMoved } from "./ownFiles";
import "./calendarContacts";
import "./nfc";
import { b64, unb64 } from "@utopia/util/bytes";
import { runTool, ToolStopped, type FileIO, type Shown } from "@utopia/runtime/toolhost";
import { runConnector } from "@utopia/runtime/connectors";
import { daysBack, healthConnect, healthKit, HEALTH_TYPES, type HealthType } from "./health";
import { makePicture, type PictureArgs } from "./picture";
import { ocrImage, search as searchMedia, thumbnail, type MediaItem } from "./media";
import type { Solo } from "@utopia/device/solo"; // the runtime pieces load lazily in addToLauncher: solo.ts pulls the theme, which some node tests don't mock
import { link } from "@utopia/util/brand";
import { sendFile } from "@utopia/sync/files";
import { giveFile, showPlaying } from "@utopia/sync/browser";
import { desktop, desktopFile, fileUrl, onDesktop, type Desktop } from "@utopia/sync/desktop";
import { fetchBlob, NO_HOME } from "@utopia/sync/blobs";
import { elsewhere } from "@utopia/util/elsewhere";
import { defineNative, natives, type Call } from "./registry";

import { library } from "@utopia/util/libraryPort";
import { setNative } from "@utopia/util/nativePort";
import { setLoads } from "@utopia/util/loadPort";
import { MEDIA, doc, kept, mediaKey, named, sweep, taken, blobHome, wasLeftOut } from "@utopia/device/mediaStore";
export { kept, named, sweep, blobHome };
import { isAndroid, isIOS, isWeb, pick } from "@utopia/util/platform";
import { netFetch } from "@utopia/net/fetch";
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
  const r = n.request.content.data?.remind as { id?: string; urgency?: string } | undefined, calm = r?.id === "digest" && (await import("@utopia/ai/here")).working(); // the day's summary waits while you are working in an app
  const loud = !calm && !(await import("@utopia/device/modes")).hushed(String(n.request.content.data?.app ?? ""), r?.urgency);
  return { shouldShowBanner: loud, shouldShowList: true, shouldPlaySound: loud, shouldSetBadge: false };
} });
import { timeout } from "@utopia/util/time";
/** A native choice sheet; resolves the picked index, or -1 on cancel. */
const choose = (title: string, options: string[]) =>
  new Promise<number>((done) => Alert.alert(w(title), undefined, [...options.map((o, i) => ({ text: w(o), onPress: () => done(i) })), { text: w("Cancel"), style: "cancel" as const, onPress: () => done(-1) }], { cancelable: true, onDismiss: () => done(-1) }));
const MAX = 25 * 2 ** 20;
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
    taken(n);
    await kept.put(n, bytes, blob.type);
    return `media:${n}`;
  }
  const src = new File(uri), over = (src.size ?? 0) > MAX;
  if (over && media) throw big();
  const n = over ? nameFor(app, ext) : fileName(app, await src.digest("SHA-256"), ext), dest = doc(n); // the phone hashes it without loading it
  taken(n);
  if (!dest.exists) await src.copy(dest);
  return hand(app, media ? `media:${n}` : dest.uri);
}
/** Files never travel with a shared app; the person who added one gets it on their other devices through their own storage. True for them and for everybody else. */
const STAYS = "This file is only with the person who added it: photos, recordings and files don't reach others in a shared app. If you added it, sync your devices.";
const inShared = (n: string) => { const app = /^f-(.+)-[0-9a-f]{16}\./.exec(n)?.[1]; return !!app && !!library.shareOf(app); };
elsewhere.note = (uri) => {
  const n = fileOf(uri);
  return n && inShared(n) ? kept.has(n).then((here) => (here ? "" : STAYS), () => "") : undefined;
};
/** A media file this device doesn't have yet, once, then kept here: sealed from your storage (sync on), else plain from the folder. */
const fetchFile = (n: string) => fetchHere(n).catch((e) => { throw inShared(n) ? new UserError(STAYS) : e; });
async function fetchHere(n: string) {
  const home = await blobHome(true), s = await homeStore(await openFolder(true), library.vaultCode()).catch(() => null);
  const gone = () => new UserError("That file wasn't in the backup you restored. It is still on the device that added it, or in your sync folder if you sync: Settings → Storage.");
  if (!home && !s) throw wasLeftOut(n) ? gone() : new Error(NO_HOME);
  let b: Uint8Array | null = null;
  if (home) for (const k of library.mediaKeys()) if ((b = await fetchBlob(home, k, n).catch(() => null))) break;
  if (!b && s) b = await readFile(s, n);
  if (!b && wasLeftOut(n)) throw gone();
  if (!b) throw new UserError("That file hasn't reached {name} yet, or can't be opened here. Update Utopia on this device and on the one that added it, then sync both", { name: (home ?? s)!.name });
  await kept.put(n, b, "");
  return (await kept.url(n))!;
}
/** Keeps a 3D model (glb or gltf, 25 MB at most) as the app's own file: "media:<name>", for a Scene3D or ARScene node's `src`. Refuses anything else. */
export async function keepModel(app: string, bytes: Uint8Array): Promise<string> {
  const ext = modelExt(bytes), problem = ext ? gltfProblem(bytes) : "That file isn't a glTF model (glb or gltf)";
  if (!ext || problem) throw new Error(problem);
  const n = fileName(app, sum(bytes), ext);
  taken(n);
  await kept.put(n, bytes, ext === "glb" ? "model/gltf-binary" : "model/gltf+json");
  return `media:${n}`;
}
/** A model's `src` as something a loader can fetch: a kept file ("media:…") as this device's URL for it (fetched from the folder first when this device lacks it), anything else as it is. */
export async function modelUri(src: string): Promise<string> {
  const n = fileOf(src);
  return n ? (await kept.url(n)) ?? fetchFile(n) : src;
}
/** Keeps a finished recording: one too big to go to the other devices stays on this phone, and says so, or goes to the browser's downloads, never lost for its size. */
const keepTape = (uri: string, ext: string, app: string, media: boolean) => keep(uri, ext, app, media && (isWeb() || (new File(uri).size ?? 0) <= MAX)).then((kept) => {
  if (!isWeb() && !fileOf(kept)) toast(w("This device only"));
  return kept;
}, (e) => {
  if (!media || !isWeb()) throw e;
  Object.assign(document.createElement("a"), { href: uri, download: "recording" }).click();
  throw e;
});
async function playable(uri: string) {
  if (uri.startsWith("blob:")) await fetch(uri).catch(() => Promise.reject(new Error("That sound is gone since the page reloaded: add it again")));
  const n = fileOf(uri);
  if (n && !(!isWeb() && uri.startsWith("file:") && new File(uri).exists)) return (await kept.url(n)) ?? fetchFile(n); // another phone's file:// too
  if (!uri.startsWith("media:")) return uri;
  const hit = await caches.open(MEDIA).then((c) => c.match(mediaKey(uri.slice(6)))).catch(() => undefined);
  if (!hit) throw new UserError("That sound isn't on this device any more: add it again");
  return URL.createObjectURL(await hit.blob());
}
/** The one recording: its app, and how to end it (the audio mode goes back to playing). */
type Recording = { app: string; r?: AudioRecorder; end(): Promise<void> };
let recorder: Recording | null = null;
/** The sound the Mac app plays (one at a time), and the apps that keep its display on. */
let macSound: { end(): void } | null = null;
const macAwake = new Set<string>();
/** `play`'s sounds still going. */
const sounds = new Set<{ app: string; end(): void }>();
let turn = 0; // counts loop starts and stops: a start still loading when a newer one came gives up
let turns = 0; // names each sound held
/** The running {"native": "loop"}: ends it early (stop, or another loop starting). */
let looping: ((why: string) => void) | null = null, looper = ""; // and whose it is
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
/** The web's camera sheet (packages/kit/ScanSheet.tsx) answers `scan` here while it's mounted. */
export const webScan: { open?: (types: BarcodeType[]) => Promise<string | undefined> } = {};
const need = async (ok: Promise<{ granted: boolean }>, what: string) => {
  if (!(await ok).granted) throw notAllowed(what);
};
export { codeIn } from "@utopia/util/text";
const q = (o: Record<string, unknown>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");

/** Tool files, for the app that runs the tool: data URLs on the web, real files on phones. */
const toolFiles = (app: string): FileIO => ({
  read: async (uri) => (uri.startsWith("data:") ? unb64(uri.slice(uri.indexOf(",") + 1)) : (await mustOwn(app, uri), await new File(uri).bytes())),
  write: async (f) => {
    if (isWeb()) return `data:${f.mime || "application/octet-stream"};base64,${b64(f.data)}`;
    const out = new File(Paths.document, nameFor(app, f.name));
    out.write(f.data);
    return hand(app, out.uri);
  },
});

let door = false; // registered on first use; capabilities.ts is imported lazily: a static import made a cycle (capabilities -> runner/headless -> device -> this file) that handed headless runs the real native() past test mocks
export const toolDoor = async () => door || (door = true, (await import("@utopia/runtime/capabilities")).handle("tool.call", async ({ tool, input }, caller) => { // the one tool door: only a tool the caller's app lists in `uses` (or a built-in tool app), run in the tools' own sandbox: its inputs, files through toolFiles, no network
  const { mayCall } = await import("./toolUses"), no = mayCall(caller.id, tool);
  if (no) return { ok: false, code: "denied", text: no };
  if ((await import("./toolData")).isDataTool(tool)) { // the data family: pure functions on the rows given, nothing else
    try { return { ok: true, value: (await import("./toolData")).runDataTool(tool, input) }; } catch (e) { return { ok: false, code: "failed", text: (e as Error).message }; }
  }
  const run = runTool(tool, input, toolFiles(caller.id));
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
export async function native(kind: string, given: unknown, app = ""): Promise<unknown> {
  const def = natives.get(kind);
  if (!def?.run) throw new Error(`Unknown native ${kind}`);
  const args = sinceMoved(given), a = (args ?? {}) as Record<string, unknown>;
  await ownArgs(app, kind, args);
  // the Mac app: the ops its shell lists as native answer here with the phones' shape (desktop/mac/ops); the rest run in the page as on the web
  const m = desktopApp() ? await desktop() : null;
  if (kind === "addEvent" && m?.native.includes(kind)) {
    const from = a.at ?? a.start ?? Date.now(), at = typeof from === "number" ? from : when(from).getTime(); // the phones' rule; an older shell takes only a time with a zone, so it gets ms
    if (!Number.isFinite(at)) throw new UserError("That isn't a date");
    return m.call(kind, { ...a, at, ...(a.rule && !a.repeat ? { repeat: macRepeat(a.rule) } : {}) }).then(() => true); // apps ask `if` on this answer
  }
  if (m?.native.includes(kind) && kind !== "awake") return m.call(kind, typeof args === "string" ? { text: args } : typeof args === "number" ? { count: args } : typeof args === "boolean" ? { on: args } : a);
  const why = await def.available?.();
  if (why) throw new Error(why);
  return def.run({ kind, args, a, text: typeof args === "string" ? args : String(a.text ?? a.message ?? ""), web: isWeb(), app });
}

const noReading = (): never => { throw new UserError("The sensor gave no reading"); };
/** `rule` (RRULE, what phones and the web take) as the Mac op's `repeat`; a part it can't say is refused rather than dropped. */
function macRepeat(rule: unknown) {
  const r = parseRule(rule);
  if (!r || r.bymonthday || r.bymonth || r.bysetpos || r.byday?.some((d) => d.n)) throw new UserError("This repeat can't be added on the Mac");
  return { freq: r.freq.toLowerCase(), interval: r.interval, ...(r.count && { count: r.count }), ...(r.until && { until: Date.parse(`${r.until}T23:59:59`) }), ...(r.byday && { days: r.byday.map((d) => d.d + 1) }) };
}

// Each native registers here (registry.ts; its permission is in catalog.ts, which package.ts reads without loading the device modules).
defineNative("tool", { run: async ({ a, app }: Call) => {
{ // a built-in tool (packages/tools, if Utopia has them): through the action engine as `tool.call` (ADR 0065), which lets only the tools the app lists in `uses` run
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // two frames: "Running…" is on screen before heavy work holds the JS thread
  await toolDoor();
  const r = await (await import("@utopia/runtime/capabilities")).execute<Shown>("tool.call", { tool: String(a.id), input: (a.input ?? {}) as Record<string, unknown> }, { kind: "app", id: app });
  return r.ok ? r.value : { ok: false, text: `⚠️ ${r.text}`, files: [] };
}
} });
defineNative("publish", { run: async ({ a, app }: Call) => {
// an event on the data channel, under the calling app's own id (channel.ts checks it)
  return (await import("@utopia/sync/channel")).open(app).publish(String(a.event ?? ""), a.data);
} });
defineNative("connector", { run: async ({ a, app }: Call) => {
// an outside service the app lists, on the account you connected (connectors.ts): never the token itself
  return runConnector(app, library.mayUse(app)?.utopia.connectors, a);
} });
defineNative("shareFile", { run: async ({ a, web }: Call) => {
{ // a tool's result: its file if it made one, else its text; or text an app made, as a named file ({name, text, mime})
  if (typeof a.name === "string" && a.name && typeof a.text === "string") {
    const out = a.mime === "text/calendar" ? icsLeftOut(a.text) : [];
    if (!out.length || a.text.includes("BEGIN:VEVENT")) await sendFile(a.name.replace(/[\\/:]/g, "-"), a.text, String(a.mime ?? "text/plain"));
    if (out.length) throw new UserError("No date, left out: {things}.", { things: out.map((t) => `“${t}”`).join(", ") }); // said after the file went out
    return;
  }
  const f = (a as Partial<Shown>).files?.[0];
  if (!f) return native("share", String(a.text ?? ""));
  if (web) return void (await giveFile(f.uri, f.name, f.mime));
  return void (await Sharing.shareAsync(f.uri, { mimeType: f.mime || undefined, dialogTitle: f.name }));
}
} });
const BUZZ = HAPTIC_MS;
defineNative("haptic", { run: async ({ web, a }: Call) => {
  const kind = (typeof a.kind === "string" && a.kind in BUZZ ? a.kind : "light") as keyof typeof BUZZ, pattern = Array.isArray(a.pattern) ? (a.pattern as number[]) : null;
  if (web) return void navigator.vibrate?.(pattern ?? BUZZ[kind]);
  if (pattern) { for (const [i, ms] of pattern.entries()) if (i % 2 === 0) { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); await new Promise((r) => setTimeout(r, ms + (pattern[i + 1] ?? 0))); } return; }
  if (kind === "select") return void Haptics.selectionAsync();
  if (kind === "success" || kind === "warning" || kind === "error") return void Haptics.notificationAsync(Haptics.NotificationFeedbackType[kind === "success" ? "Success" : kind === "warning" ? "Warning" : "Error"]);
  return void Haptics.impactAsync(Haptics.ImpactFeedbackStyle[kind === "light" ? "Light" : kind === "medium" ? "Medium" : "Heavy"]);
} });
defineNative("share", { run: async ({ text, web }: Call) => {
  if (web) return navigator.share ? navigator.share({ text }).catch((e: Error) => { if (e.name !== "AbortError") throw e; }) : copyText(text);
  return void (await Share.share({ message: text }));
} });
defineNative("clipboard", { run: async ({ text }: Call) => {
  return copyText(text);
} });
defineNative("speak", { run: async ({ text, a }: Call) => {
  return void Speech.speak(text, { language: typeof a.lang === "string" ? a.lang : speechTag(), rate: typeof a.rate === "number" ? a.rate : undefined, pitch: typeof a.pitch === "number" ? a.pitch : undefined });
} });
defineNative("openUrl", { run: async ({ args, a }: Call) => {
  return openOut(String(typeof args === "string" ? args : a.url));
} });
defineNative("pickImage", { run: async ({ a, web, app }: Call) => {
{
  const m = web ? await desktopFile("pickImage") : undefined; // the Mac app's open panel
  if (m !== undefined) return m ? keepPhoto(m, app) : undefined;
  // camera:true → let the person choose camera or library; camera:false → library only
  const pick = web || !a.camera ? 1 : await choose("Add a photo", ["Take photo", "Choose from library"]);
  if (pick < 0) return undefined;
  if (pick === 0) await need(ImagePicker.requestCameraPermissionsAsync(), "camera");
  const r = pick === 0 ? await ImagePicker.launchCameraAsync({ quality: 0.6 }) : await ImagePicker.launchImageLibraryAsync({ quality: 0.6 });
  return r.canceled ? undefined : keepPhoto(r.assets[0].uri, app);
}
} });
defineNative("location", { run: async () => {
{
  if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw notAllowed("location");
  const pos = await timeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 15000, "No GPS fix").catch(() => Location.getLastKnownPositionAsync());
  if (!pos) throw new UserError("Couldn't find where you are. Try again outside or with Wi-Fi on.");
  return { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) };
}
} });
defineNative("heading", { run: async ({ web }: Call) => {
{
  if (web) return webHeading();
  if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new UserError("Compass isn't available here");
  const h = await timeout(Location.getHeadingAsync(), 8000, "No compass reading (no magnetometer?)").catch((e) => { throw new Error(e?.message || "This device has no compass"); });
  const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
  if (!(deg >= 0)) throw new UserError("This device has no compass");
  return Math.round(deg);
}
} });
defineNative("dictate", { run: async ({ a, app }: Call) => {
{
  if (!STT.isRecognitionAvailable()) throw new UserError("Speech recognition isn't available on this device");
  await need(STT.requestPermissionsAsync(), "speech recognition");
  let heard = "";
  return until(app, "dictate", "microphone", 60_000, () => heard, (done, fail) => {
    const subs = [
      STT.addListener("result", (e) => void (heard = e.results[0]?.transcript ?? heard)),
      STT.addListener("error", (e) => (e.error === "no-speech" ? done("") : fail(new Error(e.message)))),
      STT.addListener("end", () => done(heard)),
    ];
    STT.start({ lang: String(a.lang ?? speechTag()), interimResults: true, continuous: false });
    return () => (subs.forEach((x) => x.remove()), STT.stop());
  });
}
} });
/** Record: a tap starts it, the next one ends it; with `stop` it only ever ends, and answers nothing when this app had nothing going. */
defineNative("record", { run: async (call: Call) => {
  if (!call.a.stop) return tapRecord(call);
  const sound = recorder?.app === call.app ? await tapRecord(call) : undefined;
  if (sound !== "recording") return sound;
  await recorder?.end(); // it was still starting
  return undefined;
} });
const tapRecord = async ({ a, web, app }: Call) => {
{
  // first call starts, second call stops and returns the saved audio
  if (recorder && recorder.app !== app) throw new UserError("Another app is recording");
  const m = web && !recorder?.r ? await onDesktop<"recording" | { data: string; mime: string }>("record") : undefined; // the Mac app records
  if (m !== undefined) {
    if (m !== "recording") return (await recorder?.end(), keepTape(fileUrl(m), "", app, a.keep === false));
    const drop = hold(app, "record", "microphone", async () => (await recorder?.end(), void (await onDesktop("record"))), true);
    recorder = { app, end: async () => (drop(), void (recorder = null)) };
    return m;
  }
  if (recorder) {
    const r = recorder.r;
    if (!r) return "recording"; // tapped again while it was starting
    await recorder.end();
    return r.uri ? keepTape(r.uri, web ? "" : "m4a", app, a.keep === false) : undefined; // the web's recording type gives its extension
  }
  await need(requestRecordingPermissionsAsync(), "microphone");
  let gone = false;
  const me: Recording = (recorder = { app, end: async () => {
    drop();
    gone = true;
    if (recorder === me) recorder = null;
    try { await me.r?.stop(); } finally { await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); }
  } });
  const drop = hold(app, "record", "microphone", () => me.end(), true); // leaving the screen would throw the audio away
  try {
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    const r = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
    await r.prepareToRecordAsync();
    if (gone) return void (await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })); // its app closed meanwhile
    r.record();
    me.r = r;
  } catch (e) {
    await me.end();
    throw e;
  }
  return "recording";
}
};
/** A local audio file as the Mac app's play takes it. */
const macAudio = async (src: string, title: unknown) => {
  const blob = await (await fetch(src)).blob();
  return { data: b64(await blob.arrayBuffer()), mime: blob.type, title };
};
/** The Mac app plays it; false: the page has to. AVFoundation can't open WebM, a browser's voice note. */
const onMac = async (m: Desktop, src: string, title: unknown) => {
  if (/^https?:/.test(src)) return m.call("play", { url: src, title }).then(() => true);
  const sound = await macAudio(src, title), took = !/webm|ogg/.test(sound.mime) && (await m.call("play", sound).then(() => true, () => false));
  if (!took) macSound?.end(); // as when the Mac takes the new one
  return took;
};
defineNative("play", { run: async ({ args, a, web, app }: Call) => {
  let on: { pause(): void; remove(): void } | undefined, sub: { remove(): void } | undefined, over = false;
  const sound = { app, end: () => {
    over = true;
    sounds.delete(sound);
    drop();
    sub?.remove();
    on?.pause();
    on?.remove();
  } };
  sounds.add(sound);
  const drop = hold(app, `play:${++turns}`, null, sound.end, true);
  let src: string;
  try {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    src = await playable(String(typeof args === "string" ? args : a.uri));
    const m = web ? await desktop() : null; // the Mac app plays it, with Now Playing
    if (m?.has("play") && (await onMac(m, src, a.title))) {
      const was = macSound, forget = () => macSound === sound && ((macSound = null), true), ended = (e: Event) => { if ((e as CustomEvent).detail?.op === "play" && forget()) sound.end(); };
      macSound = sound;
      was?.end(); // the shell let go of it for this one
      addEventListener("utopia-mac", ended);
      sub = { remove: () => removeEventListener("utopia-mac", ended) };
      on = { pause: () => undefined, remove: () => void (forget() && m.call("play", { stop: true }).catch(() => undefined)) }; // a shell from before `stop` refuses it
      if (over) sound.end(); // stopped while it loaded
      return;
    }
  } catch (e) {
    sound.end();
    throw e;
  }
  if (over) return; // stopped while it loaded
  const player = (on = createAudioPlayer(src));
  if (web) showPlaying(String(a.title ?? "Utopia"), player);
  player.play(); // held from the start: Stop and the app closing reach it even if this throws
  sub = player.addListener("playbackStatusUpdate", (st) => void (st.didJustFinish && sound.end()));
} });
defineNative("dropFile", { run: async ({ args, a, web, app }: Call) => {
{ // frees a file pickFile/record kept, once the app no longer needs it
  const uri = String(typeof args === "string" ? args : (a.uri ?? "")), n = fileOf(uri);
  if (n && !(await owns(app, uri))) return false;
  if (n) { // once the app has saved its change; kept while anything here still names it (the same file twice, History)
    setTimeout(() => void sweep([n]).catch(() => undefined), 2000);
    return true;
  }
  if (uri.startsWith("media:")) return caches.open(MEDIA).then((c) => c.delete(mediaKey(uri.slice(6))));
  if (!web && mayDrop(app, uri)) return (new File(uri).delete(), true);
  return false;
}
} });
defineNative("loop", { run: async ({ a, app }: Call) => {
{
  // Plays a queue of sounds in order, each its own number of `times` (or one `uri`), round after round: `rounds` times
  // (one uri: `times`), `for` a while or `until` a clock time; with the screen off too (background audio + lock-screen
  // controls). With nothing to play it only waits (YouTube loops). Resolves {played, why: count|time|stopped} at the end.
  if (a.stop) { // only the caller's own
    if (looper === app) { turn++; looping?.("stopped"); }
    return (sounds.forEach((x) => x.app === app && x.end()), "stopped");
  }
  looping?.("stopped");
  const mine = ++turn;
  looper = app;
  const drop = hold(app, "loop", null, () => void (mine === turn && (turn++, looping?.("stopped"))), true);
  const list = (Array.isArray(a.queue) ? a.queue : a.uri ? [{ uri: a.uri, title: a.title }] : []) as Record<string, unknown>[];
  const queue = await Promise.all(list.filter((q) => q?.uri).map(async (q) => {
    const uri = await playable(String(q.uri));
    return { uri, made: uri !== String(q.uri), title: String(q.title || q.name || a.title || "Audio loop"), times: Math.max(1, Math.floor(Number(q.times) || 1)) };
  }));
  const rounds = Math.floor(Number(Array.isArray(a.queue) ? a.rounds : a.times) || 0), endsAt = loopEndsAt(a);
  if (queue.length) await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix", allowsRecording: false });
  const revoke = () => queue.forEach((q) => q.made && URL.revokeObjectURL(q.uri));
  if (mine !== turn) return (revoke(), { played: 0, why: "stopped" });
  const player = queue.length ? createAudioPlayer(queue[0].uri) : null;
  let played = 0, at = 0, reps = 0, round = 0;
  const show = () => player?.setActiveForLockScreen(true, { title: shownFor(app) ?? queue[at].title, artist: "Utopia" });
  return new Promise((done) => {
    const end = (why: string) => {
      if (looping !== end) return;
      looping = null;
      drop();
      clearTimeout(timer);
      sub?.remove();
      player?.pause();
      player?.setActiveForLockScreen(false);
      player?.remove();
      revoke();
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
defineNative("unlock", { run: async ({ a, web }: Call) => {
{
  if (web) {
    const r = await webPasskey();
    if (r !== "none") return r === "ok";
    throw new UserError("Face ID / fingerprint isn't set up on this device");
  }
  if (!(await canCheck())) throw new UserError("Face ID / fingerprint isn't set up on this device");
  return (await LocalAuth.authenticateAsync({ promptMessage: String(a.reason ?? "Unlock") })).success;
}
} });
defineNative("scan", { run: async ({ web, app }: Call) => {
{
  const codes: BarcodeType[] = ["qr", "ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "pdf417", "datamatrix"];
  await need(Camera.requestCameraPermissionsAsync(), "camera");
  if (web) {
    if (!webScan.open) throw new UserError("Scanning needs the app's screen open");
    return webScan.open(codes);
  }
  // an iPhone says nothing when its scanner is swiped away, hence the limit
  return until<string | undefined>(app, "scan", "camera", 5 * 60_000, () => undefined, (done, fail) => {
    // Android's scanner is its own screen: coming back without a code means it was closed.
    const sub = CameraView.onModernBarcodeScanned((e) => (isIOS() && CameraView.dismissScanner(), done(e.data)));
    const back = AppState.addEventListener("change", (s) => s === "active" && setTimeout(done, 800));
    CameraView.launchScanner({ barcodeTypes: codes }).catch(fail); // no scanner on this device
    return () => (sub.remove(), back.remove());
  });
}
} });
defineNative("battery", { run: async ({ web }: Call) => {
{
  const level = web ? (await (navigator as unknown as { getBattery?: () => Promise<{ level: number }> }).getBattery?.())?.level : await Battery.getBatteryLevelAsync();
  if (level == null || level < 0) throw new UserError("Battery level isn't available here");
  return Math.round(level * 100);
}
} });
defineNative("call", { run: async ({ args, a }: Call) => {
  return openOut(`tel:${String(typeof args === "string" ? args : a.phone).replace(/[^\d+]/g, "")}`);
} });
defineNative("sms", { run: async ({ a }: Call) => {
  return openOut(`sms:${String(a.phone ?? "").replace(/[^\d+]/g, "")}${isIOS() ? "&" : "?"}${q({ body: a.text })}`);
} });
defineNative("email", { run: async ({ a }: Call) => {
  return openOut(`mailto:${encodeURIComponent(String(a.to ?? "")).replace(/%40/g, "@").replace(/%2C/g, ",")}?${q({ subject: a.subject, body: a.text })}`);
} });
const MAX_TEXT = 1_000_000; // of a reply or a picked text file: an app holds it whole
defineNative("fetch", { run: async ({ args, a, app }: Call) => {
{
  const url = String(typeof args === "string" ? args : a.url);
  const r = await timeout(netFetch(app || "shell")(url, { headers: { accept: "application/json" } }), 15000, "The site didn't answer");
  if (!r.ok) throw r.status === 404 ? new UserError("Not found") : new UserError("{host} said {status}", { host: new URL(url).hostname, status: r.status });
  const body = await r.text();
  if (body.length > MAX_TEXT) throw new UserError("That reply is too big");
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
    if (text != null && text.length > MAX_TEXT) throw new UserError("That file is {size} MB; the limit is {limit} MB. Split it into smaller files, then try again.", { size: Math.ceil(text.length / 1e5) / 10, limit: 1 });
    return text == null ? undefined : { name: "", text };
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
    if (!(await HC.initialize())) throw new UserError("Step counting needs Health Connect");
    const steps = (l: { recordType: string }[]) => l.some((p) => p.recordType === "Steps");
    if (!steps(await HC.getGrantedPermissions()) && !steps(await HC.requestPermission([{ accessType: "read", recordType: "Steps" }]))) {
      HC.openHealthConnectSettings(); // Android won't ask twice: send the person to the switch
      throw new UserError("Turn on Steps for Utopia in Health Connect, then try again");
    }
    return (await HC.aggregateRecord({ recordType: "Steps", timeRangeFilter: { operator: "between", startTime: start.toISOString(), endTime: new Date().toISOString() } })).COUNT_TOTAL ?? 0;
  }
  if (web || !(await Pedometer.isAvailableAsync()) || !(await Pedometer.requestPermissionsAsync()).granted) throw new UserError("Step counting isn't available on this device");
  return (await Pedometer.getStepCountAsync(start, new Date())).steps;
}
} });
defineNative("health", { run: async ({ args, a }: Call) => {
{ // health.ts: per-day numbers, or workouts; phones and iPads only
  const type = String(typeof args === "string" ? args : a.type) as HealthType;
  if (!HEALTH_TYPES.includes(type)) throw new UserError("Health data type must be one of {types}", { types: HEALTH_TYPES.join(", ") });
  if (isAndroid()) return healthConnect(require("react-native-health-connect"), type, daysBack(a.days));
  if (isIOS()) return healthKit(require("@kingstinct/react-native-healthkit"), type, daysBack(a.days));
  throw new UserError("Health data isn't available here: only iPhone, iPad and Android phones have it");
}
} });
defineNative("paste", { run: async () => {
  return (await Clipboard.getStringAsync()) || "";
} });
for (const k of ["print", "pdf"]) defineNative(k, { run: async ({ kind, args, a, web, app }: Call) => {
{
  // text or markdown (or html) → the system print sheet, or a PDF to share; the web prints, where "Save as PDF" is one tap
  const src = String(a.html ?? a.text ?? args ?? ""), title = a.title ? `<h1>${String(a.title)}</h1>` : "";
  // the app's own words and pictures, and pictures from its hosts: a page made to be printed loads and runs nothing else
  const from = (library.mayUse(app)?.utopia.hosts ?? []).filter((h) => /^[\w.-]+$/.test(h)).map((h) => `https://${h} https://*.${h}`).join(" ");
  const html = `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: file: ${from}; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'"></head><body style="font: 15px -apple-system, Roboto, sans-serif; padding: 24px">${title}${/^\s*</.test(src) ? src : (await import("react-native-markdown-display")).MarkdownIt({ linkify: true }).render(src)}</body></html>`.replace(/<meta\b(?! http-equiv="Content-Security-Policy")/gi, "<x-meta");
  if (kind === "pdf" && web) { // the Mac app writes the PDF where the person chooses (null: they didn't)
    const saved = await onDesktop<string | null>("pdf", { html, title: a.title });
    if (saved !== undefined) return saved ?? undefined;
  }
  if (kind === "print" || web) return void (await Print.printAsync({ html }));
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
  return hand(app, uri);
}
} });
defineNative("awake", { run: async ({ args, a, app }: Call) => {
// keep the screen on (args false turns it back off); best effort: a refused wake lock never stops the app's action
  try {
    const tag = `utopia:${app}`, m = desktopApp() ? await desktop() : null, mac = m?.native.includes("awake") ? m : null; // the desktop app holds one for all, so it is let go with the last app
    const off = async () => (mac ? void (macAwake.delete(app) && !macAwake.size && (await mac.call("awake", { on: false }))) : deactivateKeepAwake(tag)); // one tag per app: another app's wish stays
    if (args === false || a.on === false) return await off(), false;
    if (mac) macAwake.add(app), await mac.call("awake", { on: true });
    else await activateKeepAwakeAsync(tag);
    hold(app, "awake", null, off);
    return true;
  } catch {
    return false;
  }
} });
defineNative("brightness", { run: async ({ args, a, web }: Call) => {
{
  if (web) throw new UserError("Screen brightness needs the Utopia phone app");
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
defineNative("motion", { run: async ({ a, web, app }: Call) => {
{
  // tilt right now ({x, y, z} in g), or {"shake": seconds} → true once the phone is shaken, false if not in time
  const shake = Number(a.shake) || 0;
  if (web) return webMotion(shake);
  if (!(await Accelerometer.isAvailableAsync())) throw new UserError("This device has no motion sensor");
  Accelerometer.setUpdateInterval(80);
  return until<unknown>(app, "motion", null, shake ? shake * 1000 : 5000, () => (shake ? false : noReading()), (done) => {
    const sub = Accelerometer.addListener(({ x, y, z }) => (!shake ? done({ x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2) }) : Math.hypot(x, y, z) > 2.2 && done(true)));
    return () => sub.remove();
  });
}
} });
defineNative("pressure", { run: async ({ web, app }: Call) => {
{
  if (web || !(await Barometer.isAvailableAsync())) throw new UserError("This device has no barometer");
  return until<unknown>(app, "pressure", null, 5000, noReading, (done) => {
    const sub = Barometer.addListener(({ pressure }) => done({ hPa: +pressure.toFixed(1), altitude: Math.round(44330 * (1 - (pressure / 1013.25) ** 0.1903)) }));
    return () => sub.remove();
  });
}
} });
defineNative("address", { run: async ({ a, web }: Call) => {
{
  if (web) throw new UserError("Street addresses need the Utopia phone app");
  if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw notAllowed("location");
  const at = a.lat != null ? { latitude: Number(a.lat), longitude: Number(a.lng) } : (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })).coords;
  const [p] = await Location.reverseGeocodeAsync(at);
  return p && { name: p.name ?? "", street: [p.streetNumber, p.street].filter(Boolean).join(" "), city: p.city ?? "", region: p.region ?? "", country: p.country ?? "", postal: p.postalCode ?? "", text: [p.name, p.city, p.country].filter(Boolean).join(", ") };
}
} });
defineNative("navigate", { run: async ({ args, a }: Call) => {
{
  const to = encodeURIComponent(a.lat != null ? `${a.lat},${a.lng}` : String(a.to ?? args));
  return openOut(isIOS() ? `https://maps.apple.com/?daddr=${to}` : `https://www.google.com/maps/dir/?api=1&destination=${to}`);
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
  const uri = await modelUri(String(a.uri ?? args)); // this device's copy of one added on another
  if (web) {
    const saved = await onDesktop<string>("savePhoto", { data: b64(await (await fetch(uri)).arrayBuffer()) }); // Photos, through the Mac app
    return saved ?? void Object.assign(document.createElement("a"), { href: uri, download: "photo.jpg" }).click();
  }
  if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw notAllowed("photos");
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
  if (pick === 0) await need(ImagePicker.requestCameraPermissionsAsync(), "camera");
  const opts = { mediaTypes: ["videos" as const], videoMaxDuration: Number(a.seconds) || 60 };
  const r = pick === 0 ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  return r.canceled ? undefined : keep(r.assets[0].uri, "mp4", app);
}
} });
defineNative("thumbnail", { run: async ({ args, a, web }: Call) => {
{ // media.ts: a small thumbnail for an attachment (pickImage/pickFile/folder). Web makes one with a canvas; phones keep the full-res file, which Image/Media renders downscaled.
  const uri = String(typeof args === "string" ? args : a.uri ?? "");
  if (!uri) throw new UserError("thumbnail needs an image uri");
  return web ? ((await onDesktop<string>("thumbnail", { data: b64(await (await fetch(uri)).arrayBuffer()), size: Number(a.size) || 256 })) ?? thumbnail(uri, Number(a.size) || 256)) : uri;
}
} });
defineNative("ocr", { run: async ({ args, a, text, web }: Call) => {
{ // text from a photo, on the device: Apple Vision / ML Kit (expo-text-extractor) on phones, Vision through the Mac app, else the browser's own detector
  const uri = await modelUri(String(typeof args === "string" ? args : a.uri ?? ""));
  if (!uri) throw new UserError("ocr needs an image uri");
  if (!web) {
    const ocr = requireOptionalNativeModule<{ isSupported: boolean; extractTextFromImage(uri: string): Promise<string[]> }>("ExpoTextExtractor"); // expo-text-extractor
    if (!ocr?.isSupported) throw new UserError("Reading text from photos isn't available in this Utopia build on this device");
    return (await ocr.extractTextFromImage(uri)).join("\n");
  }
  const m = desktopApp() ? await desktop() : null;
  const text = m?.has("ocr") ? await m.call<string>("ocr", { data: b64(await (await fetch(uri)).arrayBuffer()) }) : await ocrImage(uri);
  if (text === null) throw new UserError("This browser can't read text from images");
  return text;
}
} });
defineNative("mediaSearch", { run: async ({ args, a }: Call) => {
// on-device ranking over media text (OCR, captions, transcripts, file names); nothing leaves the device → [{id, score}] best first
  return searchMedia(String(a.query ?? (typeof args === "string" ? args : "")), Array.isArray(a.items) ? (a.items as MediaItem[]) : [], Number(a.limit) || 20);
} });
// picture.tsx: an Svg / Skia / VegaChart drawing as a PNG kept in the app's files → its uri (for Image, a widget, a notification's `image`)
defineNative("picture", { run: async ({ a, app }: Call) => keep(await makePicture(a as PictureArgs, library.mayUse(app)?.utopia.hosts ?? []), "png", app) });
defineNative("settings", { run: async ({ web }: Call) => {
  if (web) throw new UserError("There are no device settings to open here. Use your browser's site settings");
  return void Linking.openSettings();
} });
defineNative("folder", { run: async ({ app }: Call) => {
{
  // the person's own files in their Utopia folder → [{id, name, url}] for Media / Image
  const s = await openFolder(); // your own files: never sealed
  if (!s) throw new UserError("Connect a folder in Utopia Settings first");
  return (await folderFiles(s)).map((f) => ({ ...f, url: hand(app, f.url) }));
}
} });
/** Whether a text an app hands over has words of an entry the person locked, that no open one has too. */
const saysLocked = (app: string, text: string) => Object.values(library.data(app) ?? {}).some((l) => {
  if (!Array.isArray(l) || !hasLocked(app, { l })) return false;
  const free = openRows(l, app), words = (rows: unknown[]) => rows.flatMap((r) => Object.entries(r ?? {}).flatMap(([k, v]) => (k !== "id" && typeof v === "string" && v.trim().length > 2 ? [v.trim()] : []))), open = new Set(words(free));
  return words(l.filter((r) => !free.includes(r))).some((v) => !open.has(v) && text.includes(v));
});
defineNative("notify", { run: async ({ a, app }: Call) => {
// reminders.ts; returns the reminder's id. It reaches the inbox when it comes due, so callers don't note it.
  if (a.follows) { // set from the saved row (follow.ts); only an older Utopia sets it from this call
    if (await (await import("./follow")).canRing()) return "follows";
    const why = "Saved. Notifications are off, so it won't ring. Turn them on in your device or browser settings."; // thrown, so the save never says "Reminder set"
    Alert.alert(w(why), undefined, [{ text: w("Not now"), style: "cancel" }, { text: w("Open settings"), onPress: () => void Linking.openSettings() }]);
    throw new UserError(why);
  }
  return remind(a.cancel == null && (isLocked(app) || saysLocked(app, `${a.title ?? ""}\n${a.body ?? ""}`)) ? { ...a, title: library.get(app)?.name ?? "Reminder", body: "Locked: open the app to see it" } : a, app || "utopia"); // a locked app's reminders carry none of its data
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

const childIcons = (s: Solo, draw: typeof import("@utopia/device/solo").drawIcon) => {
  const png = (n: number, round?: boolean) => draw(s, n, round) ?? "";
  return [
    { src: png(192), sizes: "192x192", type: "image/png", purpose: "any" },
    { src: png(512), sizes: "512x512", type: "image/png", purpose: "any" },
    { src: png(512, false), sizes: "512x512", type: "image/png", purpose: "maskable" },
  ].filter((i) => i.src);
};
async function addChildWeb(s: Solo): Promise<Launch> {
  const { childManifest, childManifestUrl, drawIcon } = await import("@utopia/device/solo");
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
  const mod = requireOptionalNativeModule<{ pin(key: string, label: string, url: string): boolean }>("UtopiaVoice"); // modules/utopia-voice pins a quick action the same way
  if (!mod?.pin) return { done: false, title: `Add ${s.name} to your Home Screen`, steps: [
    "This build doesn't include home-screen shortcuts yet — update Utopia to add them.",
    "Meanwhile, open Utopia as one app (Settings) and your launcher keeps it on the home screen.",
  ] };
  const { androidShortcut } = await import("@utopia/device/solo");
  const { id, label, url } = androidShortcut(s);
  let ok = false;
  try { ok = mod.pin(`app:${id}`, label, url); } catch (e) { log(id, "action", `couldn't pin a shortcut: ${(e as Error).message}`); }
  return ok // the launcher asks before it adds it
    ? { done: true, title: `Add ${s.name} to your Home Screen`, steps: ["Some launchers ask you to confirm it.", "If nothing appeared, your launcher may not allow pinned shortcuts."] }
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
setNative(native); // device/chat.ts reaches the bridge through the port (ADR 0097)
setLoads({ erase: () => import("./erase") }); // the device rounds erase through the port
