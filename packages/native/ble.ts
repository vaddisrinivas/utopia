// Bluetooth LE (natives bleScan, bleConnect, bleRead, bleWrite, bleSubscribe, bleDisconnect): react-native-ble-plx on phones, Web Bluetooth in Chrome and Edge.
// An app only reaches the devices it connected itself. Notifications from bleSubscribe are published as the app's own event (channel.ts), e.g. `<app>.ble`.
// Imports nothing heavy (no react-native): package.ts loads this through catalog.ts only to learn the permission, in node scripts too; the rest loads when a native runs.
import { bytesOf, heard } from "./bytes";
import { b64, unb64 } from "@utopia/blocks/base64";
import { desktopBle, desktop } from "@utopia/sync/desktop";
import { defineNative, type Call } from "./registry";

type Found = { id: string; name: string | null; rssi?: number | null };
/** What the app talks to: one connected device. */
type Link = { name: string; read(s: string, c: string): Promise<Uint8Array>; write(s: string, c: string, b: Uint8Array, reply: boolean): Promise<void>; watch(s: string, c: string, f: (b: Uint8Array) => void): Promise<() => void>; close(): Promise<void> };
// the slice of react-native-ble-plx used (its types aren't installed for node tests)
type Char = { value: string | null };
type Dev = {
  id: string; name: string | null; isConnected(): Promise<boolean>; cancelConnection(): Promise<unknown>; discoverAllServicesAndCharacteristics(): Promise<Dev>;
  readCharacteristicForService(s: string, c: string): Promise<Char>;
  writeCharacteristicWithResponseForService(s: string, c: string, v: string): Promise<unknown>;
  writeCharacteristicWithoutResponseForService(s: string, c: string, v: string): Promise<unknown>;
  monitorCharacteristicForService(s: string, c: string, f: (e: Error | null, ch: Char | null) => void): { remove(): void };
};
type Manager = { state(): Promise<string>; startDeviceScan(s: string[] | null, o: null, f: (e: Error | null, d: (Dev & { rssi: number | null }) | null) => void): void; stopDeviceScan(): void; connectToDevice(id: string): Promise<Dev> };
type Plx = { BleManager: new () => Manager };
type WebChar = { readValue(): Promise<DataView>; writeValueWithResponse(b: BufferSource): Promise<void>; writeValueWithoutResponse(b: BufferSource): Promise<void>; startNotifications(): Promise<unknown>; stopNotifications(): Promise<unknown>; value?: DataView; addEventListener(e: string, f: () => void): void; removeEventListener(e: string, f: () => void): void };
type WebDev = { id: string; name?: string; gatt: { connect(): Promise<{ getPrimaryService(s: string): Promise<{ getCharacteristic(c: string): Promise<WebChar> }>; disconnect(): void }> } };
type WebBluetooth = { requestDevice(o: unknown): Promise<WebDev> };

/** Where the phone library comes from (a test swaps it). */
export const driver = { plx: () => require("react-native-ble-plx") as Plx };
const webBle = () => (globalThis.navigator as unknown as { bluetooth?: WebBluetooth } | undefined)?.bluetooth;
const links = new Map<string, Link>(), watching = new Map<string, () => void>(), seen = new Map<string, WebDev>();
const key = (app: string, id: string) => `${app}\n${id}`;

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
  if ((await manager.state()) !== "PoweredOn") throw new Error("Turn Bluetooth on, then try again");
  return manager;
}

const flat = (d: Dev, name = d.name ?? ""): Link => ({
  name,
  read: async (s, c) => unb64((await d.readCharacteristicForService(s, c)).value ?? ""),
  write: async (s, c, b, reply) => void (await (reply ? d.writeCharacteristicWithResponseForService : d.writeCharacteristicWithoutResponseForService).call(d, s, c, b64(b))),
  watch: async (s, c, f) => {
    const sub = d.monitorCharacteristicForService(s, c, (e, ch) => !e && ch?.value && f(unb64(ch.value)));
    return () => sub.remove();
  },
  close: async () => void (await d.cancelConnection()),
});
const webLink = async (d: WebDev): Promise<Link> => {
  const g = await d.gatt.connect(), ch = async (s: string, c: string) => (await g.getPrimaryService(s)).getCharacteristic(c);
  const bytes = (v: DataView) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return {
    name: d.name ?? "",
    read: async (s, c) => bytes(await (await ch(s, c)).readValue()),
    write: async (s, c, b, reply) => void (await (reply ? (await ch(s, c)).writeValueWithResponse(b as BufferSource) : (await ch(s, c)).writeValueWithoutResponse(b as BufferSource))),
    watch: async (s, c, f) => {
      const x = await ch(s, c), on = () => x.value && f(bytes(x.value));
      x.addEventListener("characteristicvaluechanged", on);
      await x.startNotifications();
      return () => (x.removeEventListener("characteristicvaluechanged", on), void x.stopNotifications().catch(() => undefined));
    },
    close: async () => g.disconnect(),
  };
};
const linkOf = (app: string, id: string) => links.get(key(app, id)) ?? (() => { throw new Error("Not connected: use bleConnect first"); })();

defineNative("bleScan", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const services = (Array.isArray(a.services) ? a.services : []).map(uuid);
  if (await browser()) { // the browser's own chooser: one device the person picks, and only the services listed here can be used afterwards
    const d = await webBle()!.requestDevice({ ...(services.length || a.name ? { filters: [{ ...(services.length ? { services } : {}), ...(a.name ? { name: String(a.name) } : {}) }] } : { acceptAllDevices: true }), optionalServices: services });
    seen.set(key(app, d.id), d);
    return [{ id: d.id, name: d.name ?? null }];
  }
  const m = await phone(), found = new Map<string, Found>(), ms = Math.min(30, Math.max(1, Number(a.seconds) || 5)) * 1000;
  await new Promise<void>((done, fail) => {
    m.startDeviceScan(services.length ? services : null, null, (e, d) => (e ? (m.stopDeviceScan(), fail(e)) : d && found.set(d.id, { id: d.id, name: d.name, rssi: d.rssi })));
    setTimeout(() => (m.stopDeviceScan(), done()), ms);
  });
  return [...found.values()].sort((x, y) => (y.rssi ?? -999) - (x.rssi ?? -999));
} });

defineNative("bleConnect", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const { id } = where(a), k = key(app, id);
  await links.get(k)?.close().catch(() => undefined);
  if (await browser()) {
    const d = seen.get(k);
    if (!d) throw new Error("Scan first: bleScan finds the device");
    links.set(k, await webLink(d));
  } else {
    const d = await (await phone()).connectToDevice(id);
    links.set(k, flat(await d.discoverAllServicesAndCharacteristics()));
  }
  return { id, name: links.get(k)!.name };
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
  watching.get(k)?.();
  watching.delete(k);
  if (a.off) return false;
  const { open } = await import("@utopia/sync/channel");
  watching.set(k, await linkOf(app, id).watch(s, c, (b) => open(app).publish(event, { id, service: s, characteristic: c, ...heard(b) })));
  return true;
} });

defineNative("bleDisconnect", { permission: "bluetooth", available: unavailable, run: async ({ a, app }: Call) => {
  const { id } = where(a), k = key(app, id);
  for (const [w, stop] of watching) if (w.startsWith(`${k}\n`)) (stop(), watching.delete(w));
  await links.get(k)?.close().catch(() => undefined);
  return links.delete(k);
} });
