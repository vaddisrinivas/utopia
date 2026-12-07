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
import { CameraView, Camera } from "expo-camera";
import * as Clipboard from "expo-clipboard";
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
import type { JsonObject } from "../a2ui";
import { parsePackage, type UtopiaPackage } from "./package";
import { admit, type Signed } from "./sign";
import { folderFiles, syncFolder, type Snapshot } from "./folder";
import { openFolder } from "./store";
import { merge3, space, syncOnce } from "./sync";
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { TOOLS } from "./tools";
import { b64 as b64std, unb64 as unb64std } from "./tools/kit";
import { runTool, type FileIO, type Shown } from "./tools/run";

/** Everything device-side: the local library (localStorage on every platform), files, links, native ops. */
const ls = () => globalThis.localStorage;
const read = <T,>(k: string, fallback: T): T => {
  try {
    return JSON.parse(ls().getItem(k) ?? "") as T;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => ls().setItem(k, JSON.stringify(v));

const keys: Record<string, ReturnType<typeof space>> = {};
const synced = new Set<() => void>();
const saved = new Set<(id: string, before: JsonObject | undefined, after: JsonObject) => void>();
export type Note = { app: string; title: string; body: string; at: number };
let soon: ReturnType<typeof setTimeout> | undefined;

export const library = {
  ids: () => read<string[]>("utopia:apps", []),
  get: (id: string) => read<UtopiaPackage | null>(`utopia:pkg:${id}`, null),
  all: () => library.ids().map(library.get).filter((p): p is UtopiaPackage => !!p),
  /** Installs or updates. Refuses tampered packages, and updates not signed by the key this device first saw for the app. */
  install(pkg: UtopiaPackage) {
    const signer = admit(pkg as Signed, library.signer(pkg.utopia.id));
    if (signer) ls().setItem(`utopia:signer:${pkg.utopia.id}`, signer);
    write(`utopia:pkg:${pkg.utopia.id}`, pkg);
    if (!library.ids().includes(pkg.utopia.id)) write("utopia:apps", [pkg.utopia.id, ...library.ids()]); // an update keeps its place
  },
  signer: (id: string) => ls().getItem(`utopia:signer:${id}`) ?? "",
  remove(id: string) {
    ["pkg", "data", "grant", "signer"].forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
    write("utopia:apps", library.ids().filter((i) => i !== id));
  },
  data: (id: string): JsonObject | undefined => read<JsonObject | undefined>(`utopia:data:${id}`, undefined),
  save(id: string, data: JsonObject) {
    const before = library.data(id);
    write(`utopia:data:${id}`, data);
    saved.forEach((f) => f(id, before, data));
    library.syncSoon();
  },
  /** Listeners on every save (the workflow engine). */
  onSave: (f: (id: string, before: JsonObject | undefined, after: JsonObject) => void) => (saved.add(f), () => void saved.delete(f)),
  // --- home: what you use, what you pinned, and one inbox for every app's notifications ---
  usage: () => read<Record<string, { n: number; at: number }>>("utopia:usage", {}),
  opened: (id: string) => write("utopia:usage", { ...library.usage(), [id]: { n: (library.usage()[id]?.n ?? 0) + 1, at: Date.now() } }),
  pinned: () => read<string[]>("utopia:pinned", []),
  pin: (id: string) => write("utopia:pinned", library.pinned().includes(id) ? library.pinned().filter((x) => x !== id) : [id, ...library.pinned()]),
  inbox: () => read<Note[]>("utopia:inbox", []),
  note: (n: Omit<Note, "at">) => write("utopia:inbox", [{ ...n, at: Date.now() }, ...library.inbox()].slice(0, 200)),
  clearInbox: () => write("utopia:inbox", []),
  /** Per-app opt-in: may workflows read this app's new items and add items to it? Off until you say so. */
  flows: (id: string) => read<boolean>(`utopia:flows:${id}`, false),
  setFlows: (id: string, on: boolean) => (on ? write(`utopia:flows:${id}`, true) : ls().removeItem(`utopia:flows:${id}`)),
  granted: (id: string) => read<boolean>(`utopia:grant:${id}`, false),
  grant: (id: string) => write(`utopia:grant:${id}`, true),
  revoke: (id: string) => ls().removeItem(`utopia:grant:${id}`),
  key: () => ls().getItem("utopia:key") ?? "",
  setKey: (k: string) => ls().setItem("utopia:key", k.trim()),
  model: () => ls().getItem("utopia:model") ?? "",
  setModel: (m: string) => ls().setItem("utopia:model", m.trim()),
  // --- sync: the whole library as one snapshot, merged with your other devices through an encrypted relay ---
  snapshot: (): Snapshot => ({
    order: library.ids(),
    apps: Object.fromEntries(library.all().map((p) => [p.utopia.id, p])),
    data: Object.fromEntries(library.ids().flatMap((id) => { const d = library.data(id); return d ? [[id, d] as const] : []; })),
    grants: Object.fromEntries(library.ids().filter(library.granted).map((id) => [id, true])),
  }),
  apply(s: Snapshot) {
    const ids = [...new Set([...(s.order ?? []), ...Object.keys(s.apps ?? {})])].filter((id) => s.apps?.[id]);
    library.ids().filter((id) => !ids.includes(id)).forEach(library.remove); // removed on another device
    ids.forEach((id) => {
      write(`utopia:pkg:${id}`, s.apps[id]);
      if (s.data?.[id]) write(`utopia:data:${id}`, s.data[id]);
      if (s.grants?.[id]) library.grant(id);
    });
    write("utopia:apps", ids);
  },
  syncConfig: () => read<{ relay: string; code: string } | null>("utopia:sync", null),
  setSync: (c: { relay: string; code: string } | null) => (c ? write("utopia:sync", c) : ls().removeItem("utopia:sync"), ls().removeItem("utopia:syncBase")),
  syncedAt: () => read<number>("utopia:syncAt", 0),
  folderAt: () => read<number>("utopia:folderAt", 0),
  /** Every sync target in turn: the encrypted relay, then your folder. */
  async sync(ask = false): Promise<boolean> {
    const relay = await library.syncRelay(), folder = await library.syncFolder(ask);
    if (relay || folder) synced.forEach((f) => f());
    return relay || folder;
  },
  async syncFolder(ask = false): Promise<boolean> {
    const s = await openFolder(ask);
    if (!s) return false;
    const merged = await syncFolder(s, library.snapshot(), read("utopia:folderBase", null));
    library.apply(merged);
    write("utopia:folderBase", merged);
    write("utopia:folderAt", Date.now());
    return true;
  },
  async syncRelay(): Promise<boolean> {
    const c = library.syncConfig();
    if (!c) return false;
    keys[c.code] ??= space(c.code);
    const merged = (await syncOnce(c.relay, c.code, read("utopia:syncBase", {}), library.snapshot(), keys[c.code])) as Snapshot;
    library.apply(merged);
    write("utopia:syncBase", merged);
    write("utopia:syncAt", Date.now());
    return true;
  },
  /** Sync soon after a change (debounced); quiet on failure: next change or focus tries again. */
  syncSoon: () => (clearTimeout(soon), (soon = setTimeout(() => void library.sync().catch(() => undefined), 1500))),
  onSynced: (f: () => void) => (synced.add(f), () => void synced.delete(f)),
  /** App sources: URLs of a JSON list of packages, or an index of listings ({name, description, utopia, url}) fetched on Get. Last fetch is kept for offline. */
  sources: () => read<string[]>("utopia:sources", []),
  setSources: (s: string[]) => write("utopia:sources", s),
  repo: () => read<Listing[]>("utopia:repo", []),
  async refresh() {
    const got = await Promise.all(library.sources().map((u) => fetch(u).then((r) => r.json())
      .then((j) => ((Array.isArray(j) ? j : j.apps) as Listing[]).map((p) => (typeof p?.url === "string" ? { ...p, url: new URL(p.url, u).href } : p))).catch(() => [])));
    const ok = got.flat().flatMap((p) => { if (p?.url && p.utopia?.id) return [p]; try { return [parsePackage(p)]; } catch { return []; } });
    write("utopia:repo", ok);
    return ok;
  },
  /** The full package behind a listing: index entries are downloaded on demand. */
  fetchApp: async (p: Listing): Promise<UtopiaPackage> => (p.url ? parsePackage(await (await fetch(p.url)).json()) : p),
};

/** An app in Discover: a full package, or an index entry whose `url` holds it. */
export type Listing = UtopiaPackage & { url?: string };

// --- sharing: an app (and, if you like, its data) travels as a file, a link or QR codes; no server sees it ---
const b64 = (u: Uint8Array) => btoa(Array.from(u, (c) => String.fromCharCode(c)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const origin = () => (Platform.OS === "web" ? globalThis.location.origin + (process.env.EXPO_BASE_URL ?? "") : "utopia:/");
export type Shared = { pkg: UtopiaPackage; data?: JsonObject };
/** `…/open#z<deflated JSON>`: the app, or `{pkg, data}` when sharing data too. */
export const linkFor = (pkg: UtopiaPackage, data?: JsonObject) => `${origin()}/open#z${b64(deflateSync(strToU8(JSON.stringify(data ? { pkg, data } : pkg)), { level: 9 }))}`;
export const fromLink = (link: string): Shared => {
  const h = link.replace(/^.*#/, ""); // older links are plain base64 JSON
  const v = JSON.parse(h.startsWith("z") ? strFromU8(inflateSync(unb64(h.slice(1)))) : new TextDecoder().decode(unb64(h)));
  return v?.pkg ? { pkg: parsePackage(v.pkg), data: v.data } : { pkg: parsePackage(v) };
};
/** Take in something shared: install the app and merge any data it carries into what's already here. */
export const receive = ({ pkg, data }: Shared) => {
  library.install(pkg);
  if (data) library.save(pkg.utopia.id, merge3({}, library.data(pkg.utopia.id) ?? {}, data) as JsonObject);
  return pkg.utopia.id;
};

export async function sharePackage(pkg: UtopiaPackage) {
  const json = JSON.stringify(pkg, null, 1), name = `${pkg.utopia.id}.utopia.json`;
  if (Platform.OS === "web") {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([json], { type: "application/json" })), download: name });
    a.click();
    return;
  }
  const file = new File(Paths.cache, name);
  await file.write(json);
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: `Share ${pkg.name}` });
}

export async function pickPackage(): Promise<UtopiaPackage | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ["application/json", "*/*"], copyToCacheDirectory: true });
  if (res.canceled) return null;
  const text = Platform.OS === "web" ? await fetch(res.assets[0].uri).then((r) => r.text()) : await new File(res.assets[0].uri).text();
  return parsePackage(JSON.parse(text));
}

/** Native ops a package may call (gated by its declared permissions at install). */
/** Web: shrink a picked photo to a small JPEG data URL so it fits in local storage. Native: copy it out of the picker cache. */
async function keepPhoto(uri: string) {
  if (Platform.OS !== "web") {
    const dest = new File(Paths.document, `photo-${Date.now()}.jpg`);
    new File(uri).copy(dest);
    return dest.uri;
  }
  const img = Object.assign(document.createElement("img"), { src: uri });
  await img.decode();
  const k = Math.min(1, 800 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: img.width * k, height: img.height * k });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.7);
}

/** "2026-12-24" → 9am that day; full ISO times as given. */
const when = (at: unknown) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(at)) ? `${at}T09:00` : String(at));

// Reminders show even while Utopia is open.
if (Platform.OS !== "web") Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
const timeout = <T,>(p: Promise<T>, ms: number, msg: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
/** A native choice sheet; resolves the picked index, or -1 on cancel. */
const choose = (title: string, options: string[]) =>
  new Promise<number>((done) => Alert.alert(title, undefined, [...options.map((text, i) => ({ text, onPress: () => done(i) })), { text: "Cancel", style: "cancel" as const, onPress: () => done(-1) }], { cancelable: true, onDismiss: () => done(-1) }));
/** Copy a temp file somewhere it survives (native), or inline it (web). */
async function keepFile(uri: string, ext: string) {
  if (Platform.OS === "web") return new Promise<string>(async (done) => Object.assign(new FileReader(), { onload: (e: ProgressEvent<FileReader>) => done(String(e.target!.result)) }).readAsDataURL(await (await fetch(uri)).blob()));
  const dest = new File(Paths.document, `file-${Date.now()}.${ext}`);
  new File(uri).copy(dest);
  return dest.uri;
}
/** Web: long audio (tracks, recordings) stays in the browser's own storage, not the app's saved data, as "media:<id>". */
const MEDIA = "utopia.media"; // not "utopia-…": the service worker clears those on each release
const mediaKey = (id: string) => new URL(`/__media/${id}`, location.origin).href;
async function storeMedia(uri: string) {
  const blob = await (await fetch(uri)).blob();
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  await (await caches.open(MEDIA)).put(mediaKey(id), new Response(blob, { headers: { "content-type": blob.type || "audio/mpeg" } }));
  void navigator.storage?.persist?.().catch(() => undefined); // ask the browser to keep it when space runs low
  return `media:${id}`;
}
/** A URL the audio player can open: stored media becomes an object URL (revoke it when done). */
async function playable(uri: string) {
  if (uri.startsWith("blob:")) await fetch(uri).catch(() => Promise.reject(new Error("That sound is gone since the page reloaded: add it again")));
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
const need = async (ok: Promise<{ granted: boolean }>, what: string) => {
  if (!(await ok).granted) throw new Error(`${what} is turned off for Utopia in Settings`);
};
const q = (o: Record<string, unknown>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");

/** Tool files: data URLs on the web, real files on phones. */
const toolFiles: FileIO = {
  read: async (uri) => (uri.startsWith("data:") ? unb64std(uri.slice(uri.indexOf(",") + 1)) : await new File(uri).bytes()),
  write: async (f) => {
    if (Platform.OS === "web") return `data:${f.mime || "application/octet-stream"};base64,${b64std(f.data)}`;
    const out = new File(Paths.document, `${Date.now().toString(36)}-${f.name}`);
    out.write(f.data);
    return out.uri;
  },
};

export async function native(kind: string, args: unknown): Promise<unknown> {
  const a = (args ?? {}) as Record<string, unknown>;
  const text = typeof args === "string" ? args : String(a.text ?? a.message ?? "");
  const web = Platform.OS === "web";
  switch (kind) {
    case "tool": { // a built-in tool (src/utopia/tools): runs right here on the device
      const t = TOOLS.get(String(a.id));
      if (!t) throw new Error(`No tool ${String(a.id)}`);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // two frames: "Running…" is on screen before heavy work holds the JS thread
      return runTool(t, (a.input ?? {}) as Record<string, unknown>, toolFiles).catch((e: Error) => ({ ok: false, text: `⚠️ ${e.message}`, files: [] }));
    }
    case "shareFile": { // a tool's result: its file if it made one, else its text
      const f = (a as Partial<Shown>).files?.[0];
      if (!f) return native("share", String(a.text ?? ""));
      if (web) return void Object.assign(document.createElement("a"), { href: f.uri, download: f.name }).click();
      return void (await Sharing.shareAsync(f.uri, { mimeType: f.mime || undefined, dialogTitle: f.name }));
    }
    case "haptic":
      return web ? void navigator.vibrate?.(15) : void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case "share":
      if (web) return navigator.share ? navigator.share({ text }).catch(() => undefined) : Clipboard.setStringAsync(text).then(() => undefined);
      return void (await Share.share({ message: text }));
    case "clipboard":
      return void (await Clipboard.setStringAsync(text));
    case "speak":
      return void Speech.speak(text);
    case "openUrl":
      return void Linking.openURL(String(typeof args === "string" ? args : a.url));
    case "pickImage": {
      // camera:true → let the person choose camera or library; camera:false → library only
      const pick = web || !a.camera ? 1 : await choose("Add a photo", ["Take photo", "Choose from library"]);
      if (pick < 0) return undefined;
      if (pick === 0) await need(ImagePicker.requestCameraPermissionsAsync(), "Camera");
      const r = pick === 0 ? await ImagePicker.launchCameraAsync({ quality: 0.6 }) : await ImagePicker.launchImageLibraryAsync({ quality: 0.6 });
      return r.canceled ? undefined : keepPhoto(r.assets[0].uri);
    }
    case "location": {
      if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Location is turned off for Utopia in Settings");
      const pos = await timeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 15000, "No GPS fix").catch(() => Location.getLastKnownPositionAsync());
      if (!pos) throw new Error("Couldn't find where you are. Try again outside or with Wi-Fi on.");
      return { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) };
    }
    case "heading": {
      if (web || (await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Compass isn't available here");
      const h = await timeout(Location.getHeadingAsync(), 8000, "No compass reading (no magnetometer?)").catch((e) => { throw new Error(e?.message || "This device has no compass"); });
      const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      if (!(deg >= 0)) throw new Error("This device has no compass");
      return Math.round(deg);
    }
    case "dictate": {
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
        STT.start({ lang: String(a.lang ?? "en-US"), interimResults: true, continuous: false });
      });
    }
    case "record": {
      // first call starts, second call stops and returns the saved audio
      if (recorder) {
        const r = recorder;
        recorder = null;
        await r.stop();
        return r.uri ? (web && a.keep === false ? storeMedia(r.uri) : keepFile(r.uri, "m4a")) : undefined;
      }
      await need(requestRecordingPermissionsAsync(), "Microphone");
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      recorder = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
      await recorder.prepareToRecordAsync();
      recorder.record();
      return "recording";
    }
    case "play":
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      return void createAudioPlayer(await playable(String(typeof args === "string" ? args : a.uri))).play();
    case "dropFile": { // frees a file pickFile/record kept, once the app no longer needs it
      const uri = String(typeof args === "string" ? args : (a.uri ?? ""));
      if (uri.startsWith("media:")) return caches.open(MEDIA).then((c) => c.delete(mediaKey(uri.slice(6))));
      if (!web && uri.startsWith(Paths.document.uri)) return (new File(uri).delete(), true);
      return false;
    }
    case "loop": {
      // Plays a queue of sounds in order, each its own number of `times` (or one `uri`), round after round: `rounds` times
      // (one uri: `times`), `for` a while or `until` a clock time; with the screen off too (background audio + lock-screen
      // controls). With nothing to play it only waits (YouTube loops). Resolves {played, why: count|time|stopped} at the end.
      looping?.("stopped");
      if (a.stop) return "stopped";
      const list = (Array.isArray(a.queue) ? a.queue : a.uri ? [{ uri: a.uri, title: a.title }] : []) as Record<string, unknown>[];
      const queue = await Promise.all(list.filter((q) => q?.uri).map(async (q) => ({
        uri: await playable(String(q.uri)), made: String(q.uri).startsWith("media:"),
        title: String(q.title || q.name || a.title || "Audio loop"), times: Math.max(1, Math.floor(Number(q.times) || 1)),
      })));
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
    case "pickContact": {
      if (web) {
        const nav = navigator as unknown as { contacts?: { select: (f: string[]) => Promise<{ name?: string[]; tel?: string[]; email?: string[] }[]> } };
        if (!nav.contacts) throw new Error("Contact picking isn't available in this browser");
        const [c] = await nav.contacts.select(["name", "tel", "email"]);
        return c && { name: c.name?.[0] ?? "", phone: c.tel?.[0] ?? "", email: c.email?.[0] ?? "" };
      }
      const c = await Contacts.presentContactPickerAsync();
      return c ? { name: c.name || [c.firstName, c.lastName].filter(Boolean).join(" "), phone: c.phoneNumbers?.[0]?.number ?? "", email: c.emails?.[0]?.email ?? "" } : undefined;
    }
    case "addEvent": {
      const start = when(a.at ?? a.start ?? new Date().toISOString()), end = new Date(start.getTime() + (Number(a.minutes) || 60) * 6e4);
      const title = String(a.title ?? "Event");
      if (web) {
        const t = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, "");
        const ics = `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:${Date.now()}@utopia\nDTSTAMP:${t(new Date())}\nDTSTART:${t(start)}\nDTEND:${t(end)}\nSUMMARY:${title}\nDESCRIPTION:${String(a.notes ?? "")}\nEND:VEVENT\nEND:VCALENDAR`;
        Object.assign(document.createElement("a"), { href: `data:text/calendar,${encodeURIComponent(ics)}`, download: "event.ics" }).click();
        return "added";
      }
      const r = await Calendar.createEventInCalendarAsync({ title, startDate: start, endDate: end, notes: a.notes ? String(a.notes) : undefined, location: a.place ? String(a.place) : undefined });
      return r.action === "saved" ? "added" : undefined;
    }
    case "unlock": {
      if (web || !(await LocalAuth.hasHardwareAsync()) || !(await LocalAuth.isEnrolledAsync())) throw new Error("Face ID / fingerprint isn't set up on this device");
      return (await LocalAuth.authenticateAsync({ promptMessage: String(a.reason ?? "Unlock") })).success;
    }
    case "scan": {
      if (web) throw new Error("Scanning needs the Utopia phone app");
      await need(Camera.requestCameraPermissionsAsync(), "Camera");
      return new Promise((done) => {
        // Android's scanner is its own screen: coming back without a code means it was closed.
        const end = (v?: string) => (sub.remove(), back.remove(), done(v));
        const sub = CameraView.onModernBarcodeScanned((e) => (Platform.OS === "ios" && CameraView.dismissScanner(), end(e.data)));
        const back = AppState.addEventListener("change", (s) => s === "active" && setTimeout(end, 800));
        CameraView.launchScanner({ barcodeTypes: ["qr", "ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "pdf417", "datamatrix"] });
      });
    }
    case "battery": {
      const level = web ? (await (navigator as unknown as { getBattery?: () => Promise<{ level: number }> }).getBattery?.())?.level : await Battery.getBatteryLevelAsync();
      if (level == null || level < 0) throw new Error("Battery level isn't available here");
      return Math.round(level * 100);
    }
    case "call":
      return void Linking.openURL(`tel:${String(typeof args === "string" ? args : a.phone).replace(/[^\d+]/g, "")}`);
    case "sms":
      return void Linking.openURL(`sms:${String(a.phone ?? "").replace(/[^\d+]/g, "")}${Platform.OS === "ios" ? "&" : "?"}${q({ body: a.text })}`);
    case "email":
      return void Linking.openURL(`mailto:${String(a.to ?? "")}?${q({ subject: a.subject, body: a.text })}`);
    case "fetch": {
      const url = String(typeof args === "string" ? args : a.url);
      const r = await timeout(fetch(url, { headers: { accept: "application/json" } }), 15000, "The site didn't answer");
      if (!r.ok) throw new Error(r.status === 404 ? "Not found" : `${new URL(url).hostname} said ${r.status}`);
      const body = await r.text();
      if (body.length > 1_000_000) throw new Error("That reply is too big");
      try {
        return JSON.parse(body);
      } catch {
        return body;
      }
    }
    case "pickFile": {
      const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (r.canceled) return undefined;
      const f = r.assets[0];
      // keep:false on the web: kept in browser storage (media:…), so a long track isn't copied into the app's saved data
      return { name: f.name, size: f.size ?? 0, uri: web && a.keep === false ? await storeMedia(f.uri) : await keepFile(f.uri, f.name.split(".").pop() || "bin") };
    }
    case "steps": {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      if (Platform.OS === "android") { // Android keeps step history in Health Connect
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
    case "paste":
      return (await Clipboard.getStringAsync()) || "";
    case "print":
    case "pdf": {
      // text or markdown (or html) → the system print sheet, or a PDF to share; the web prints, where "Save as PDF" is one tap
      const src = String(a.html ?? a.text ?? args ?? ""), title = a.title ? `<h1>${String(a.title)}</h1>` : "";
      const html = `<html><body style="font: 15px -apple-system, Roboto, sans-serif; padding: 24px">${title}${/^\s*</.test(src) ? src : MarkdownIt({ linkify: true }).render(src)}</body></html>`;
      if (kind === "print" || web) return void (await Print.printAsync({ html }));
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
      return uri;
    }
    case "awake": // keep the screen on (args false turns it back off); best effort: a refused wake lock never stops the app's action
      try {
        if (args === false || a.on === false) return await deactivateKeepAwake("utopia"), false;
        return await activateKeepAwakeAsync("utopia"), true;
      } catch {
        return false;
      }
    case "brightness": {
      if (web) throw new Error("Screen brightness needs the Utopia phone app");
      if (args == null) return Math.round((await Brightness.getBrightnessAsync()) * 100);
      const level = Math.min(100, Math.max(0, Number(a.level ?? args)));
      await Brightness.setBrightnessAsync(level / 100);
      return level;
    }
    case "device":
      return { model: Device.modelName ?? "", brand: Device.brand ?? "", os: Platform.OS, version: Device.osVersion ?? "", kind: ["unknown", "phone", "tablet", "desktop", "tv"][Device.deviceType ?? 0] };
    case "network": {
      const n = await Network.getNetworkStateAsync();
      return { online: n.isInternetReachable ?? !!n.isConnected, type: String(n.type ?? "unknown").toLowerCase() };
    }
    case "locale": {
      const [l] = Localization.getLocales(), [cal] = Localization.getCalendars();
      return { language: l?.languageTag ?? "en", region: l?.regionCode ?? "", currency: l?.currencyCode ?? "", timezone: cal?.timeZone ?? "", hour24: !!cal?.uses24hourClock };
    }
    case "motion": {
      // tilt right now ({x, y, z} in g), or {"shake": seconds} → true once the phone is shaken, false if not in time
      if (!(await Accelerometer.isAvailableAsync())) throw new Error("This device has no motion sensor");
      const shake = Number(a.shake) || 0;
      Accelerometer.setUpdateInterval(80);
      return new Promise((done) => {
        const end = (v: unknown) => (sub.remove(), clearTimeout(t), done(v));
        const t = shake ? setTimeout(() => end(false), shake * 1000) : undefined;
        const sub = Accelerometer.addListener(({ x, y, z }) => (!shake ? end({ x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2) }) : Math.hypot(x, y, z) > 2.2 && end(true)));
      });
    }
    case "pressure": {
      if (web || !(await Barometer.isAvailableAsync())) throw new Error("This device has no barometer");
      return new Promise((done) => {
        const sub = Barometer.addListener(({ pressure }) => (sub.remove(), done({ hPa: +pressure.toFixed(1), altitude: Math.round(44330 * (1 - (pressure / 1013.25) ** 0.1903)) })));
      });
    }
    case "events": {
      if (web) throw new Error("Reading your calendar needs the Utopia phone app");
      if ((await Calendar.requestCalendarPermissionsAsync()).status !== "granted") throw new Error("Calendar is turned off for Utopia in Settings");
      const ids = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map((x) => x.id);
      const list = await Calendar.getEventsAsync(ids, new Date(), new Date(Date.now() + (Number(a.days) || 7) * 864e5));
      return list
        .map((e) => ({ title: e.title, start: new Date(e.startDate).toISOString(), end: new Date(e.endDate).toISOString(), place: e.location ?? "", allDay: !!e.allDay }))
        .sort((x, y) => x.start.localeCompare(y.start)).slice(0, 50);
    }
    case "address": {
      if (web) throw new Error("Street addresses need the Utopia phone app");
      if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Location is turned off for Utopia in Settings");
      const at = a.lat != null ? { latitude: Number(a.lat), longitude: Number(a.lng) } : (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })).coords;
      const [p] = await Location.reverseGeocodeAsync(at);
      return p && { name: p.name ?? "", street: [p.streetNumber, p.street].filter(Boolean).join(" "), city: p.city ?? "", region: p.region ?? "", country: p.country ?? "", postal: p.postalCode ?? "", text: [p.name, p.city, p.country].filter(Boolean).join(", ") };
    }
    case "navigate": {
      const to = encodeURIComponent(a.lat != null ? `${a.lat},${a.lng}` : String(a.to ?? args));
      return void Linking.openURL(Platform.OS === "ios" ? `https://maps.apple.com/?daddr=${to}` : `https://www.google.com/maps/dir/?api=1&destination=${to}`);
    }
    case "badge": {
      const n = Math.max(0, Math.round(Number(a.count ?? args) || 0));
      if (web) await (navigator as unknown as { setAppBadge?: (n: number) => Promise<void> }).setAppBadge?.(n);
      else await Notifications.setBadgeCountAsync(n);
      return n;
    }
    case "savePhoto": {
      const uri = String(a.uri ?? args);
      if (web) return void Object.assign(document.createElement("a"), { href: uri, download: "photo.jpg" }).click();
      if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw new Error("Saving to Photos is turned off for Utopia in Settings");
      await MediaLibrary.saveToLibraryAsync(uri);
      return "saved";
    }
    case "pickVideo": {
      const pick = web || !a.camera ? 1 : await choose("Add a video", ["Record video", "Choose from library"]);
      if (pick < 0) return undefined;
      if (pick === 0) await need(ImagePicker.requestCameraPermissionsAsync(), "Camera");
      const opts = { mediaTypes: ["videos" as const], videoMaxDuration: Number(a.seconds) || 60 };
      const r = pick === 0 ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      return r.canceled ? undefined : keepFile(r.assets[0].uri, "mp4");
    }
    case "nfc": {
      // hold a tag to the phone → {id, text} (text records and links)
      if (web) {
        const R = (globalThis as unknown as { NDEFReader?: new () => { scan(): Promise<void>; onreading: (e: { serialNumber: string; message: { records: { data: DataView }[] } }) => void } }).NDEFReader;
        if (!R) throw new Error("NFC isn't available in this browser");
        const r = new R();
        await r.scan();
        return new Promise((done) => (r.onreading = (e) => done({ id: e.serialNumber, text: e.message.records[0] ? new TextDecoder().decode(e.message.records[0].data) : "" })));
      }
      const N = require("react-native-nfc-manager") as typeof import("react-native-nfc-manager");
      if (!(await N.default.isSupported())) throw new Error("This phone has no NFC");
      await N.default.start();
      try {
        await N.default.requestTechnology(N.NfcTech.Ndef, { alertMessage: String(a.prompt ?? "Hold a tag near the phone") });
        const tag = await N.default.getTag(), rec = tag?.ndefMessage?.[0], bytes = rec ? Uint8Array.from(rec.payload as number[]) : null;
        return { id: tag?.id ?? "", text: !bytes ? "" : String.fromCharCode(...(rec!.type as number[])) === "U" ? N.Ndef.uri.decodePayload(bytes) : N.Ndef.text.decodePayload(bytes) };
      } finally {
        void N.default.cancelTechnologyRequest().catch(() => undefined);
      }
    }
    case "settings":
      return void Linking.openSettings();
    case "folder": {
      // the person's own files in their Utopia folder → [{id, name, url}] for Media / Image
      const s = await openFolder();
      if (!s) throw new Error("Connect a folder in Utopia Settings first");
      return folderFiles(s);
    }
    case "notify": {
      const title = String(a.title ?? "Reminder"), body = String(a.body ?? "");
      const date = a.at ? when(a.at) : new Date(Date.now() + Math.max(1, Number(a.inSeconds) || 1) * 1000);
      if (!(date.getTime() > Date.now())) return "past";
      if (web) {
        if (globalThis.Notification?.permission === "default") await Notification.requestPermission();
        const ms = date.getTime() - Date.now();
        if (ms < 2 ** 31 - 1) setTimeout(() => (globalThis.Notification?.permission === "granted" ? new Notification(title, { body }) : alert(`${title}\n${body}`)), ms);
        return date.toISOString();
      }
      if (!(await Notifications.requestPermissionsAsync()).granted) throw new Error("Notifications are turned off");
      await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date } });
      return date.toISOString();
    }
  }
  throw new Error(`Unknown native ${kind}`);
}
