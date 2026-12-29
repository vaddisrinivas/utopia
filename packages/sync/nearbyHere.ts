// Your devices nearby on this device (docs/guide/storage.md): the radios (modules/utopia-nearby on phones, the Mac app's
// "nearby" op) driven by nearby.ts. A tag that's yours → sync with that device over the local network (the one with the
// larger tag connects), or by Bluetooth alone → a relay sync. A device waiting to pair is offered the code only while
// "Add a device" is open here, and its number is typed in.
// The web has no radios: it keeps the relay.
import { load } from "@utopia/util/loadPort";
import * as Device from "expo-device";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Alert, AppState, PermissionsAndroid, Platform } from "react-native";
import { tell } from "@utopia/util/changes";
import { library } from "@utopia/util/libraryPort";
import { t as word, UserError } from "@utopia/util/say";
import { since } from "@utopia/util/time";
import { desktop } from "./desktop";
import { acceptPair, HUMAN, isMine, lanIo, lines, offerPair, serve, splitAddr, tagOf, WINDOW, type Ask, type Chan } from "./nearby";

/** `addr`: the peer's address (host:port) when the radio knows it: remembered for the "peers" route, which dials it later (a radio that can't dial one answers null: the next route runs). */
type Ev = { kind: "peer" | "lost" | "conn" | "line" | "closed" | "error" | "addr"; id?: string; addr?: string; via?: "lan" | "ble"; tag?: string; pair?: string; conn?: string; line?: string; message?: string };
type Radio = { start(tag: string | null, pair: string | null, ble: boolean): Promise<unknown>; stop(): Promise<unknown>; connect(id: string): Promise<string | null>; dial(host: string, port: number): Promise<string | null>; send(conn: string, line: string): void; close(conn: string): void; on(f: (e: Ev) => void): () => void };
type Native = { start(tag: string | null, pair: string | null, ble: boolean): void; stop(): void; connect(id: string): string | null; dial(host: string, port: number): string | null; send(c: string, l: string): void; close(c: string): void; addListener(n: "nearby", f: (e: Ev) => void): { remove(): void } };

/** This device's radios, or null (a browser). */
export async function radio(): Promise<Radio | null> {
  const n = requireOptionalNativeModule<Native>("UtopiaNearby");
  if (n) return { start: async (t, p, b) => n.start(t, p, b), stop: async () => n.stop(), connect: async (id) => n.connect(id), dial: async (h, p) => n.dial(h, p), send: n.send, close: n.close, on: (f) => { const s = n.addListener("nearby", f); return () => s.remove(); } };
  const m = await desktop();
  if (!m?.has("nearby")) return null;
  const call = <T,>(a: object) => m.call<T>("nearby", a);
  return {
    start: (tag, pair, ble) => call({ do: "start", tag, pair, ble }), stop: () => call({ do: "stop" }), connect: (id) => call<string | null>({ do: "connect", id }), dial: (host, port) => call<string | null>({ do: "dial", host, port }),
    send: (conn, line) => void call({ do: "send", conn, line }), close: (conn) => void call({ do: "close", conn }),
    on: (f) => { const h = (e: Event) => f((e as CustomEvent<Ev>).detail); addEventListener("utopia-nearby", h); return () => removeEventListener("utopia-nearby", h); },
  };
}
/** Connections as Chans: lines in and out through the radio. */
function wire(r: Radio, more: (e: Ev) => void) {
  const chans = new Map<string, ReturnType<typeof lines>>(), addrs = new Map<string, string>(), ids = new Map<Chan, string>(); // addrs: where a connection we opened to a peer got to (Apple radios only learn it once connected)
  const chan = (conn: string) => { const ch = lines((l) => r.send(conn, l), () => { chans.delete(conn); ids.delete(ch); r.close(conn); }); chans.set(conn, ch); ids.set(ch, conn); return ch; };
  let done = false;
  const stop = r.on((e) => {
    if (e.kind === "line") chans.get(e.conn!)?.push(e.line!);
    else if (e.kind === "closed") {
      chans.get(e.conn!)?.end();
      chans.delete(e.conn!);
    }
    else if (e.kind === "addr") addrs.set(e.conn!, e.addr!);
    else if (e.kind === "conn" && chans.size >= 8) r.close(e.conn!); // a crowd waits its turn
    else more(e);
  });
  const off = () => { done = true; stop(); [...chans.values()].forEach((ch) => ch.close()); };
  const open = (c: string | null) => (!c ? null : done ? (r.close(c), null) : chan(c)); // stopped while it connected
  const connect = async (id: string) => open(await r.connect(id));
  const dial = async (host: string, port: number) => open(await r.dial(host, port));
  const addrOf = (ch: Chan | null) => addrs.get(ids.get(ch!)!);
  return { chan, connect, dial, addrOf, off, open: () => chans.size };
}
/** Attempts that may drop after this device showed its side of a number and before its person was asked, per window. */
const DROPS = 3;
/** The same channel, saying when a message of this kind goes out. */
const onSend = (ch: Chan, kind: string, f: () => void): Chan => ({ ...ch, send: (m) => { if (m.t === kind) f(); ch.send(m); } });
const name = () => Device.deviceName || Device.modelName || (Platform.OS === "web" ? "Mac" : "A device");
/** Asked on the new device: the number to type on the other one, and yes only on a tap once that device took it. */
const askHere: Ask = (who, number) => {
  const title = word("pair.title").replace("{number}", number), body = word("pair.body").replace("{name}", who).replace("{number}", number);
  if (Platform.OS === "web") return Promise.resolve(globalThis.confirm?.(`${title}\n\n${body}`) === true);
  return new Promise((ok) => Alert.alert(title, body, [{ text: word("pair.notNow"), style: "cancel", onPress: () => ok(false) }, { text: word("pair.matched"), onPress: () => ok(true) }], { cancelable: false }));
};
/** Bluetooth on Android 12+ is asked for; without it only the local network is used. */
async function bluetooth() {
  if (Platform.OS !== "android") return Platform.OS === "ios";
  if (Number(Platform.Version) < 31) return true;
  const p = PermissionsAndroid.PERMISSIONS, got = await PermissionsAndroid.requestMultiple([p.BLUETOOTH_SCAN, p.BLUETOOTH_ADVERTISE, p.BLUETOOTH_CONNECT]).catch(() => ({}));
  return Object.values(got).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
}

let running: { stop(): void; offer?(): void } | null = null;
let generation = 0; // a stop (every start begins with one) makes a start still waiting give up
export const stopNearby = () => {
  generation++;
  library.setDials({});
  const was = running;
  running = null;
  was?.stop();
};

// --- "Add a device": the only time this device offers its sync code ---------------------------------------------------------
/** Why the window closed. */
export type Added = "paired" | "off" | "no" | "cancelled" | "late" | "failed" | "again";
type Win = { claim: string | null; answer?: (number: string | null) => void; ch?: Chan; busy: boolean; tried: Set<string>; dropped: number; end(r: Added): void };
let win: Win | null = null;
/** The open window: `claim` is the name the new device gives itself once its number is wanted. */
export const adding = () => win && { claim: win.claim };
/** Opens the window for about two minutes; ends on success, a wrong number, cancel or when nearby stops. */
export function addDevice(wait = HUMAN): Promise<Added> {
  win?.end("cancelled");
  const here = running;
  if (!here?.offer) return Promise.resolve("off");
  return new Promise((done) => {
    const mine: Win = (win = { claim: null, busy: false, tried: new Set(), dropped: 0, end: (r) => {
      if (win !== mine) return;
      win = null;
      clearTimeout(timer);
      mine.ch?.close();
      tell();
      done(r);
    } });
    const timer = setTimeout(() => mine.end("late"), wait);
    tell();
    here.offer!();
  });
}
/** The number the person typed, or null to close the window. */
export function answerAdding(number: string | null) {
  if (number === null) return win?.end("cancelled");
  const answer = win?.answer;
  if (!win || !answer) return;
  win.answer = undefined;
  win.claim = null;
  tell();
  answer(number);
}
/** What this device shares with yours nearby; null without sync, and while it may send nothing (a removal waits for an answer, ADR 0168). */
const shared = () => { try { return library.nearSpace(); } catch { return null; } };
/** Starts (or restarts, after the sync code or the switch changed) finding your devices nearby. False where it can't run. */
export async function startNearby(): Promise<boolean> {
  stopNearby();
  const gen = generation;
  const s = shared(), c = library.syncConfig();
  if (!library.nearbyOn() || !s || !c) return false;
  const r = await radio();
  if (!r || gen !== generation) return false;
  const ble = await bluetooth();
  if (gen !== generation) return false;
  const me = library.nearId(), last = new Map<string, number>(), waiting = new Set<string>(); // waiting: new devices heard, offered only while a window is open
  let tag = "", relayAt = 0, errorAt = 0;
  const seen = new Map<string, { at: number; addr?: string; via?: string }>(); // your devices heard lately, for the "nearby" route
  const current = () => (gen === generation && library.syncConfig()?.code === c.code ? c : null); // nothing uses the key once it's off
  const moved = () => { // the content key moved under the same code (a device was removed), or this device has stopped: the old one serves nobody
    const now = shared();
    if (now && now.id !== s.id) void startNearby();
    return now?.id !== s.id;
  };
  const meet = async (ch: Chan | null, addr?: string) => { // one sync round over a connection; the address it answered at is kept
    if (!ch || !current() || moved()) return ch?.close(), false;
    try {
      const { io, peer } = await lanIo(ch, s, me);
      if (addr ??= addrOf(ch)) library.peers.remember(peer, addr);
      if (!current()) return false;
      await library.syncNear(io, peer);
      return true;
    } finally { ch.close(); }
  };
  const offer = async () => { // one new device at a time; one that fails before its number is wanted leaves the next its turn
    const w = win;
    if (!w || w.busy) return;
    w.busy = true;
    for (const id of waiting) {
      if (win !== w) return;
      if (w.tried.has(id)) continue;
      w.tried.add(id);
      let asked = false, revealed = false;
      try {
        const ch = await connect(id);
        if (!ch) continue;
        if (win !== w) return ch.close();
        w.ch = ch;
        const ok = await offerPair(onSend(ch, "reveal", () => (revealed = true)), name(), current, (claim) => new Promise((answer) => { asked = true; w.claim = claim; w.answer = answer; tell(); }));
        return w.end(ok ? "paired" : "no");
      } catch { // error-ok: the screen words each outcome by its code; a link dropped before the ask is retried
        if (asked) return w.end("failed");
        if (revealed && ++w.dropped >= DROPS) return w.end("again");
      } finally { w.ch?.close(); }
    }
    w.busy = false;
  };
  const { chan, connect, dial, addrOf, off, open: openCount } = wire(r, (e) => {
    if (!current()) return void (e.kind === "conn" && r.close(e.conn!));
    if (e.kind === "error") return void (since(errorAt, Date.now()) > 60_000 && ((errorAt = Date.now()), again())); // the system stopped a radio
    if (e.kind === "lost") return void (waiting.delete(e.id!), seen.delete(e.id!), last.delete(e.id!)); // back again is a new meeting
    if (e.kind === "conn") {
      if (moved()) return void r.close(e.conn!);
      const live = <T,>(f: () => T) => { if (!current() || moved()) throw new Error("Sync changed"); return f(); }; // error-ok: internal; the serve below drops the peer and shows nothing
      const ch = chan(e.conn!);
      return void serve(ch, s, { me, wire: () => live(() => library.nearWire()), take: (t, p) => live(() => (e.addr && library.peers.remember(p, e.addr), library.nearTake(t, true))) })
        .catch(() => undefined).finally(() => ch.close()); // a peer that fails or goes quiet is dropped
    }
    if (e.kind !== "peer" || !e.id) return;
    if (e.pair) {
      if (e.via !== "lan") return;
      waiting.add(e.id);
      if (waiting.size > 32) waiting.delete(waiting.values().next().value!); // a crowd of names stays bounded
      return void offer();
    }
    if (!isMine(s.key, e.tag, undefined, e.via === "ble")) return;
    seen.set(e.id, { at: Date.now(), addr: e.addr, via: e.via });
    if (since(last.get(e.id) ?? 0, Date.now()) < 60_000) return;
    last.set(e.id, Date.now());
    if (e.via === "ble") { // Bluetooth alone: a nudge to sync through the relay, at most once a minute
      if (since(relayAt, Date.now()) < 60_000) return;
      relayAt = Date.now();
      void library.sync().catch(() => undefined);
    } else if (tag > e.tag!) void connect(e.id).then((ch) => meet(ch, e.addr)).catch(() => undefined);
  });
  library.setDials({
    near: async () => { // sync now with each of your devices heard in the last two minutes on this network
      let ok = false;
      for (const [id, p] of seen) if (p.via === "lan" && since(p.at, Date.now()) < 120_000) ok = (await meet(await connect(id).catch(() => null), p.addr).catch(() => false)) || ok;
      return ok;
    },
    peers: async (addrs) => { // a device's last known address (LAN or Tailscale): the radio dials host:port, or says no
      for (const a of addrs) {
        const hp = splitAddr(a);
        if (hp && (await meet(await dial(hp.host, hp.port).catch(() => null), a).catch(() => false))) return true;
      }
      return false;
    },
  });
  const announce = () => void r.start((tag = tagOf(s.key)), null, ble).catch(() => undefined); // a new tag and a new name every window
  const again = () => void (current() && !openCount() && announce()); // starting a radio again cuts its connections
  announce();
  const every = setInterval(again, WINDOW);
  const app = AppState?.addEventListener?.("change", (state) => state === "active" && again());
  running = { offer: () => void offer(), stop: () => (win?.end("cancelled"), clearInterval(every), app?.remove(), off(), void r.stop().catch(() => undefined)) };
  return true;
}

/**
 * This device has no code yet: it shows itself as waiting to pair, by name, for 2 minutes. When a person chose "Add a device"
 * on one of your devices and typed this one's number there, the code arrives and sync turns on. Resolves whether it did.
 */
export async function pairNearby(ask: Ask = askHere, wait = HUMAN): Promise<boolean> {
  const r = await radio();
  if (!r) throw new Error("Pairing nearby needs the phone or Mac app, on the same Wi-Fi as your other device");
  stopNearby();
  return new Promise<boolean>((done, fail) => {
    let busy = false, over = false, asked = false, dropped = 0;
    const end = (ok: boolean, error?: Error) => {
      if (over) return;
      over = true;
      clearTimeout(t);
      if (running === here) running = null;
      w.off();
      void r.stop().catch(() => undefined);
      if (error) fail(error);
      else done(ok);
    };
    const here = { stop: () => end(false) };
    running = here;
    let t = setTimeout(() => end(false), wait);
    const once: Ask = (who, number) => { // the person gets their full time from the first time they are asked
      if (!asked) { clearTimeout(t); t = setTimeout(() => end(false), wait); }
      asked = true;
      return ask(who, number);
    };
    const w = wire(r, (e) => {
      if (e.kind !== "conn") return;
      if (busy || over) return r.close(e.conn!); // one prompt at a time
      busy = true;
      const ch = w.chan(e.conn!);
      let keyed = false, shown = false;
      acceptPair(onSend(ch, "pk", () => (keyed = true)), name(), (who, number) => ((shown = true), once(who, number))).then(async (got) => {
        if (over) return;
        const took = got && (await (await load("startOver")).comeOver(got).catch((e: Error) => e)); // with a device list here, a copy first (ADR 0168)
        if (took !== true) return end(false, took || undefined); // the person said no: that takes a fresh attempt
        end(true);
        void library.sync().catch(() => undefined).finally(() => void startNearby());
      }).catch(() => {
        if (keyed && !shown && ++dropped >= DROPS) return end(false, new UserError(word("pair.again")));
        busy = false;
      }).finally(() => ch.close());
    });
    r.start(null, name(), false).catch(() => end(false));
  });
}
