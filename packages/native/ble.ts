// Bluetooth LE (natives bleScan, bleConnect, bleRead, bleWrite, bleSubscribe, bleDisconnect): react-native-ble-plx on phones, Web Bluetooth in Chrome and Edge.
// An app only reaches the devices it connected itself. Notifications from bleSubscribe are published as the app's own event (channel.ts), e.g. `<app>.ble`.
// Imports nothing heavy (no react-native): package.ts loads this through catalog.ts only to learn the permission, in node scripts too; the rest loads when a native runs.
import { bytesOf, heard } from "./bytes";
import { b64, unb64 } from "@utopia/util/bytes";
import { desktopBle, desktop } from "@utopia/sync/desktop";
import { hold } from "@utopia/util/held";
import { defineNative, type Call } from "./registry";
import { UserError } from "@utopia/util/say";
import { log } from "@utopia/net/log";

type Found = { id: string; name: string | null; rssi?: number | null };
/** What the app talks to: one connected device. */
type Link = { name: string; lost?(f: () => void): void; read(s: string, c: string): Promise<Uint8Array>; write(s: string, c: string, b: Uint8Array, reply: boolean): Promise<void>; watch(s: string, c: string, f: (b: Uint8Array) => void, fail: (e: Error) => void): Promise<() => void>; close(): Promise<void> };
// the slice of react-native-ble-plx used (its types aren't installed for node tests)
type Char = { value: string | null };
type Dev = {
  id: string; name: string | null; isConnected(): Promise<boolean>; cancelConnection(): Promise<unknown>; discoverAllServicesAndCharacteristics(): Promise<Dev>;
  readCharacteristicForService(s: string, c: string): Promise<Char>;
  writeCharacteristicWithResponseForService(s: string, c: string, v: string): Promise<unknown>;
  writeCharacteristicWithoutResponseForService(s: string, c: string, v: string): Promise<unknown>;
  onDisconnected?(f: () => void): unknown; requestMTU?(bytes: number): Promise<Dev>; mtu?: number;
  monitorCharacteristicForService(s: string, c: string, f: (e: Error | null, ch: Char | null) => void): { remove(): void };
};
type Manager = { state(): Promise<string>; startDeviceScan(s: string[] | null, o: null, f: (e: Error | null, d: (Dev & { rssi: number | null }) | null) => void): void; stopDeviceScan(): void; connectToDevice(id: string, o: { timeout: number }): Promise<Dev>; cancelDeviceConnection?(id: string): Promise<unknown> };
type Plx = { BleManager: new () => Manager };
type WebChar = { readValue(): Promise<DataView>; writeValueWithResponse(b: BufferSource): Promise<void>; writeValueWithoutResponse(b: BufferSource): Promise<void>; startNotifications(): Promise<unknown>; stopNotifications(): Promise<unknown>; value?: DataView; addEventListener(e: string, f: () => void): void; removeEventListener(e: string, f: () => void): void };
type WebDev = { id: string; name?: string; addEventListener?(e: string, f: () => void): void; gatt: { connect(): Promise<{ getPrimaryService(s: string): Promise<{ getCharacteristic(c: string): Promise<WebChar> }>; disconnect(): void }> } };
type WebBluetooth = { requestDevice(o: unknown): Promise<WebDev> };

/** Where the phone library comes from (a test swaps it). */
export const driver = { plx: () => require("react-native-ble-plx") as Plx };
const webBle = () => (globalThis.navigator as unknown as { bluetooth?: WebBluetooth } | undefined)?.bluetooth;
const seen = new Map<string, WebDev>();
const key = (app: string, id: string) => `${app}\n${id}`;
/** One link per device, used by every app that connected it; it closes when the last one lets go. */
type Shared = { users: Map<string, () => void>; ready: Promise<Link>; link?: Link };
const shared = new Map<string, Shared>();
/** A subscription: `stop` resolves to how to end it (kept before it has started, so there is only one). */
type Watch = { app: string; id: string; event: string; stop: Promise<() => void> };
const watching = new Map<string, Watch>();
const publish = async (app: string, event: string, body: object) => (await import("@utopia/sync/channel")).open(app).publish(event, body);
const note = (what: string, e: unknown) => log("bluetooth", "action", `${what} failed, ${e instanceof Error ? e.message : String(e)}`);
const unwatch = (k: string) => {
  const w = watching.get(k);
  watching.delete(k);
  void w?.stop.then((stop) => stop()).catch((e) => note("unsubscribe", e));
};
const unwatchAll = (app: string, id: string) => { for (const [k, w] of watching) if (w.app === app && w.id === id) unwatch(k); };
const close = (l: Link) => l.close().catch((e) => note("disconnect", e)); // the device may be gone already
/** `app` lets go of device `id`: whether it held it. */
async function leave(app: string, id: string) {
  unwatchAll(app, id);
  const x = shared.get(id), drop = x?.users.get(app);
  if (!x || !drop) return false;
  drop();
  x.users.delete(app);
  if (x.users.size) return true;
  shared.delete(id);
  if (x.link) await close(x.link);
  else await manager?.cancelDeviceConnection?.(id); // still connecting
  return true;
}
/** The device dropped the link by itself: each app using it hears {id, disconnected} on the events it subscribed (else "ble"). */
function dropped(id: string, x: Shared) {
  if (shared.get(id) !== x) return;
  shared.delete(id);
  for (const [app, drop] of x.users) {
    const events = new Set([...watching.values()].filter((w) => w.app === app && w.id === id).map((w) => w.event));
    drop();
    unwatchAll(app, id);
    for (const event of events.size ? events : ["ble"]) void publish(app, event, { id, disconnected: true });
  }
}

const os = async () => (await import("react-native")).Platform.OS;
/** The Mac app's bridge, when it has Bluetooth: the page then scans and connects like a phone, not through the browser's chooser. */
const viaMac = async () => { const m = await desktop(); return m?.has("ble") ? m : null; };
const browser = async () => (await os()) === "web" && !(await viaMac());
const unavailable = async () => ((await browser()) ? (webBle() ? null : "Bluetooth isn't available here: use Chrome or Edge, or the Utopia phone app") : null);
/** "180d" → the full 128-bit id the phone library wants; longer ids pass through. */
export const uuid = (s: unknown) => (/^[\da-f]{4}$/i.test(String(s)) ? `0000${String(s).toLowerCase()}-0000-1000-8000-00805f9b34fb` : String(s ?? "").toLowerCase());
const where = (a: Record<string, unknown>) => ({ id: String(a.id ?? ""), s: uuid(a.service), c: uuid(a.characteristic) });

let manager: Manager | undefined;
async function phone() {
  const m = await viaMac();
  manager ??= m ? (desktopBle(m) as unknown as Manager) : new (driver.plx().BleManager)();
  const { PermissionsAndroid: P, Platform } = await import("react-native");
  if (Platform.OS === "android") { // 12+ asks to find and connect; older versions call it a location permission
    const want = Number(Platform.Version) >= 31 ? [P.PERMISSIONS.BLUETOOTH_SCAN, P.PERMISSIONS.BLUETOOTH_CONNECT] : [P.PERMISSIONS.ACCESS_FINE_LOCATION];
    if (!Object.values(await P.requestMultiple(want)).every((r) => r === "granted")) throw new Error("Bluetooth is turned off for Utopia in Settings");
  }
  let state = await manager.state();
  for (let i = 0; i < 30 && (state === "Unknown" || state === "Resetting"); i++) state = (await new Promise((r) => setTimeout(r, 100)), await manager.state()); // iPhone says Unknown for a moment after the first use
  if (state === "Unauthorized") throw new UserError("Bluetooth is turned off for Utopia in Settings");
  if (state !== "PoweredOn") throw new UserError("Turn Bluetooth on, then try again");
  return manager;
}

/** Without a reply nothing splits a write that is longer than a packet: the rest of it is dropped. In pieces, in order. (With a reply the system does this itself.) */
async function pieces(b: Uint8Array, size: number, send: (x: Uint8Array) => Promise<unknown>) {
  for (let i = 0; i === 0 || i < b.length; i += size) await send(b.subarray(i, i + size));
}
const HEAD = 3, SMALLEST = 23; // of each packet, 3 bytes are its header; 23 is what every device takes
const flat = (d: Dev, name = d.name ?? "", mtu = d.mtu ?? SMALLEST): Link => ({
  name,
  read: async (s, c) => unb64((await d.readCharacteristicForService(s, c)).value ?? ""),
  write: async (s, c, b, reply) => void (reply ? await d.writeCharacteristicWithResponseForService(s, c, b64(b)) : await pieces(b, mtu - HEAD, (x) => d.writeCharacteristicWithoutResponseForService(s, c, b64(x)))),
  watch: async (s, c, f, fail) => {
    const sub = d.monitorCharacteristicForService(s, c, (e, ch) => (e ? fail(e) : ch?.value && f(unb64(ch.value))));
    return () => sub.remove();
  },
  lost: (f) => void d.onDisconnected?.(f),
  close: async () => void (await d.cancelConnection()),
});
const webLink = async (d: WebDev): Promise<Link> => {
  const g = await d.gatt.connect(), ch = async (s: string, c: string) => (await g.getPrimaryService(s)).getCharacteristic(c);
  const bytes = (v: DataView) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return {
    name: d.name ?? "",
    read: async (s, c) => bytes(await (await ch(s, c)).readValue()),
    write: async (s, c, b, reply) => { const x = await ch(s, c); await (reply ? x.writeValueWithResponse(b as BufferSource) : pieces(b, SMALLEST - HEAD, (p) => x.writeValueWithoutResponse(p as BufferSource))); }, // a browser does not say how long a packet may be
    watch: async (s, c, f) => {
      const x = await ch(s, c), on = () => x.value && f(bytes(x.value));
      x.addEventListener("characteristicvaluechanged", on);
      await x.startNotifications();
      return () => (x.removeEventListener("characteristicvaluechanged", on), void x.stopNotifications().catch(() => undefined));
    },
    close: async () => g.disconnect(),
    lost: (f) => d.addEventListener?.("gattserverdisconnected", f),
  };
};
const linkOf = (app: string, id: string) => {
  const x = shared.get(id);
  if (!x?.link || !x.users.has(app)) throw new Error("Not connected: use bleConnect first");
  return x.link;
};

/** One scan at a time, shared by whoever asks while it runs with the same services; it ends at the latest time asked for. */
type Scan = { of: string; until: number; found: Map<string, Found>; users: Set<string>; result: Promise<Found[]>; end(e?: Error): void };
let scan: Scan | undefined;
async function scanFor(app: string, services: string[], ms: number): Promise<Found[]> {
  const m = await phone(), of = services.join();
  while (scan && scan.of !== of) await scan.result.catch(() => undefined); // its callers get that error
  let now = scan;
  if (!now) {
    let done!: (f: Found[]) => void, fail!: (e: Error) => void, timer: ReturnType<typeof setTimeout> | undefined;
    const result = new Promise<Found[]>((a, b) => ((done = a), (fail = b)));
    const n: Scan = (now = scan = { of, until: 0, found: new Map(), users: new Set(), result, end: (e) => {
      if (scan !== n) return;
      scan = undefined;
      clearTimeout(timer);
      m.stopDeviceScan();
      if (e) fail(e);
      else done([...n.found.values()].sort((x, y) => (y.rssi ?? -999) - (x.rssi ?? -999)));
    } });
    const tick = () => (Date.now() < n.until ? void (timer = setTimeout(tick, n.until - Date.now())) : n.end());
    queueMicrotask(tick);
    m.startDeviceScan(services.length ? services : null, null, (e, d) => (e ? n.end(e) : d && n.found.set(d.id, { id: d.id, name: d.name, rssi: d.rssi })));
  }
  now.until = Math.max(now.until, Date.now() + ms);
  now.users.add(app);
  const s = now, drop = hold(app, "ble:scan", "bluetooth", () => (s.users.delete(app), s.users.size || s.end()));
  return s.result.finally(drop);
}

defineNative("bleScan", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const services = (Array.isArray(a.services) ? a.services : []).map(uuid);
  if (await browser()) { // the browser's own chooser: one device the person picks, and only the services listed here can be used afterwards
    const d = await webBle()!.requestDevice({ ...(services.length || a.name ? { filters: [{ ...(services.length ? { services } : {}), ...(a.name ? { name: String(a.name) } : {}) }] } : { acceptAllDevices: true }), optionalServices: services });
    seen.set(key(app, d.id), d);
    return [{ id: d.id, name: d.name ?? null }];
  }
  return scanFor(app, services, Math.min(30, Math.max(1, Number(a.seconds) || 5)) * 1000);
} });

async function connect(app: string, id: string): Promise<Link> {
  if (await browser()) {
    const d = seen.get(key(app, id))!;
    let late: ReturnType<typeof setTimeout>;
    const link = webLink(d);
    return Promise.race([link, new Promise<never>((_, fail) => (late = setTimeout(() => (fail(new Error("The device didn't answer")), void link.then(close)), CONNECT)))]).finally(() => clearTimeout(late));
  }
  let d = await (await phone()).connectToDevice(id, { timeout: CONNECT });
  try {
    d = await d.discoverAllServicesAndCharacteristics();
  } catch (e) {
    await d.cancelConnection().catch((x) => note("disconnect", x)); // the discovery error is the one to report
    throw e;
  }
  if ((await os()) === "android") d = (await d.requestMTU?.(517).catch((e) => note("packet size", e))) || d; // the default fits 20 bytes; a device may refuse
  return flat(d);
}
const CONNECT = 15_000;

defineNative("bleConnect", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const { id } = where(a);
  if ((await browser()) && !seen.has(key(app, id))) throw new Error("Scan first: bleScan finds the device"); // another app's link is not this one's to join
  if (shared.get(id)?.users.has(app) && shared.get(id)!.users.size === 1) await leave(app, id); // asked again: start afresh
  let x = shared.get(id);
  if (!x) {
    const n: Shared = { users: new Map(), ready: connect(app, id) };
    shared.set(id, (x = n));
    n.ready.then((link) => {
      if (shared.get(id) !== n) return void close(link); // let go while connecting
      n.link = link;
      link.lost?.(() => dropped(id, n));
    }, () => void (shared.get(id) === n && (n.users.forEach((drop) => drop()), shared.delete(id))));
  }
  if (!x.users.has(app)) x.users.set(app, hold(app, `ble:${id}`, "bluetooth", () => leave(app, id)));
  const link = await x.ready;
  if (shared.get(id) !== x || !x.users.has(app)) throw new Error("Not connected: the connection was given up");
  return { id, name: link.name };
} });

defineNative("bleRead", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const { id, s, c } = where(a);
  return heard(await linkOf(app, id).read(s, c));
} });

defineNative("bleWrite", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const { id, s, c } = where(a);
  await linkOf(app, id).write(s, c, bytesOf(a), a.reply !== false);
  return true;
} });

/** Each notification reaches the app as its event `args.event` (default "ble"): {id, service, characteristic, hex, text}. */
defineNative("bleSubscribe", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const { id, s, c } = where(a), k = `${key(app, id)}\n${s}\n${c}`, event = String(a.event || "ble");
  unwatch(k);
  if (a.off) return false;
  const link = linkOf(app, id), w: Watch = { app, id, event, stop: undefined as never };
  watching.set(k, w);
  w.stop = import("@utopia/sync/channel").then(({ open }) => link.watch(s, c, (b) => open(app).publish(event, { id, service: s, characteristic: c, ...heard(b) }), (e) => {
    if (watching.get(k) !== w) return; // we ended it
    unwatch(k);
    void publish(app, event, { id, service: s, characteristic: c, error: e.message });
  }));
  await w.stop.catch((e) => { if (watching.get(k) === w) watching.delete(k); throw e; });
  return true;
} });

defineNative("bleDisconnect", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => leave(app, where(a).id) });
