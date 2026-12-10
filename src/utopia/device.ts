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
import { forgetLock, isLocked, isSealed, merging, newLock, sealWith, snapLocks, takeLocks, toStore, unlock, unseal, view } from "./applock";
import { webHeading, webMotion } from "./webSensors";
import type { JsonObject } from "../a2ui";
import { asksMore, breaksFor, extraAsks, parsePackage, type UtopiaMeta, type UtopiaPackage } from "./package";
import { forget } from "./perms";
import { admit, follows, learn, rev, ring, stolen, verify, type Ring, type Signed, type Signature } from "./sign";
import { fileName, fileOf, filesIn, folderFiles, homeFolders, putFiles, readFile, sum, syncFolder, type Snapshot, type Store } from "./folder";
import { openFolder } from "./store";
import { log } from "./log";
import { onChanged, saveFailed } from "./storage";
import { secret, setSecret } from "./secrets";
import { client } from "./ai";
import { merge3, newCode, space, syncOnce, type Conflict } from "./sync";
import { isNostr, nostrIo } from "./nostr";
import { googleIo } from "./google";
import { vaultIn, vaultOut } from "./vault";
import { close, Closed, joinShare, newShare, roleOf, rotate, slice, syncShare, within, type Asks, type Members, type Role, type Share as LiveShare, type Slice } from "./shared";
import { forgetReminders, remind, when } from "./reminders";
import { deflateSync, Inflate, strFromU8, strToU8 } from "fflate";
import { keepStorage } from "./persist";
import { b64, unb64 } from "./base64";
import { runTool, type FileIO, type Shown } from "./toolhost";
import { runConnector } from "./connectors";
import { daysBack, healthConnect, healthKit, HEALTH_TYPES, type HealthType } from "./health";
import { ocrImage, search as searchMedia, thumbnail, type MediaItem } from "./media";
import type { Solo } from "./solo"; // the runtime pieces load lazily in addToLauncher: solo.ts pulls the theme, which some node tests don't mock
import { link } from "../brand";

/** Everything device-side: the local library (localStorage on every platform; on the web big keys sit in IndexedDB behind it, see storage.ts), files, links, native ops. */
const ls = () => globalThis.localStorage;
const read = <T,>(k: string, fallback: T): T => {
  try {
    return JSON.parse(ls().getItem(k) ?? "") as T;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    ls().setItem(k, JSON.stringify(v));
  } catch (e) {
    saveFailed(e); // a full disk: the banner says so, rather than an error nobody catches
  }
};

/** An app's data as stored: a locked app's sealed (applock.ts). */
const raw = (id: string) => read<JsonObject | undefined>(`utopia:data:${id}`, undefined);
// what this device learned about publisher keys (moves, stolen keys) lives with the library
ring.read = () => read<Ring>("utopia:keys", {});
ring.write = (r) => write("utopia:keys", r);

const keys: Record<string, ReturnType<typeof space>> = {};
const syncSecret = (): { relay: string; code: string } | null => { try { return JSON.parse(secret("sync")); } catch { return null; } };
const vaultKey = () => { const code = library.vaultCode(); return (keys[code] ??= space(code)).key; };
const synced = new Set<() => void>();
onChanged(() => synced.forEach((f) => f())); // another tab saved (web): reload like after a sync
const saved = new Set<(id: string, before: JsonObject | undefined, after: JsonObject) => void>();
export type Note = { app: string; title: string; body: string; at: number };
/** An app file and its data as they were before something replaced them (History). */
export type Kept = { at: number; why: string; pkg: UtopiaPackage; data?: JsonObject };
let soon: ReturnType<typeof setTimeout> | undefined;

export const library = {
  ids: () => read<string[]>("utopia:apps", []),
  get: (id: string) => read<UtopiaPackage | null>(`utopia:pkg:${id}`, null),
  all: () => library.ids().map(library.get).filter((p): p is UtopiaPackage => !!p),
  /** Installs or updates. Refuses tampered packages, and updates not signed by the key this device first saw for the app. A changed file keeps the old one and its data in History first (`why` names it; "" when the caller kept already). */
  install(pkg: UtopiaPackage, why = "Before an update") {
    const had = library.get(pkg.utopia.id), signer = admit(pkg as Signed, library.signer(pkg.utopia.id));
    if (had && why && rev(had) !== rev(pkg)) library.keep(pkg.utopia.id, why);
    if (signer) ls().setItem(`utopia:signer:${pkg.utopia.id}`, signer);
    if (had && asksMore(had.utopia, pkg.utopia)) library.revoke(pkg.utopia.id); // asks for more than you allowed: ask again
    write(`utopia:pkg:${pkg.utopia.id}`, pkg);
    if (!library.ids().includes(pkg.utopia.id)) write("utopia:apps", [pkg.utopia.id, ...library.ids()]); // an update keeps its place
  },
  signer: (id: string) => ls().getItem(`utopia:signer:${id}`) ?? "",
  /** Its publisher reported the key this app is pinned to stolen: the app stays, with a warning, until a re-signed copy arrives. */
  stolen: (id: string) => stolen(library.signer(id)),
  remove(id: string) {
    const media = filesIn([library.data(id), library.history(id)]);
    ["pkg", "data", "grant", "signer", "history"].forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
    forget(id); // its permission switches and use log
    forgetReminders(id);
    forgetLock(id); // its key, and its wrap in the next snapshot
    write("utopia:apps", library.ids().filter((i) => i !== id));
    if (media.size) void sweep(media).catch(() => undefined); // its media files on this device, unless another app names them
  },
  /** A locked app's data while it's open; while it's shut, `{$locked: true}` (applock.ts), never its data. */
  data: (id: string): JsonObject | undefined => view(id, raw(id)) as JsonObject | undefined,
  /** Refuses a locked app that isn't open (`… is locked`); seals a locked app's data. */
  save(id: string, data: JsonObject) {
    const before = library.data(id);
    if (before && JSON.stringify(before) === JSON.stringify(data)) return; // nothing changed: no write, no rules, no sync (a sync's reload saves the same data back)
    const stored = toStore(id, data, library.get(id)?.name);
    if (before && before.$version !== data.$version) library.keep(id, "Before a data update"); // its migrations (runtime.ts) reshaped it
    write(`utopia:data:${id}`, stored);
    if (before) write("utopia:changed", { ...read("utopia:changed", {}), [id]: Date.now() }); // the newer change wins a sync clash; a first save is just the app's starting data
    saved.forEach((f) => f(id, before, data));
    library.syncSoon();
  },
  // --- history: the last 5 versions of each app and its data, on this device only (never in a snapshot) ---
  history: (id: string) => read<Kept[]>(`utopia:history:${id}`, []),
  /** Keeps the app file and its data as they are now, before something replaces them. */
  keep(id: string, why: string) {
    const pkg = library.get(id), data = raw(id), list = library.history(id); // a locked app's data stays sealed here too
    if (!pkg || (list[0] && JSON.stringify([list[0].pkg, list[0].data]) === JSON.stringify([pkg, data]))) return; // nothing to keep, or kept just now
    write(`utopia:history:${id}`, [{ at: Math.max(Date.now(), (list[0]?.at ?? 0) + 1), why, pkg, data }, ...list].slice(0, 5)); // `at` names an entry, so never twice
  },
  /** Puts a kept version back: its data, or with `app` its file too (through install, so the publisher pin still applies). What it replaces is kept first, so a restore can be undone. */
  restore(id: string, at: number, app = false) {
    const k = library.history(id).find((h) => h.at === at);
    if (!k) throw new Error("That version isn't kept any more");
    if (app) admit(k.pkg as Signed, library.signer(id)); // refused before anything changes
    const data = unseal(id, k.data, library.get(id)?.name) as JsonObject | undefined; // kept sealed: opens only while the app is
    library.keep(id, "Before a restore");
    if (app) library.install(k.pkg, "");
    library.save(id, data ?? {});
    if (!k.data) ls().removeItem(`utopia:data:${id}`); // it had no data yet: like Reset data
  },
  /** Listeners on every save (the workflow engine). */
  onSave: (f: (id: string, before: JsonObject | undefined, after: JsonObject) => void) => (saved.add(f), () => void saved.delete(f)),
  // --- home: what you use, what you pinned, and one inbox for every app's notifications ---
  usage: () => read<Record<string, { n: number; at: number }>>("utopia:usage", {}),
  opened: (id: string) => write("utopia:usage", { ...library.usage(), [id]: { n: (library.usage()[id]?.n ?? 0) + 1, at: Date.now() } }),
  pinned: () => read<string[]>("utopia:pinned", []),
  pin: (id: string) => write("utopia:pinned", library.pinned().includes(id) ? library.pinned().filter((x) => x !== id) : [id, ...library.pinned()]),
  inbox: () => read<Note[]>("utopia:inbox", []),
  /** `at`: when it happened (a reminder missed while Utopia was closed keeps its own time); newest first. */
  note: (n: Omit<Note, "at">, at = Date.now()) => write("utopia:inbox", [{ ...n, at }, ...library.inbox()].sort((x, y) => y.at - x.at).slice(0, 200)),
  clearInbox: () => write("utopia:inbox", []),
  /** Per-app opt-in: may workflows read this app's new items and add items to it? Off until you say so. */
  flows: (id: string) => read<boolean>(`utopia:flows:${id}`, false),
  setFlows: (id: string, on: boolean) => (on ? write(`utopia:flows:${id}`, true) : ls().removeItem(`utopia:flows:${id}`)),
  granted: (id: string) => read<boolean>(`utopia:grant:${id}`, false),
  grant: (id: string) => write(`utopia:grant:${id}`, true),
  revoke: (id: string) => ls().removeItem(`utopia:grant:${id}`),
  /**
   * Locks an app's data behind this device's own check (applock.ts): a new key seals its data and History. Off: after the check,
   * both are opened for good and the key goes. Lost keys can't be helped: say so before turning it on.
   */
  async setLock(id: string, on: boolean): Promise<boolean> {
    const name = library.get(id)?.name ?? id, hist = library.history(id), d = raw(id);
    if (on) {
      if (isLocked(id)) return true;
      const k = await newLock(id, name);
      if (d) write(`utopia:data:${id}`, sealWith(id, k, d));
      if (hist.length) write(`utopia:history:${id}`, hist.map((h) => (h.data ? { ...h, data: sealWith(id, k, h.data) } : h)));
    } else {
      if (!isLocked(id)) return true;
      if (!(await unlock(id, name))) return false;
      const data = unseal(id, d, name), kept = hist.map((h) => ({ ...h, data: unseal(id, h.data, name) as JsonObject | undefined }));
      forgetLock(id);
      if (data) write(`utopia:data:${id}`, data);
      if (hist.length) write(`utopia:history:${id}`, kept);
    }
    library.syncSoon();
    return true;
  },
  key: () => secret("key"),
  setKey: (k: string) => setSecret("key", k.trim()),
  model: () => ls().getItem("utopia:model") ?? "",
  setModel: (m: string) => ls().setItem("utopia:model", m.trim()),
  /** A server address for AI (OpenRouter, LiteLLM, Ollama…), or `device` for the browser's own model. */
  aiUrl: () => ls().getItem("utopia:ai-url") ?? "",
  setAiUrl: (u: string) => ls().setItem("utopia:ai-url", u.trim()),
  /** Your AI as set in Settings, or null. */
  ai: () => client(library.key(), library.model(), library.aiUrl()),
  // --- sync: the whole library as one snapshot, merged with your other devices through an encrypted relay ---
  snapshot: (): Snapshot => ({
    order: library.ids(),
    apps: Object.fromEntries(library.all().map((p) => [p.utopia.id, p])),
    data: Object.fromEntries(library.ids().flatMap((id) => { const d = raw(id); return d ? [[id, d] as const] : []; })), // a locked app's sealed, as stored
    grants: Object.fromEntries(library.ids().filter(library.granted).map((id) => [id, true])),
    signers: Object.fromEntries(library.ids().flatMap((id) => (library.signer(id) ? [[id, library.signer(id)]] : []))),
    changed: read("utopia:changed", {}), gone: read("utopia:gone", {}), conflicts: library.conflicts(),
    folders: homeFolders(read("utopia:folders", [])), // home folders (home.ts), always present: [] says they were all deleted
    ...(() => { const locks = snapLocks(library.ids()); return locks && { locks }; })(),
    ...(() => { const push = library.push.reg(); return Object.keys(push).length ? { push } : {}; })(), // N7: device push tokens (prune the stale on the way out)
    ...(() => { const vault = vaultOut(vaultKey()); return Object.keys(vault).length ? { vault } : {}; })(), // your secrets and connector settings, sealed
  }),
  /**
   * Takes in a merged snapshot. A changed app passes the link gate (check, signature, the pin here, else the one that came with it);
   * a refused one is skipped and named in the inbox. Consent comes along only for apps that ask for nothing. Returns what this
   * device now holds, the next merge's base: what it declined is neither taken in nor deleted on the other devices.
   */
  apply(s: Snapshot): Snapshot {
    const ids = [...new Set([...(s.order ?? []), ...Object.keys(s.apps ?? {})])].filter((id) => s.apps?.[id]);
    library.ids().filter((id) => !ids.includes(id)).forEach(library.remove); // removed on another device
    const took = ids.filter((id) => {
      const pkg = s.apps[id], had = library.get(id), d = raw(id), pinned = library.signer(id);
      let same = false;
      try {
        if (pkg?.utopia?.id !== id) throw new Error("it came under another app's id");
        same = !!had && rev(had) === rev(pkg);
        if (!same) admit(parsePackage(pkg) as Signed, pinned || s.signers?.[id] || ""); // throws: broken, tampered, or another publisher
      } catch (e) {
        const name = typeof pkg?.name === "string" ? pkg.name : id, title = `Sync skipped ${name}`, body = (e as Error).message.split("\n")[0].slice(0, 300);
        if (!library.inbox().some((n) => n.app === id && n.title === title && n.body === body)) library.note({ app: id, title, body }); // once, not every sync
        return !!had; // yours stays as it was, data too
      }
      if (had && ((d && s.data?.[id] && JSON.stringify(d) !== JSON.stringify(s.data[id])) || !same)) library.keep(id, "Before a sync"); // another device changed it
      if (!same) library.install(pkg, ""); // pins its signer; asks again if it asks for more
      if (had && !same && !pinned) library.revoke(id); // unpinned: maybe another app, like a Replace
      const now = library.get(id)!;
      if (s.data?.[id]) write(`utopia:data:${id}`, s.data[id]);
      if (s.grants?.[id] && !now.utopia.permissions?.length && !now.utopia.uses?.length) library.grant(id); // an app that asks for something asks on each device
      return true;
    });
    write("utopia:apps", took);
    takeLocks(s.locks, (id) => s.data?.[id] ?? raw(id), took);
    if (Array.isArray(s.folders)) write("utopia:folders", homeFolders(s.folders)); // a snapshot from an older Utopia has none: keep yours
    const had = new Set(library.conflicts().map((c) => `${c.app}\n${c.path}\n${c.at}`)), fresh = (s.conflicts ?? []).filter((c) => !had.has(`${c.app}\n${c.path}\n${c.at}`));
    for (const app of new Set(fresh.map((c) => c.app))) {
      const these = fresh.filter((c) => c.app === app), shut = these.some((c) => isSealed(c.other)); // a locked app's: where, never what
      const other = these.map((c) => (isSealed(c.other) ? c.path : typeof c.other === "string" ? c.other : JSON.stringify(c.other))).join(" · ");
      library.note({ app, title: `Sync kept the newer ${s.apps?.[app]?.name ?? app} entry`, body: (shut ? `It's locked, so the other version stays sealed. Both changed: ${other}` : `See the other version: ${other}`).slice(0, 300) });
    }
    write("utopia:conflicts", s.conflicts ?? []);
    write("utopia:gone", s.gone ?? {});
    write("utopia:changed", { ...read("utopia:changed", {}), ...s.changed });
    library.push.take(s.push); // N7: every device's push tokens, as merged (empty snapshots from an older Utopia leave ours)
    vaultIn(s.vault, vaultKey()); // secrets and connector settings newer than this device's
    return library.snapshot();
  },
  // --- push from outside (N7): each device's Expo push token, kept in the synced snapshot so the always-on runner (runner/*)
  //     learns every token and can reach a closed phone. End-to-end encrypted like the rest; the relay never sees a token. ---
  push: {
    /** The registry, stale tokens (90 days unseen) pruned, so an old phone's token stops being pushed to and eventually syncs away. */
    reg: (): Record<string, { platform: string; at: number }> => {
      const all = read<Record<string, { platform: string; at: number }>>("utopia:push", {}), cut = Date.now() - 90 * 864e5;
      return Object.fromEntries(Object.entries(all).filter(([, v]) => v && typeof v.at === "number" && v.at >= cut));
    },
    /** Every registered token (what the runner pushes to). */
    tokens: () => Object.keys(library.push.reg()),
    /** This device's Expo push token, registered or refreshed; `at` lets the oldest prune. Syncs to the other devices and the runner. */
    remember: (token: string, platform: string) => {
      if (!token) return;
      write("utopia:push", { ...library.push.reg(), [token]: { platform, at: Date.now() } });
      library.syncSoon();
    },
    /** Drops a token (Expo said it's gone, or this device turned push off): the next sync forgets it on the other devices too. */
    forget: (token: string) => {
      const reg = library.push.reg();
      if (!(token in reg)) return;
      delete reg[token];
      write("utopia:push", reg);
      library.syncSoon();
    },
    /** Takes in the merged registry from a sync (pruned); an older snapshot without one leaves ours untouched. */
    take: (reg: Record<string, { platform: string; at: number }> | undefined) => {
      if (!reg) return;
      const cut = Date.now() - 90 * 864e5;
      write("utopia:push", Object.fromEntries(Object.entries(reg).filter(([, v]) => v && typeof v.at === "number" && v.at >= cut)));
    },
  },
  /** Values that lost a sync clash (newest first), kept 90 days. */
  conflicts: () => read<Conflict[]>("utopia:conflicts", []),
  /** Sync on: where to (a relay URL, "nostr" for the public Nostr relays, "google" for your Google account) and your code. Null while off; the code stays (vaultCode). */
  syncConfig: (): { relay: string; code: string } | null => { const c = syncSecret(); return c?.relay && c.code ? c : null; },
  /** Off (null) keeps your code: it is who you are on every device (docs/design/everywhere.md). A new code starts a fresh merge. */
  setSync: (c: { relay: string; code: string } | null) => {
    if (!c || c.code !== syncSecret()?.code) ls().removeItem("utopia:syncBase");
    setSecret("sync", JSON.stringify(c ?? { relay: "", code: library.vaultCode() }));
  },
  /** Your sync code, made on first use: the key your secrets travel under, whether sync is on or not. */
  vaultCode: (): string => { const c = syncSecret(); if (c?.code) return c.code; const code = newCode(); setSecret("sync", JSON.stringify({ relay: "", code })); return code; },
  syncedAt: () => read<number>("utopia:syncAt", 0),
  folderAt: () => read<number>("utopia:folderAt", 0),
  /** Every sync target in turn: the encrypted relay, then your folder. */
  async sync(ask = false): Promise<boolean> {
    try {
      const relay = await library.syncRelay(ask), folder = await library.syncFolder(ask);
      for (const id of Object.keys(library.shares())) await library.syncShared(id).catch((e) => log(id, "sync", (e as Error).message)); // one share failing doesn't stop the rest
      if (relay || folder) synced.forEach((f) => f());
      return relay || folder;
    } catch (e) {
      log("", "sync", e instanceof Error ? e.message : "sync failed");
      throw e;
    }
  },
  async syncFolder(ask = false): Promise<boolean> {
    const s = await openFolder(ask);
    if (!s) return false;
    // media files first, then the data naming them; never a download here (playable fetches on first use)
    const stuck = await putFiles(s, named(false), kept.get);
    if (stuck.length) log("", "sync", `${stuck.length} media file(s) didn't reach the folder. Trying again next sync`);
    const merged = await syncFolder(s, library.snapshot(), read("utopia:folderBase", null), merging);
    write("utopia:folderBase", library.apply(merged));
    // a media file named at the last round and by no data now (its item or app removed, here or on another device) leaves the folder
    write("utopia:files", await sweep(read<string[]>("utopia:files", []), s));
    write("utopia:folderAt", Date.now());
    return true;
  },
  async syncRelay(ask = false): Promise<boolean> {
    const c = library.syncConfig(), io = c?.relay === "google" ? await googleIo(ask) : c && isNostr(c.relay) ? nostrIo(c.relay, (keys[c.code] ??= space(c.code))) : c?.relay;
    if (!c || !io) return false; // your Google account without a token yet: a tap signs in again
    keys[c.code] ??= space(c.code);
    const seen = `utopia:syncRev:${keys[c.code].id}@${c.relay}`; // per relay: moving to a new relay starts its count afresh
    const v2 = `utopia:syncV2:${keys[c.code].id}`; // per space: once a tagged blob is seen, an untagged one is a downgrade
    const merged = (await syncOnce(io, c.code, read("utopia:syncBase", {}), library.snapshot(), keys[c.code], {
      get: () => read<number>(seen, 0), set: (n) => write(seen, Math.max(n, read<number>(seen, 0))), // highest revision seen: never accept lower
      tagged: () => read<boolean>(v2, false), tag: () => write(v2, true),
    }, merging)) as Snapshot;
    write("utopia:syncBase", library.apply(merged));
    write("utopia:syncAt", Date.now());
    return true;
  },
  // --- shared apps (shared.ts): one app's data on its own share code, merged with the people you share it with ---
  shares: (): Record<string, LiveShare> => { try { return JSON.parse(secret("share")) ?? {}; } catch { return {}; } },
  shareOf: (id: string): LiveShare | null => library.shares()[id] ?? null,
  setShare(id: string, c: LiveShare | null) {
    const { [id]: _, ...rest } = library.shares(), all = c ? { ...rest, [id]: c } : rest;
    setSecret("share", Object.keys(all).length ? JSON.stringify(all) : "");
    if (!c) ["shareBase", "shareAsks"].forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
  },
  sharedBase: (id: string) => read<Slice>(`utopia:shareBase:${id}`, {}),
  /** Devices asking the owner to add them (owner's device only). */
  shareAsks: (id: string) => read<Asks>(`utopia:shareAsks:${id}`, {}),
  /** Starts sharing an app on a relay: you own it. Returns the share; its link goes to the people you choose. */
  async share(id: string, relay: string): Promise<LiveShare> {
    if (isLocked(id)) throw new Error("A locked app's data is sealed to this device: unlock it to share it");
    const c = newShare(relay, id);
    library.setShare(id, c);
    await library.syncShared(id);
    return c;
  },
  /** Joins from a share link; brings the app if this device hasn't got it. */
  async join(text: string): Promise<LiveShare> {
    const c = joinShare(text);
    if (library.shareOf(c.app)) throw new Error("You already share this app: leave first to join another share of it");
    library.setShare(c.app, c);
    await library.syncShared(c.app).catch((e) => { library.setShare(c.app, null); throw e; });
    return c;
  },
  /**
   * One round for a shared app (on its own: an open shared app polls it); `leave` asks the owner to take you out. `members` (owner)
   * is the new roster to sign. A closed share (or your removal) ends it here, your copy stays; a move to a new code is followed.
   */
  async syncShared(id: string, leave = false, members?: Members): Promise<boolean> {
    const c = library.shareOf(id), name = library.get(id)?.name ?? id;
    if (!c) return false;
    if (isLocked(id)) throw new Error(`${name} is locked, so it isn't shared any more until you unlock it`);
    const s = (keys[c.code] ??= space(c.code)), seen = `utopia:syncRev:${s.id}@${c.relay}`;
    let part: Slice;
    try {
      part = await syncShare(c, library.sharedBase(id), { ...slice(library.snapshot(), id), ...(members && { members }) }, s, { get: () => read<number>(seen, 0), set: (n) => write(seen, Math.max(n, read<number>(seen, 0))) }, leave);
    } catch (e) {
      if (!(e instanceof Closed)) throw e;
      library.setShare(id, null);
      library.note({ app: id, title: `${name} isn't shared any more`, body: "Its owner closed the share or removed you. Your copy stays on this device." });
      return false;
    }
    const before = JSON.stringify([library.get(id), raw(id)]), now = library.apply(within(library.snapshot(), id, part));
    write(`utopia:shareBase:${id}`, { ...slice(now, id), members: part.members, roster: part.roster });
    if (c.role === "owner") write(`utopia:shareAsks:${id}`, part.asks ?? {});
    const was = JSON.stringify(library.shareOf(id));
    c.role = roleOf(part, c) ?? "viewer";
    if (JSON.stringify(c) !== was) library.setShare(id, c); // moved to a new code, or the owner changed your role
    if (JSON.stringify([library.get(id), raw(id)]) !== before) synced.forEach((f) => f()); // someone changed it: open screens reload
    return true;
  },
  /** Leaves a shared app; its data stays here. The owner leaving closes the share for everyone. */
  async leave(id: string) {
    const c = library.shareOf(id);
    if (!c) return;
    if (c.role === "owner") await close(c);
    else await library.syncShared(id, true);
    library.setShare(id, null);
  },
  /** Owner: adds a device that asked (or changes a member's role); it can change the data once it's an editor. */
  async admit(id: string, who: string, role: Exclude<Role, "owner">) {
    const key = library.sharedBase(id).members?.[who]?.key ?? library.shareAsks(id)[who]?.key;
    if (!key) throw new Error("That device hasn't asked to join");
    await library.syncShared(id, false, { ...library.sharedBase(id).members, [who]: { role, key } });
  },
  /** Removes people by moving the share to a new code; the others follow on their own, the removed can't read or change it any more. */
  async removeMember(id: string, members: string[]): Promise<LiveShare> {
    const c = library.shareOf(id);
    if (!c) throw new Error("This app isn't shared");
    const { share, base } = await rotate(c, { ...slice(library.snapshot(), id), members: library.sharedBase(id).members }, members);
    library.setShare(id, share);
    write(`utopia:shareBase:${id}`, base);
    return share;
  },
  /** Sync soon after a change (debounced); quiet on failure: next change or focus tries again. */
  syncSoon: () => (clearTimeout(soon), (soon = setTimeout(() => void library.sync().catch(() => undefined), 1500))),
  onSynced: (f: () => void) => (synced.add(f), () => void synced.delete(f)),
  /** App sources: URLs of a JSON list of packages, or an index of listings ({name, description, utopia, url}) fetched on Get. Last fetch is kept for offline. */
  sources: () => read<string[]>("utopia:sources", []),
  setSources: (s: string[]) => write("utopia:sources", s),
  repo: () => read<Listing[]>("utopia:repo", []),
  /** What the last refresh refused: a source whose index changed its signature, lost it, or went back to an older one. */
  sourceWarnings: () => read<string[]>("utopia:sourceWarn", []),
  /**
   * A signed index pins its source to its key (or a key its publisher moved to) and its `at` (no going back to an older index).
   * A pinned source that fails that keeps its last listings. Unsigned sources never pinned work as before.
   */
  async refresh() {
    const before = library.repo(), warn: string[] = [];
    const got = await Promise.all(library.sources().map((u) => fetch(u).then((r) => r.json()).then((j) => {
      const by = sourceKey(u, j);
      if (by === false) return warn.push(`App source ${u} changed its signature, so it wasn't updated`), before.filter((p) => p.url?.startsWith(new URL(".", u).href));
      return ((Array.isArray(j) ? j : j.apps) as Listing[]).map((p) => (typeof p?.url === "string" ? { ...p, url: new URL(p.url, u).href, by: by || undefined } : p));
    }).catch(() => [])));
    const ok: Listing[] = got.flat().flatMap((p) => { if (p?.url && p.utopia?.id) return [p]; try { return [parsePackage(p)]; } catch { return []; } });
    for (const p of ok) { // the same app re-signed after its key was stolen: trust it again, no prompt
      const have = p.by && library.get(p.utopia.id);
      if (have && library.stolen(p.utopia.id) && p.utopia.rev === rev(have) && follows(library.signer(p.utopia.id), p.by!)) ls().setItem(`utopia:signer:${p.utopia.id}`, p.by!);
    }
    for (const id of library.ids().filter(library.stolen)) // warn only, once: the app and its data stay
      if (!library.inbox().some((n) => n.app === id && n.body === STOLEN)) library.note({ app: id, title: `${library.get(id)?.name ?? id}: publisher key stolen`, body: STOLEN });
    write("utopia:repo", ok);
    write("utopia:sourceWarn", warn);
    return ok;
  },
  /** The full package behind a listing: index entries are downloaded on demand. */
  fetchApp: async (p: Listing): Promise<UtopiaPackage> => {
    if (!p.url) return p;
    const got = parsePackage(await (await fetch(p.url)).json());
    // rev() trusts a stored rev, so hash the file without it: a swapped file can't just claim the listed rev
    const { rev: _, ...meta } = got.utopia, signer = verify(got as Signed);
    if (got.utopia.id !== p.utopia.id || (p.utopia.rev && rev({ ...got, utopia: meta as UtopiaMeta }) !== p.utopia.rev)) throw new Error("This download doesn't match its listing");
    if (p.by && !(signer && (follows(p.by, signer) || follows(signer, p.by)))) throw new Error("This download doesn't match its listing"); // a signed index's apps are its signer's
    return got;
  },
};

/** An app in Discover: a full package, or an index entry whose `url` holds it; `by` is the key that signed its index. */
export type Listing = UtopiaPackage & { url?: string; by?: string };
export const STOLEN = "Its publisher reported the key that signed it stolen. It still works; update to the re-signed copy from its source.";
/** A source index's signer ("" unsigned and never pinned), or false: tampered, unsigned or re-signed after it was pinned, a stolen key, or older than the last. */
function sourceKey(u: string, j: { at?: unknown; signature?: Signature }): string | false {
  const pin = read<{ key: string; at: number } | null>(`utopia:source:${u}`, null), key = Array.isArray(j) ? null : verify(j), at = typeof j.at === "number" ? j.at : 0;
  if (key === false || (!key && pin)) return false;
  if (!key) return "";
  learn(j.signature?.keys);
  if (stolen(key) || (pin && (!follows(pin.key, key) || at < pin.at))) return false;
  write(`utopia:source:${u}`, { key, at });
  return key;
}

// --- sharing: an app (and, if you like, its data) travels as a file, a link or QR codes; no server sees it ---
const origin = () => (Platform.OS === "web" ? globalThis.location.origin + (process.env.EXPO_BASE_URL ?? "") : link().slice(0, -1));
/** `why`: what History calls the version this replaces (a remix says so); links never carry it. */
export type Shared = { pkg: UtopiaPackage; data?: JsonObject; why?: string };
/** `…/open#z<deflated JSON>`: the app, or `{pkg, data}` when sharing data too. */
export const linkFor = (pkg: UtopiaPackage, data?: JsonObject) => `${origin()}/open#z${b64(deflateSync(strToU8(JSON.stringify(data ? { pkg, data } : pkg)), { level: 9 }), true)}`;
const tooBig = () => new Error("This link is too big to open");
/** Inflates a little at a time and stops past 4 MB: a small link can't balloon. */
const inflateCapped = (z: Uint8Array) => {
  const out: Uint8Array[] = [];
  let n = 0;
  const s = new Inflate((c) => { if ((n += c.length) > 4_000_000) throw tooBig(); out.push(c); });
  for (let i = 0; i < z.length; i += 1024) s.push(z.subarray(i, i + 1024), i + 1024 >= z.length);
  const all = new Uint8Array(n);
  out.reduce((at, c) => (all.set(c, at), at + c.length), 0);
  return all;
};
export const fromLink = (link: string): Shared => {
  const h = link.replace(/^.*#/, ""); // older links are plain base64 JSON
  if (h.length > 2_000_000) throw tooBig();
  const v = JSON.parse(h.startsWith("z") ? strFromU8(inflateCapped(unb64(h.slice(1)))) : new TextDecoder().decode(unb64(h)));
  if (!v?.pkg) return { pkg: parsePackage(v) };
  if (v.data != null && (typeof v.data !== "object" || Array.isArray(v.data))) throw new Error("Unreadable data");
  if (v.data && strToU8(JSON.stringify(v.data)).length > 1_000_000) throw new Error("This link carries over 1 MB of data, so it wasn't opened");
  return { pkg: parsePackage(v.pkg), data: v.data ?? undefined };
};
/** Items per list in some data: what a link carries, shown before it's taken in. */
export const counts = (d?: JsonObject) => Object.entries(d ?? {}).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.length] as const] : []));

/** An incoming app next to what's installed: new, the same, an update from its pinned publisher, or another app on the same id. */
export type Incoming = { kind: "new" | "same" | "update" | "other"; have: UtopiaPackage | null; more: ReturnType<typeof extraAsks>; breaks: ReturnType<typeof breaksFor>; replace: boolean; copy: string };
export function incoming(pkg: UtopiaPackage): Incoming {
  const id = pkg.utopia.id, have = library.get(id), pinned = library.signer(id), signer = admit(pkg as Signed, ""); // throws if tampered
  const own = !!pinned && !!signer && follows(pinned, signer); // its publisher, maybe on a key it moved to
  const kind = !have ? "new" : rev(have) === rev(pkg) ? "same" : own ? "update" : "other";
  let n = 2;
  while (library.get(`${id}-${n}`)) n++;
  // a pinned app can only be replaced by its own publisher; anyone can sit beside it
  return { kind, have, more: extraAsks(have?.utopia ?? {}, pkg.utopia), breaks: have ? breaksFor(have, pkg, library.all()) : [], replace: !pinned || own, copy: `${id}-${n}` };
}
/** The person's answer: another app on an installed id replaces it or sits beside it; data it carries is added, swapped in, or left out. */
export type Choice = { app?: "replace" | "both"; data?: "add" | "replace" | "ignore" };
/** Take in something shared, as chosen. Nothing replaces another app without `app`, and data is only kept when `data` says so. Returns where it landed. */
export const receive = ({ pkg, data, why }: Shared, how: Choice = {}) => {
  const what = incoming(pkg), app = what.kind === "other" ? how.app : undefined;
  if (what.kind === "other" && !app) throw new Error(`You already have an app with ${pkg.name}'s id: choose Replace or Keep both`);
  const id = app === "both" ? what.copy : pkg.utopia.id;
  if (app === "both") {
    const { signature: _, ...copy } = pkg as Signed; // its signature covered the old id
    library.install({ ...copy, name: `${pkg.name} ${id.slice(pkg.utopia.id.length + 1)}`, utopia: { ...pkg.utopia, id } });
  } else if (what.kind !== "same") {
    library.install(pkg, why ?? (app === "replace" ? "Before a replace" : "Before an update")); // keeps the old app and data; refuses to replace a pinned app with another publisher's
    if (app === "replace") library.revoke(id); // your data stays; the new app asks again
  }
  if (what.kind === "same" && data && (how.data === "add" || how.data === "replace")) library.keep(id, "Before an import"); // a new file was kept above (or there was nothing)
  if (data && how.data === "add") library.save(id, merge3({}, library.data(id) ?? {}, data) as JsonObject);
  if (data && how.data === "replace") library.save(id, data);
  return id;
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
  return res.canceled ? null : readPackage(res.assets[0].uri);
}
/** An app file at `uri` (picked, shared in, or opened with Utopia). */
export const readPackage = async (uri: string) => parsePackage(JSON.parse(await readText(uri)));
/** A picked or shared file's text. */
export const readText = (uri: string) => (Platform.OS === "web" ? fetch(uri).then((r) => r.text()) : new File(uri).text());
/** Pick a text file (JSON by default): its text, or null if cancelled. */
export async function pickText(types = ["application/json"]): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: [...types, "*/*"], copyToCacheDirectory: true });
  return res.canceled ? null : readText(res.assets[0].uri);
}

/** Native ops a package may call (gated by its declared permissions at install). */
/** Web: shrink a picked photo to a small JPEG data URL so it fits in local storage. Native: copy it out of the picker cache (a media file). */
async function keepPhoto(uri: string, app: string) {
  if (Platform.OS !== "web") return keep(uri, "jpg", app);
  const img = Object.assign(document.createElement("img"), { src: uri });
  await img.decode();
  const k = Math.min(1, 800 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: img.width * k, height: img.height * k });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.7);
}

// Reminders show even while Utopia is open.
if (Platform.OS !== "web") Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
const timeout = <T,>(p: Promise<T>, ms: number, msg: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
/** A native choice sheet; resolves the picked index, or -1 on cancel. */
const choose = (title: string, options: string[]) =>
  new Promise<number>((done) => Alert.alert(title, undefined, [...options.map((text, i) => ({ text, onPress: () => done(i) })), { text: "Cancel", style: "cancel" as const, onPress: () => done(-1) }], { cancelable: true, onDismiss: () => done(-1) }));
// Media files (names in folder.ts): what an app picks or records is kept on this device and, up to 25 MB, named by its
// bytes, f-<app>-<hash>.<ext>, so a connected folder gets a copy (library.syncFolder) and other devices fetch it on first use.
// Phones keep it in their documents folder; the web inlines it in the app's data, or with keep:false (long audio) keeps it
// in the browser's own storage. The relay never carries these files: only the folder does.
const MEDIA = "utopia.media"; // not "utopia-…": the service worker clears those on each release
const MAX = 25 * 2 ** 20;
const mediaKey = (id: string) => new URL(`/__media/${id}`, location.origin).href;
const doc = (n: string) => new File(Paths.document, n);
/** Kept in the last minute: maybe not in the app's saved data yet, so no clean-up touches it. */
const fresh = new Map<string, number>();
/** This device's media files, by name. */
const kept = {
  get: async (n: string) => {
    if (Platform.OS !== "web") return doc(n).exists ? { bytes: await doc(n).bytes(), mime: doc(n).type ?? "" } : null;
    const r = await (await caches.open(MEDIA)).match(mediaKey(n));
    return r ? { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "" } : null;
  },
  put: async (n: string, b: Uint8Array, mime: string) => {
    if (Platform.OS !== "web") return doc(n).write(b);
    await (await caches.open(MEDIA)).put(mediaKey(n), new Response(b as Uint8Array<ArrayBuffer>, { headers: mime ? { "content-type": mime } : {} }));
    void keepStorage(); // ask the browser to keep it when space runs low
  },
  /** A URL a player can open, or null when it isn't here. Web: an object URL (revoke it when done). */
  url: async (n: string) => {
    if (Platform.OS !== "web") return doc(n).exists ? doc(n).uri : null;
    const r = await (await caches.open(MEDIA)).match(mediaKey(n));
    return r ? URL.createObjectURL(await r.blob()) : null;
  },
  drop: async (n: string) => void (Platform.OS !== "web" ? doc(n).exists && doc(n).delete() : await (await caches.open(MEDIA)).delete(mediaKey(n))),
};
/**
 * Keeps a temp file (picked or recorded). `media` (keep:false) gives "media:<name>" on every platform and refuses files
 * over 25 MB; otherwise phones give the copy's file:// URI (named by its bytes; a bigger one stays on this device only,
 * as before) and the web inlines it as a data URL.
 */
async function keep(uri: string, ext: string, app: string, media = false): Promise<string> {
  const big = () => new Error("That file is over 25 MB, too big to keep in an app. Choose a smaller one.");
  if (Platform.OS === "web") {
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
const named = (all: boolean) => filesIn([library.ids().map((id) => [raw(id), all && library.history(id)]), library.conflicts()]); // sealed data lists its files
/** Drops media files no data here names any more: from the folder, given one, and from this device unless History names them. Returns the names to check next round. */
async function sweep(names: Iterable<string>, s?: Store) {
  const data = named(false), next = [...data];
  let all: Set<string> | undefined;
  for (const n of names) {
    if (data.has(n)) continue;
    if (Date.now() - (fresh.get(n) ?? 0) < 60_000) next.push(n); // kept just now: maybe not saved yet
    else await Promise.all([s?.remove(n), !(all ??= named(true)).has(n) && kept.drop(n)]);
  }
  return next;
}
/** A media file this device doesn't have yet: from the folder, once, then kept here. */
async function fetchFile(n: string) {
  const s = await openFolder(true).catch(() => null);
  if (!s) throw new Error("That sound is in your Utopia folder: connect the folder in Settings to play it on this device");
  const b = await readFile(s, n);
  if (!b) throw new Error("That sound hasn't reached your folder yet. Sync the device that added it, then try again");
  await kept.put(n, b, "");
  return (await kept.url(n))!;
}
/** A URL the audio player can open: a media file from this device, else from the folder; older web media by its id. */
async function playable(uri: string) {
  if (uri.startsWith("blob:")) await fetch(uri).catch(() => Promise.reject(new Error("That sound is gone since the page reloaded: add it again")));
  const n = fileOf(uri);
  if (n && !(Platform.OS !== "web" && uri.startsWith("file:") && new File(uri).exists)) return (await kept.url(n)) ?? fetchFile(n); // another phone's file:// too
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
const q = (o: Record<string, unknown>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");

/** Tool files: data URLs on the web, real files on phones. */
const toolFiles: FileIO = {
  read: async (uri) => (uri.startsWith("data:") ? unb64(uri.slice(uri.indexOf(",") + 1)) : await new File(uri).bytes()),
  write: async (f) => {
    if (Platform.OS === "web") return `data:${f.mime || "application/octet-stream"};base64,${b64(f.data)}`;
    const out = new File(Paths.document, `${Date.now().toString(36)}-${f.name}`);
    out.write(f.data);
    return out.uri;
  },
};

// --- battery and network, for workflow triggers (flows.ts): read now, and heard while Utopia runs ---
type WebBattery = EventTarget & { level: number; charging: boolean };
const webBattery = () => (globalThis.navigator as unknown as { getBattery?: () => Promise<WebBattery> } | undefined)?.getBattery?.(); // Chromium only
/** The battery now: percent and whether it's plugged in; null where this device can't tell (a browser without the Battery API). */
export async function power(): Promise<{ level: number; charging: boolean } | null> {
  if (Platform.OS === "web") {
    const b = await webBattery();
    return b ? { level: Math.round(b.level * 100), charging: b.charging } : null;
  }
  const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
  const S = Battery.BatteryState;
  return level < 0 ? null : { level: Math.round(level * 100), charging: [S.CHARGING, S.FULL, S.NOT_CHARGING].includes(state) }; // plugged in, charging or not
}
/** The network now: online, and on Wi-Fi (a browser knows that only on Android Chrome). */
export async function net(): Promise<{ online: boolean; wifi: boolean }> {
  if (Platform.OS === "web") {
    const on = globalThis.navigator?.onLine !== false, c = (globalThis.navigator as unknown as { connection?: { type?: string } } | undefined)?.connection;
    return { online: on, wifi: on && c?.type === "wifi" };
  }
  const n = await Network.getNetworkStateAsync();
  return { online: n.isInternetReachable ?? !!n.isConnected, wifi: !!n.isConnected && n.type === Network.NetworkStateType.WIFI };
}
/** Calls `f` when the battery changes; returns what stops it. */
export function onPower(f: () => void): () => void {
  if (Platform.OS !== "web") {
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
  if (Platform.OS !== "web") {
    const s = Network.addNetworkStateListener(f);
    return () => s.remove();
  }
  ["online", "offline"].forEach((e) => globalThis.addEventListener?.(e, f));
  return () => ["online", "offline"].forEach((e) => globalThis.removeEventListener?.(e, f));
}

/** `app`: the app calling, when the host knows it (reminders are kept per app). */
export async function native(kind: string, args: unknown, app = ""): Promise<unknown> {
  const a = (args ?? {}) as Record<string, unknown>;
  const text = typeof args === "string" ? args : String(a.text ?? a.message ?? "");
  const web = Platform.OS === "web";
  switch (kind) {
    case "tool": { // a built-in tool (packages/tools, if Utopia has them): runs right here on the device
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // two frames: "Running…" is on screen before heavy work holds the JS thread
      const run = runTool(String(a.id), (a.input ?? {}) as Record<string, unknown>, toolFiles);
      if (!run) throw new Error(`No tool ${String(a.id)}`);
      return run.catch((e: Error) => ({ ok: false, text: `⚠️ ${e.message}`, files: [] }));
    }
    case "connector": // an outside service the app lists, on the account you connected (connectors.ts): never the token itself
      return runConnector(app, library.get(app)?.utopia.connectors, a);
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
      return r.canceled ? undefined : keepPhoto(r.assets[0].uri, app);
    }
    case "location": {
      if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Location is turned off for Utopia in Settings");
      const pos = await timeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 15000, "No GPS fix").catch(() => Location.getLastKnownPositionAsync());
      if (!pos) throw new Error("Couldn't find where you are. Try again outside or with Wi-Fi on.");
      return { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) };
    }
    case "heading": {
      if (web) return webHeading();
      if ((await Location.requestForegroundPermissionsAsync()).status !== "granted") throw new Error("Compass isn't available here");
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
        return r.uri ? keep(r.uri, web ? "" : "m4a", app, a.keep === false) : undefined; // the web's recording type gives its extension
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
    case "loop": {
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
      if (web) {
        const r = await webPasskey();
        if (r !== "none") return r === "ok";
        throw new Error("Face ID / fingerprint isn't set up on this device");
      }
      if (!(await LocalAuth.hasHardwareAsync()) || !(await LocalAuth.isEnrolledAsync())) throw new Error("Face ID / fingerprint isn't set up on this device");
      return (await LocalAuth.authenticateAsync({ promptMessage: String(a.reason ?? "Unlock") })).success;
    }
    case "scan": {
      const codes: BarcodeType[] = ["qr", "ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "pdf417", "datamatrix"];
      await need(Camera.requestCameraPermissionsAsync(), "Camera");
      if (web) {
        if (!webScan.open) throw new Error("Scanning needs the app's screen open");
        return webScan.open(codes);
      }
      return new Promise((done) => {
        // Android's scanner is its own screen: coming back without a code means it was closed.
        const end = (v?: string) => (sub.remove(), back.remove(), done(v));
        const sub = CameraView.onModernBarcodeScanned((e) => (Platform.OS === "ios" && CameraView.dismissScanner(), end(e.data)));
        const back = AppState.addEventListener("change", (s) => s === "active" && setTimeout(end, 800));
        CameraView.launchScanner({ barcodeTypes: codes });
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
      // keep:false: a media file (media:…), so a long track isn't copied into the app's saved data
      return { name: f.name, size: f.size ?? 0, uri: await keep(f.uri, /\.([^.]+)$/.exec(f.name)?.[1] ?? "bin", app, a.keep === false) };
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
    case "health": { // health.ts: per-day numbers, or workouts; phones and iPads only
      const type = String(typeof args === "string" ? args : a.type) as HealthType;
      if (!HEALTH_TYPES.includes(type)) throw new Error(`Health data type must be one of ${HEALTH_TYPES.join(", ")}`);
      if (Platform.OS === "android") return healthConnect(require("react-native-health-connect"), type, daysBack(a.days));
      if (Platform.OS === "ios") return healthKit(require("@kingstinct/react-native-healthkit"), type, daysBack(a.days));
      throw new Error("Health data isn't available here: only iPhone, iPad and Android phones have it");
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
      return r.canceled ? undefined : keep(r.assets[0].uri, "mp4", app);
    }
    case "thumbnail": { // media.ts: a small thumbnail for an attachment (pickImage/pickFile/folder). Web makes one with a canvas; phones keep the full-res file, which Image/Media renders downscaled.
      const uri = String(typeof args === "string" ? args : a.uri ?? "");
      if (!uri) throw new Error("thumbnail needs an image uri");
      return web ? thumbnail(uri, Number(a.size) || 256) : uri;
    }
    case "ocr": { // text from a photo. Web reads it with the browser's own detector where there is one; a phone build without a vision module says so plainly.
      const uri = String(typeof args === "string" ? args : a.uri ?? "");
      if (!uri) throw new Error("ocr needs an image uri");
      if (!web) throw new Error("Reading text from photos isn't available in this Utopia build on this device");
      const text = await ocrImage(uri);
      if (text === null) throw new Error("This browser can't read text from images");
      return text;
    }
    case "mediaSearch": // on-device ranking over media text (OCR, captions, transcripts, file names); nothing leaves the device → [{id, score}] best first
      return searchMedia(String(a.query ?? (typeof args === "string" ? args : "")), Array.isArray(a.items) ? (a.items as MediaItem[]) : [], Number(a.limit) || 20);
    case "nfc": {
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
    case "smsCode": { // the code in the next text the person approves: Google's SMS User Consent (modules/utopia-sms), so never READ_SMS
      const sms = Platform.OS === "android" ? requireOptionalNativeModule<{ receive(): Promise<string | null> }>("UtopiaSms") : null;
      if (!sms) throw new Error(Platform.OS === "android" ? "Reading codes from texts needs the newest Utopia app" : `Reading a code from a text isn't possible on this device: ${Platform.OS === "ios" ? "tap the code the keyboard offers" : "type the code"}`);
      const msg = await sms.receive(); // null: declined; it fails after 5 minutes without a text
      if (msg == null) return undefined;
      const code = codeIn(msg);
      if (!code) throw new Error("That text has no code in it");
      return code;
    }
    case "settings":
      if (web) throw new Error("There are no device settings to open here. Use your browser's site settings");
      return void Linking.openSettings();
    case "folder": {
      // the person's own files in their Utopia folder → [{id, name, url}] for Media / Image
      const s = await openFolder();
      if (!s) throw new Error("Connect a folder in Utopia Settings first");
      return folderFiles(s);
    }
    case "notify": // reminders.ts; returns the reminder's id. It reaches the inbox when it comes due, so callers don't note it.
      return remind(isLocked(app) && a.cancel == null ? { ...a, title: library.get(app)?.name ?? "Reminder", body: "Locked: open the app to see it" } : a, app || "utopia"); // a locked app's reminders carry none of its data
  }
  throw new Error(`Unknown native ${kind}`);
}

// --- T12 · child apps on the device's own launcher ---
// Each app the person chose becomes its own icon on the system launcher, opening Utopia straight into that app (solo) and sharing
// this one library. What each platform can do differs, so addToLauncher says plainly what happened or hands back the steps to show.
const CHILD_CACHE = "utopia.child"; // per-app PWA manifests the service worker serves (public/sw.js); not "utopia-…", so releases leave it
let installPrompt: (Event & { prompt: () => Promise<void> }) | null = null;
if (Platform.OS === "web" && typeof window !== "undefined")
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e as typeof installPrompt; });
const macApp = () => typeof window !== "undefined" && !!(window as unknown as { utopiaMac?: unknown }).utopiaMac; // the Mac app is the web build in a WKWebView
const soloOf = (p: UtopiaPackage): Solo => ({ app: p.utopia.id, name: p.name, icon: p.utopia.icon, color: p.utopia.color });

/** What a platform can do with a child app, and when it can't do it itself, the steps to show the person. `done` true means it's on its way. */
export type Launch = { done: boolean; title: string; steps?: string[] };
/** Add an app to the device's own launcher as its own child app (its name and icon), opening Utopia into it in solo mode. */
export async function addToLauncher(pkg: UtopiaPackage): Promise<Launch> {
  const s = soloOf(pkg);
  if (Platform.OS === "android") return addChildAndroid(s);
  if (Platform.OS === "ios") return { done: false, title: `Add ${s.name} to your Home Screen`, steps: iosSteps(s) };
  if (macApp()) return { done: false, title: `Add ${s.name} to the Dock`, steps: macSteps(s) };
  return addChildWeb(s); // web (and Windows/Mac browsers)
}

const childIcons = (s: Solo, draw: typeof import("./solo").drawIcon) => {
  const png = (n: number, round?: boolean) => draw(s, n, round) ?? "";
  return [
    { src: png(192), sizes: "192x192", type: "image/png", purpose: "any" },
    { src: png(512), sizes: "512x512", type: "image/png", purpose: "any" },
    { src: png(512, false), sizes: "512x512", type: "image/png", purpose: "maskable" },
  ].filter((i) => i.src);
};
async function addChildWeb(s: Solo): Promise<Launch> {
  const { childManifest, childManifestUrl, drawIcon } = await import("./solo");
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
  const { androidShortcut } = await import("./solo");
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
 * (runner/*) can reach the phone while it's closed. Phones only. The web uses its own in-app/local notifications (reminders.ts),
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
