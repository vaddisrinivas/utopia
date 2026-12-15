// Your devices nearby on this device (docs/guide/storage.md): the radios (modules/utopia-nearby on phones, the Mac app's
// "nearby" op) driven by nearby.ts. A tag that's yours → sync with that device over the local network (the one with the
// larger tag connects), or by Bluetooth alone → a relay sync. A device waiting to pair → "Pair <name>?" with the number.
// The web has no radios: it keeps the relay.
import * as Device from "expo-device";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Alert, PermissionsAndroid, Platform } from "react-native";
import { library } from "../device/device";
import { desktop } from "../../packages/native/desktop";
import { acceptPair, isMine, lanIo, lines, offerPair, serve, splitAddr, tagOf, WINDOW, type Ask, type Chan } from "./nearby";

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
  const chan = (conn: string) => { const ch = lines((l) => r.send(conn, l), () => r.close(conn), 30_000); chans.set(conn, ch); ids.set(ch, conn); return ch; };
  const off = r.on((e) => {
    if (e.kind === "line") chans.get(e.conn!)?.push(e.line!);
    else if (e.kind === "closed") {
      chans.get(e.conn!)?.end();
      chans.delete(e.conn!);
    }
    else if (e.kind === "addr") addrs.set(e.conn!, e.addr!);
    else more(e);
  });
  const open = (c: string | null) => (c ? chan(c) : null);
  const connect = async (id: string) => open(await r.connect(id));
  const dial = async (host: string, port: number) => open(await r.dial(host, port));
  const addrOf = (ch: Chan | null) => addrs.get(ids.get(ch!)!);
  return { chan, connect, dial, addrOf, off };
}
const name = () => Device.deviceName || Device.modelName || (Platform.OS === "web" ? "Mac" : "A device");
/** Asked on this device, never skipped: yes only on a tap. */
const askHere: Ask = (who, number) => {
  const title = `Pair ${who}?`, body = `Only if it shows ${number}. It gets your sync code, and with it everything you sync.`;
  if (Platform.OS === "web") return Promise.resolve(globalThis.confirm?.(`${title}\n\n${body}`) === true);
  return new Promise((ok) => Alert.alert(title, body, [{ text: "Not now", style: "cancel", onPress: () => ok(false) }, { text: "Pair", onPress: () => ok(true) }], { cancelable: true, onDismiss: () => ok(false) }));
};
/** Bluetooth on Android 12+ is asked for; without it only the local network is used. */
async function bluetooth() {
  if (Platform.OS !== "android") return Platform.OS === "ios";
  if (Number(Platform.Version) < 31) return true;
  const p = PermissionsAndroid.PERMISSIONS, got = await PermissionsAndroid.requestMultiple([p.BLUETOOTH_SCAN, p.BLUETOOTH_ADVERTISE, p.BLUETOOTH_CONNECT]).catch(() => ({}));
  return Object.values(got).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
}

let running: (() => void) | null = null;
export const stopNearby = () => {
  library.setDials({});
  running?.();
  running = null;
};
/** Starts (or restarts, after the sync code or the switch changed) finding your devices nearby. False where it can't run. */
export async function startNearby(): Promise<boolean> {
  stopNearby();
  const s = library.nearSpace(), c = library.syncConfig();
  if (!library.nearbyOn() || !s || !c) return false;
  const r = await radio();
  if (!r) return false;
  const ble = await bluetooth(), me = library.nearId(), last = new Map<string, number>(), asked = new Set<string>();
  let tag = "", relayAt = 0;
  const seen = new Map<string, { at: number; addr?: string; via?: string }>(); // your devices heard lately, for the "nearby" route
  const meet = async (ch: Chan | null, addr?: string) => { // one sync round over a connection; the address it answered at is kept
    if (!ch) return false;
    try {
      const { io, peer } = await lanIo(ch, s, me);
      if (addr ??= addrOf(ch)) library.peers.remember(peer, addr);
      await library.syncNear(io, peer);
      return true;
    } finally { ch.close(); }
  };
  const { chan, connect, dial, addrOf, off } = wire(r, (e) => {
    if (e.kind === "conn") return void serve(chan(e.conn!), s, { me, wire: () => library.nearWire(), take: (t, p) => (e.addr && library.peers.remember(p, e.addr), library.nearTake(t)) });
    if (e.kind !== "peer" || !e.id) return;
    if (e.pair && e.via === "lan" && !asked.has(e.id)) { // a new device waiting: ask here, once
      asked.add(e.id);
      return void connect(e.id).then((ch) => ch && offerPair(ch, name(), c, askHere).then(() => ch.recv()).catch(() => undefined).finally(() => ch.close())).catch(() => undefined); // the new device hangs up once it has the code
    }
    if (!isMine(s.key, e.tag)) return;
    seen.set(e.id, { at: Date.now(), addr: e.addr, via: e.via });
    if (Date.now() - (last.get(e.id) ?? 0) < 60_000) return;
    last.set(e.id, Date.now());
    if (e.via === "ble") { // Bluetooth alone: a nudge to sync through the relay, at most once a minute
      if (Date.now() - relayAt < 60_000) return;
      relayAt = Date.now();
      void library.sync().catch(() => undefined);
    } else if (tag > e.tag!) void connect(e.id).then((ch) => meet(ch, e.addr)).catch(() => undefined);
  });
  library.setDials({
    near: async () => { // sync now with each of your devices heard in the last two minutes on this network
      let ok = false;
      for (const [id, p] of seen) if (p.via === "lan" && Date.now() - p.at < 120_000) ok = (await meet(await connect(id).catch(() => null), p.addr).catch(() => false)) || ok;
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
  announce();
  const every = setInterval(announce, WINDOW);
  running = () => (clearInterval(every), off(), void r.stop().catch(() => undefined));
  return true;
}

/**
 * This device has no code yet: it shows itself as waiting to pair, by name, for 2 minutes. One of your devices nearby asks
 * "Pair <name>?"; when both people say yes to the same number, the code arrives and sync turns on. Resolves whether it did.
 */
export async function pairNearby(ask: Ask = askHere, wait = 120_000): Promise<boolean> {
  const r = await radio();
  if (!r) throw new Error("Pairing nearby needs the phone or Mac app, on the same Wi-Fi as your other device");
  stopNearby();
  return new Promise<boolean>((done) => {
    let busy = false;
    const end = (ok: boolean) => (clearTimeout(t), w.off(), void r.stop().catch(() => undefined), done(ok));
    const t = setTimeout(() => end(false), wait);
    const w = wire(r, (e) => {
      if (e.kind !== "conn" || busy) return;
      busy = true; // one at a time; a no lets the next try
      const ch = w.chan(e.conn!);
      acceptPair(ch, name(), ask).then((got) => {
        if (!got) return void (busy = false);
        library.setSync(got);
        end(true);
        void library.sync().catch(() => undefined).finally(() => void startNearby());
      }).catch(() => (busy = false)).finally(() => ch.close());
    });
    r.start(null, name(), false).catch(() => end(false));
  });
}
