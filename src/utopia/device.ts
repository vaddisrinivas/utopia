import { Platform } from "react-native";
import { forgetLock, isLocked, isSealed, newLock, sealWith, snapLocks, takeLocks, toStore, unlock, unseal, view } from "./applock";
import type { JsonObject } from "../a2ui";
import { asksAny, asksMore, breaksFor, extraAsks, parsePackage, type UtopiaMeta, type UtopiaPackage } from "./package";
import { forget } from "./perms";
import { admit, follows, learn, rev, ring, stolen, verify, type Ring, type Signed, type Signature } from "./sign";
import { filesIn, homeFolders, putFiles, syncFolder, type Snapshot } from "./folder";
import { openFolder } from "../../packages/native/store";
import { log } from "./log";
import { onChanged, saveFailed } from "./storage";
import { secret, setSecret } from "../../packages/native/secrets";
import { client } from "./ai";
import { newCode, space, space2, syncCrdt, type Io } from "./sync";
import * as crdt from "./crdt";
import type { Conflict } from "./crdt";
import type { MergeableStore } from "tinybase";
import { climb, routeList, type Route } from "./routes";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { isNostr, nostrIo } from "./nostr";
import { googleIo } from "./google";
import { blobKey, blobName, putBlobs } from "./blobs";
import { vaultIn, vaultOut } from "./vault";
import * as Device from "expo-device";
import { close, Closed, joinShare, newShare, roleOf, rotate, slice, syncShare, within, type Asks, type Members, type Role, type Share as LiveShare, type Slice } from "./shared";
import { forgetReminders } from "../../packages/native/reminders";
import { deflateSync, Inflate, strFromU8, strToU8 } from "fflate";
import { b64, unb64 } from "./base64";
import { link } from "../brand";
import { z } from "zod";
import { parseText } from "./yaml";

import { blobHome, kept, named, sweep } from "../../packages/native/device";
/** Everything device-side: the local library (localStorage on every platform; on the web big keys sit in IndexedDB behind it, see storage.ts), files, links, native ops. */
const ls = () => globalThis.localStorage;
/** Settings that sync with the library: the language and its digit style (strings/index.ts LANG_KEY, DIGITS_KEY: literals here, this data layer doesn't import the shell). */
const PREFS = ["utopia:lang", "utopia:digits"];
export const read = <T,>(k: string, fallback: T): T => {
  try {
    return JSON.parse(ls().getItem(k) ?? "") as T;
  } catch {
    return fallback;
  }
};
export const write = (k: string, v: unknown) => {
  try {
    ls().setItem(k, JSON.stringify(v));
    const d = /^utopia:data:(.+)/.exec(k)?.[1];
    if (d) ls().setItem("utopia:wat", JSON.stringify({ ...read("utopia:wat", {}), [d]: Date.now() })); // when the user edited it: sync stamps the change with that, not with the time of the sync
  } catch (e) {
    saveFailed(e); // a full disk: the banner says so, rather than an error nobody catches
  }
};

/** An app's data as stored: a locked app's sealed (applock.ts). */
export const raw = (id: string) => read<JsonObject | undefined>(`utopia:data:${id}`, undefined);
// what this device learned about publisher keys (moves, stolen keys) lives with the library
ring.read = () => read<Ring>("utopia:keys", {});
ring.write = (r) => write("utopia:keys", r);

const keys: Record<string, ReturnType<typeof space>> = {};
const syncSecret = (): { relay: string; code: string } | null => { try { return JSON.parse(secret("sync")); } catch { return null; } };
const vaultKey = () => { const code = library.vaultCode(); return (keys[code] ??= space(code)).key; };
const synced = new Set<() => void>();
const dials: { near?: () => Promise<boolean>; peers?: (addrs: string[]) => Promise<boolean> } = {}; // how to reach devices nearby and at known addresses (nearbyHere.ts)
onChanged(() => synced.forEach((f) => f())); // another tab saved (web): reload like after a sync
const saved = new Set<(id: string, before: JsonObject | undefined, after: JsonObject) => void>();
export type Note = { app: string; title: string; body: string; at: number };
/** An app file and its data as they were before something replaced them (History). */
export type Kept = { at: number; why: string; pkg: UtopiaPackage; data?: JsonObject };
let soon: ReturnType<typeof setTimeout> | undefined;

/** The name the people you share an app with see by default: this device's name. */
const whoAmI = () => Device.deviceName || Device.modelName || (Platform.OS === "web" ? "Web" : "A device");

/**
 * Sync state (crdt.ts): `utopia:crdt` is this device's CRDT store, `utopia:syncBase` what the library looked like after the last round.
 * The store is created from the base on the first round (the old snapshot is read, never changed or removed). This device's edits since the base go in,
 * each stamped with when it was made (`utopia:wat`, written by `write`). A round commits by merging its result into whatever is stored now,
 * so a nearby round that landed meanwhile isn't lost; rounds run one at a time. The one place the store is kept.
 */
const stored = () => read<crdt.Content | undefined>("utopia:crdt", undefined);
const crdtStore = () => {
  const base = read<unknown>("utopia:syncBase", {}), state = stored(), s = state ? crdt.load(state) : crdt.seed(base), wat = read<Record<string, number>>("utopia:wat", {});
  crdt.edit(s, base, library.snapshot(), (p) => (p[0] === "data" ? wat[p[1] as string] : undefined));
  return s;
};
const crdtCommit = (s: MergeableStore) => {
  const m = crdt.load(stored());
  crdt.take(m, crdt.wire(s));
  const merged = crdt.snapshot(m) as Snapshot, lost = crdt.lost(read("utopia:syncBase", {}), library.snapshot(), merged);
  write("utopia:crdt", m.getMergeableContent()); // the store first: if applying stops half way, the next round finds the library behind the store, not the store behind the library
  write("utopia:syncBase", library.apply(merged));
  library.lose(lost);
};
let lane: Promise<unknown> = Promise.resolve();
const crdtRound = (f: (s: MergeableStore) => Promise<unknown>) =>
  (lane = lane.catch(() => undefined).then(async () => {
    const t0 = Date.now(), s = crdtStore();
    await f(s);
    crdtCommit(s);
    ls().setItem("utopia:wat", JSON.stringify(Object.fromEntries(Object.entries(read<Record<string, number>>("utopia:wat", {})).filter(([, at]) => at > t0)))); // what this round took in
  }));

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
  /** The assistant's "One tool" mode (freehand.ts): one sandboxed script tool instead of one per action. Off by default. */
  lean: () => ls().getItem("utopia:lean") === "1",
  setLean: (on: boolean) => ls().setItem("utopia:lean", on ? "1" : ""),
  /** Your AI as set in Settings, or null. */
  ai: () => client(library.key(), library.model(), library.aiUrl()),
  // --- sync: the whole library as one snapshot, merged with your other devices through an encrypted relay ---
  snapshot: (): Snapshot => ({
    order: library.ids(),
    apps: Object.fromEntries(library.all().map((p) => [p.utopia.id, p])),
    data: Object.fromEntries(library.ids().flatMap((id) => { const d = raw(id); return d ? [[id, d] as const] : []; })), // a locked app's sealed, as stored
    grants: Object.fromEntries(library.ids().filter(library.granted).map((id) => [id, true])),
    signers: Object.fromEntries(library.ids().flatMap((id) => (library.signer(id) ? [[id, library.signer(id)]] : []))),
    folders: homeFolders(read("utopia:folders", [])), // home folders (home.ts), always present: [] says they were all deleted
    ...(() => { const locks = snapLocks(library.ids()); return locks && { locks }; })(),
    ...(() => { const push = library.push.reg(); return Object.keys(push).length ? { push } : {}; })(), // N7: device push tokens (prune the stale on the way out)
    ...(() => { const vault = vaultOut(vaultKey()); return Object.keys(vault).length ? { vault } : {}; })(), // your secrets and connector settings, sealed
    prefs: Object.fromEntries(PREFS.flatMap((k) => { const v = ls().getItem(k); return v ? [[k, v]] : []; })), // always present: {} says "match the device" on every device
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
      if (s.grants?.[id] && !now.utopia.permissions?.length && !asksAny(now.utopia)) library.grant(id); // an app that asks for something asks on each device
      return true;
    });
    write("utopia:apps", took);
    takeLocks(s.locks, (id) => s.data?.[id] ?? raw(id), took);
    if (Array.isArray(s.folders)) write("utopia:folders", homeFolders(s.folders)); // a snapshot from an older Utopia has none: keep yours
    library.push.take(s.push); // N7: every device's push tokens, as merged (empty snapshots from an older Utopia leave ours)
    vaultIn(s.vault, vaultKey()); // secrets and connector settings newer than this device's
    if (s.prefs && typeof s.prefs === "object") for (const k of PREFS) { const v = s.prefs[k]; if (typeof v === "string" && v) ls().setItem(k, v); else ls().removeItem(k); } // the language you picked on another device (screens follow: library.onSynced)
    return library.snapshot();
  },
  // --- push from outside (N7): each device's Expo push token, kept in the synced snapshot so the always-on runner (packages/runner/*)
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
  /** The order sync tries its routes (routes.ts): nearby, a known address, your relay, Nostr, your folder. A setting; the first that works ends the round. */
  routes: (): Route[] => routeList(read<unknown>("utopia:syncRoutes", null)),
  /** Saves the order ("" back to the default). Nostr as a fallback to your own relay needs it named here: it is public. */
  setRoutes: (v: string) => (v.trim() ? write("utopia:syncRoutes", routeList(v)) : ls().removeItem("utopia:syncRoutes")),
  /** Which route last carried a sync, for Storage's status. */
  syncedVia: () => read<string>("utopia:syncVia", ""),
  /** The last address each of your devices was reached at (LAN or Tailscale), for the "peers" route; `manual` ones you typed. This device only: an address means nothing on another. */
  peers: {
    addrs: () => read<Record<string, { addr: string; at: number }>>("utopia:peerAddrs", {}),
    remember: (peer: string, addr: string) => {
      if (!addr || library.peers.addrs()[peer]?.addr === addr) return;
      const all = { ...library.peers.addrs(), [peer]: { addr, at: Date.now() } };
      write("utopia:peerAddrs", Object.fromEntries(Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, 20)));
    },
    manual: () => read<string[]>("utopia:peerManual", []),
    setManual: (list: string[]) => write("utopia:peerManual", list.map((x) => x.trim()).filter((x) => /^[\w.[\]:-]+$/.test(x)).slice(0, 10)),
    /** Every address to try: the ones you typed, then the last seen, newest first. */
    all: () => [...new Set([...library.peers.manual(), ...Object.values(library.peers.addrs()).sort((a, b) => b.at - a.at).map((x) => x.addr)])],
  },
  /** nearbyHere.ts says how to reach devices on this Wi-Fi, and at known addresses, while it runs. */
  setDials: (d: { near?: () => Promise<boolean>; peers?: (addrs: string[]) => Promise<boolean> }) => void ((dials.near = d.near), (dials.peers = d.peers)),
  /** Every route in the order you set, until one works (routes.ts); the three-way merge is the same on each. */
  async sync(ask = false): Promise<boolean> {
    try {
      const c = library.syncConfig(), explicit = ls().getItem("utopia:syncRoutes") !== null, lap = <T,>(f: () => Promise<T>) => Promise.race([f(), new Promise<T>((_, no) => setTimeout(() => no(new Error("took too long")), 20_000))]);
      const { via, error } = await climb(library.routes(), {
        nearby: () => (dials.near && c ? lap(dials.near) : undefined),
        peers: () => (dials.peers && c && library.peers.all().length ? lap(() => dials.peers!(library.peers.all())) : undefined),
        relay: () => (c && c.relay !== "nostr" ? library.syncRelay(ask) : undefined),
        nostr: () => (c && (c.relay === "nostr" || explicit) ? library.syncRelay(ask, "nostr") : undefined),
        folder: () => library.syncFolder(ask),
      }, (r, e) => log("", "sync", `${r}: ${e instanceof Error ? e.message : "failed"}`));
      for (const id of Object.keys(library.shares())) await library.syncShared(id).catch((e) => log(id, "sync", (e as Error).message)); // one share failing doesn't stop the rest
      if (via) { write("utopia:syncVia", via); synced.forEach((f) => f()); }
      if (!via && error) throw error;
      return !!via;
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
    await crdtRound((store) => syncFolder(s, store, read("utopia:syncBase", null)));
    // a media file named at the last round and by no data now (its item or app removed, here or on another device) leaves the folder
    write("utopia:files", await sweep(read<string[]>("utopia:files", []), (n) => s.remove(n)));
    write("utopia:folderAt", Date.now());
    return true;
  },
  /** `via`: another route's address for this round (the public Nostr relays as a fallback), with the same code. */
  async syncRelay(ask = false, via?: string): Promise<boolean> {
    const c0 = library.syncConfig(), c = c0 && via ? { ...c0, relay: via } : c0, io = c?.relay === "google" ? await googleIo(ask) : c && isNostr(c.relay) ? nostrIo(c.relay, space2(c.code)) : c?.relay;
    if (!c || !io) return false; // your Google account without a token yet: a tap signs in again
    const legacy = isNostr(c.relay) ? nostrIo(c.relay, space(c.code)) : undefined; // the v1 space has its own Nostr address (sync.ts space2)
    keys[c.code] ??= space(c.code);
    // media files first, sealed, to the storage you picked (blobs.ts); the relay carries only the data naming them
    const home = await blobHome(ask), bk = blobKey(keys[c.code].key);
    if (home) {
      const { stuck, big } = await putBlobs(home, bk, named(false), kept.get);
      if (stuck.length) log("", "sync", `${stuck.length} file(s) didn't reach ${home.name}. Trying again next sync`);
      if (big.length) log("", "sync", `${big.length} file(s) are over 25 MB and stay on this device`);
    }
    const s2 = space2(c.code), seen = `utopia:syncRev:${s2.id}@${c.relay}`; // per relay: moving to a new relay starts its count afresh
    const v2 = `utopia:syncV2:${s2.id}`; // per space: once a tagged blob is seen, an untagged one is a downgrade
    await crdtRound((store) => syncCrdt(io, s2, store, {
      get: () => read<number>(seen, 0), set: (n) => write(seen, Math.max(n, read<number>(seen, 0))), // highest revision seen: never accept lower
      tagged: () => read<boolean>(v2, false), tag: () => write(v2, true),
    }, undefined, legacy));
    if (home) write("utopia:blobs", await sweep(read<string[]>("utopia:blobs", []), (n) => home.remove(blobName(bk, n))));
    write("utopia:syncAt", Date.now());
    return true;
  },
  // --- your devices nearby (nearbyHere.ts): straight to each other over the local network, no relay ---
  /** Find my devices nearby: on by default on phones, off elsewhere until switched on. */
  nearbyOn: () => read<boolean>("utopia:nearby", Platform.OS !== "web"),
  setNearby: (on: boolean) => write("utopia:nearby", on),
  /** This device's id for its nearby devices: random, only ever sent sealed. */
  nearId: () => read<string>("utopia:nearId", "") || (write("utopia:nearId", bytesToHex(randomBytes(8))), read<string>("utopia:nearId", "")),
  nearSpace: () => { const c = library.syncConfig(); return c ? (keys[c.code] ??= space(c.code)) : null; },
  /** One round with another of your devices over the local network. Its own base per device, so the relay's base stays as it was. */
  async syncNear(io: Io, _peer: string): Promise<void> {
    const s = library.nearSpace();
    if (!library.syncConfig() || !s) return;
    await crdtRound((store) => syncCrdt(io, s, store));
    write("utopia:nearAt", Date.now());
    synced.forEach((f) => f());
  },
  /** This device's content for a device that connected to it, and what that device sent back (merged in, applied, kept). */
  nearWire: () => crdt.wire(crdtStore()),
  nearTake(theirs: unknown) {
    const s = crdtStore();
    crdt.take(s, theirs);
    crdtCommit(s);
    write("utopia:nearAt", Date.now());
    synced.forEach((f) => f());
  },
  /** Changes of this device that a sync overwrote (the newer change wins, the other stays listed 90 days; a locked app's value stays sealed). */
  conflicts: () => read<Conflict[]>("utopia:conflicts", []),
  lose(found: Conflict[]) {
    const had = new Set(library.conflicts().map((c) => `${c.app}\n${c.path}\n${c.at}`)), fresh = found.filter((c) => !had.has(`${c.app}\n${c.path}\n${c.at}`));
    for (const app of new Set(fresh.map((c) => c.app))) {
      const these = fresh.filter((c) => c.app === app), shut = these.some((c) => isSealed(c.other)); // a locked app's: where, never what
      const other = these.map((c) => (isSealed(c.other) ? c.path : typeof c.other === "string" ? c.other : JSON.stringify(c.other))).join(" · ");
      library.note({ app, title: `Sync kept the newer ${library.get(app)?.name ?? app} entry`, body: (shut ? `It's locked, so the other version stays sealed. Both changed: ${other}` : `See the other version: ${other}`).slice(0, 300) });
    }
    if (fresh.length) write("utopia:conflicts", [...fresh, ...library.conflicts()].filter((c) => Date.now() - c.at <= 90 * 864e5).slice(0, 20));
  },
  nearAt: () => read<number>("utopia:nearAt", 0),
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
  async share(id: string, relay: string, name = whoAmI()): Promise<LiveShare> {
    if (isLocked(id)) throw new Error("A locked app's data is sealed to this device: unlock it to share it");
    const c = { ...newShare(relay, id), name: name.trim() || whoAmI() };
    library.setShare(id, c);
    await library.syncShared(id);
    return c;
  },
  /** Joins from a share link; brings the app if this device hasn't got it. */
  async join(text: string, name = whoAmI()): Promise<LiveShare> {
    const c = { ...joinShare(text), name: name.trim() || whoAmI() };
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
    const was = library.sharedBase(id).members?.[who] ?? library.shareAsks(id)[who], key = was?.key, name = was?.name;
    if (!key) throw new Error("That device hasn't asked to join");
    await library.syncShared(id, false, { ...library.sharedBase(id).members, [who]: { role, key, ...(name && { name }) } });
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
    const ok: Listing[] = got.flat().flatMap((p) => { if (p?.url) return LISTING.safeParse(p).success ? [p] : []; try { return [parsePackage(p)]; } catch { return []; } });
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
    const got = parsePackage(parseText(await (await fetch(p.url)).text())); // JSON or YAML
    // rev() trusts a stored rev, so hash the file without it: a swapped file can't just claim the listed rev
    const { rev: _, ...meta } = got.utopia, signer = verify(got as Signed);
    if (got.utopia.id !== p.utopia.id || (p.utopia.rev && rev({ ...got, utopia: meta as UtopiaMeta }) !== p.utopia.rev)) throw new Error("This download doesn't match its listing");
    if (p.by && !(signer && (follows(p.by, signer) || follows(signer, p.by)))) throw new Error("This download doesn't match its listing"); // a signed index's apps are its signer's
    return got;
  },
};

/** An app in Discover: a full package, or an index entry whose `url` holds it; `by` is the key that signed its index. */
export type Listing = UtopiaPackage & { url?: string; by?: string };
/** A listing that points at its file (`url`) is shown before that file is checked: its card fields must at least be what they claim. */
export const LISTING = z.looseObject({
  url: z.string().url(), name: z.string().min(1).max(200), description: z.string().max(4000).optional(),
  utopia: z.looseObject({ id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/), icon: z.string().max(32).optional(), color: z.string().max(32).optional(), category: z.string().max(40).optional(), permissions: z.array(z.string()).optional() }),
});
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
  return sharedOf(parseText(h.startsWith("z") ? strFromU8(inflateCapped(unb64(h.slice(1)))) : new TextDecoder().decode(unb64(h))) as never); // a double-clicked .utopia.yaml arrives the same way as a .utopia.json
};
/** What someone pastes: a share link, the address of an app file (`.utopia.json`, `.utopia.yaml`) or the text of one, as JSON or YAML. */
export async function fromAny(text: string): Promise<Shared> {
  const t = text.trim();
  if (/^https?:\/\//i.test(t) && !t.includes("/open#")) {
    const r = await fetch(t);
    if (!r.ok) throw new Error(`That address said ${r.status}`);
    return sharedOf(parseText((await r.text()).slice(0, 4_000_000)) as never);
  }
  return /^[{[]|\n/.test(t) ? sharedOf(parseText(t) as never) : fromLink(t);
}
const sharedOf = (v: { pkg?: unknown; data?: JsonObject } & Record<string, unknown>): Shared => {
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
  if (data && how.data === "add") library.save(id, crdt.union(library.data(id) ?? {}, data) as JsonObject);
  if (data && how.data === "replace") library.save(id, data);
  return id;
};


export * from "../../packages/native/device";
