// The native registry (packages/native/registry.ts) and the hardware natives: Bluetooth LE (web and phone backends, faked), USB serial and where they refuse.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NATIVE, PERMISSIONS, gate } from "@utopia/runtime/package";

const os = vi.hoisted(() => ({ OS: "web", Version: 34 }));
const sent = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: os, PermissionsAndroid: { PERMISSIONS: { BLUETOOTH_SCAN: "scan", BLUETOOTH_CONNECT: "connect", ACCESS_FINE_LOCATION: "fine" }, requestMultiple: async (l: string[]) => Object.fromEntries(l.map((p) => [p, "granted"])) } })) }));
vi.mock("@utopia/sync/channel", () => ({ open: () => ({ publish: sent.publish }) }));

const { natives } = await import("@utopia/native/registry");
const { driver, uuid } = await import("@utopia/native/ble");
const call = async (kind: string, a: Record<string, unknown> = {}, app = "gadget") => {
  const d = natives.get(kind)!, why = await d.available?.();
  if (why) throw new Error(why);
  return d.run!({ kind, args: a, a, text: "", web: os.OS === "web", app });
};
const bytes = (...n: number[]) => new DataView(Uint8Array.from(n).buffer);
const nav = (v: object) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: v });

describe("native registry", () => {
  it("NATIVE comes from it: every op has a permission the format knows, in order, and the old ops kept theirs", () => {
    expect(Object.keys(NATIVE).slice(0, 3)).toEqual(["share", "haptic", "clipboard"]);
    for (const [k, p] of Object.entries(NATIVE)) expect(p === null || (PERMISSIONS as readonly string[]).includes(p as string), k).toBe(true);
    expect(NATIVE).toMatchObject({ pdf: "share", health: "health", invite: null, bleScan: "bluetooth", bleWrite: "bluetooth", serialOpen: "serial", background: "background" });
  });
  it("the gate asks for the new permissions", () => {
    const meta = { v: 1 as const, id: "x", permissions: [] };
    expect(gate(meta, "bleRead", {})).toBe("needs a permission: bluetooth");
    expect(gate({ ...meta, permissions: ["bluetooth" as const] }, "bleRead", {})).toBeNull();
    expect(gate(meta, "serialWrite", {})).toBe("needs a permission: serial");
    expect(gate(meta, "nope", {})).toBe("Unknown native nope");
  });
});

describe("Bluetooth LE in a browser", () => {
  const notify = new Set<() => void>();
  const ch = { value: bytes(0, 72), readValue: async () => bytes(104, 105), writeValueWithResponse: vi.fn(), writeValueWithoutResponse: vi.fn(), startNotifications: vi.fn(), stopNotifications: vi.fn(async () => {}), addEventListener: (_: string, f: () => void) => notify.add(f), removeEventListener: (_: string, f: () => void) => notify.delete(f) };
  const dev = { id: "d1", name: "HR strap", gatt: { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => ch }), disconnect: vi.fn() }) } };
  const request = vi.fn(async (_: unknown) => dev);
  beforeEach(() => {
    os.OS = "web";
    vi.clearAllMocks();
    notify.clear();
    nav({ bluetooth: { requestDevice: request } });
  });

  it("scans with the browser's chooser, connects, reads, writes and hears notifications as the app's event", async () => {
    expect(await call("bleScan", { services: ["180d"] })).toEqual([{ id: "d1", name: "HR strap" }]);
    expect(request).toHaveBeenCalledWith({ filters: [{ services: [uuid("180d")] }], optionalServices: [uuid("180d")] });
    await expect(call("bleConnect", { id: "other" })).rejects.toThrow("Scan first");
    expect(await call("bleConnect", { id: "d1" })).toEqual({ id: "d1", name: "HR strap" });
    expect(await call("bleRead", { id: "d1", service: "180d", characteristic: "2a37" })).toEqual({ hex: "6869", text: "hi" });
    await call("bleWrite", { id: "d1", service: "180d", characteristic: "2a37", text: "ok", reply: false });
    expect(ch.writeValueWithoutResponse).toHaveBeenCalledWith(new TextEncoder().encode("ok"));
    await call("bleWrite", { id: "d1", service: "180d", characteristic: "2a37", hex: "0aff" });
    expect(ch.writeValueWithResponse).toHaveBeenCalledWith(Uint8Array.of(10, 255));
    await expect(call("bleWrite", { id: "d1", service: "180d", characteristic: "2a37", hex: "zz" })).rejects.toThrow("hex must be");
    await call("bleSubscribe", { id: "d1", service: "180d", characteristic: "2a37", event: "pulse" });
    notify.forEach((f) => f());
    expect(sent.publish).toHaveBeenCalledWith("pulse", { id: "d1", service: uuid("180d"), characteristic: uuid("2a37"), hex: "0048", text: "\u0000H" });
    expect(await call("bleDisconnect", { id: "d1" })).toBe(true);
    expect(notify.size).toBe(0);
    await expect(call("bleRead", { id: "d1", service: "180d", characteristic: "2a37" })).rejects.toThrow("Not connected");
  });

  it("an app reaches only the devices it connected itself", async () => {
    await call("bleScan", {});
    expect(request).toHaveBeenCalledWith({ acceptAllDevices: true, optionalServices: [] });
    await call("bleConnect", { id: "d1" }, "gadget");
    await expect(call("bleRead", { id: "d1", service: "180d", characteristic: "2a37" }, "spy")).rejects.toThrow("Not connected");
    await expect(call("bleConnect", { id: "d1" }, "spy")).rejects.toThrow("Scan first");
  });

  it("says plainly where it won't work", async () => {
    nav({});
    await expect(call("bleScan")).rejects.toThrow("Bluetooth isn't available here: use Chrome or Edge, or the Utopia phone app");
  });
});

describe("Bluetooth LE on a phone", () => {
  const sub = { remove: vi.fn() };
  let onChange: (e: Error | null, c: { value: string } | null) => void;
  const phoneDev = {
    id: "p1", name: "Lamp", rssi: -50, discoverAllServicesAndCharacteristics: async () => phoneDev, cancelConnection: vi.fn(),
    readCharacteristicForService: async () => ({ value: "aGk=" }), writeCharacteristicWithResponseForService: vi.fn(), writeCharacteristicWithoutResponseForService: vi.fn(),
    monitorCharacteristicForService: (_s: string, _c: string, f: typeof onChange) => ((onChange = f), sub),
  };
  const mgr = { state: async () => "PoweredOn", stopDeviceScan: vi.fn(), connectToDevice: async () => phoneDev, startDeviceScan: vi.fn((_s: unknown, _o: unknown, f: (e: Error | null, d: unknown) => void) => { f(null, { ...phoneDev, id: "far", name: null, rssi: -90 }); f(null, phoneDev); }) };
  beforeEach(() => {
    os.OS = "ios";
    vi.clearAllMocks();
    nav({});
    driver.plx = () => ({ BleManager: class { constructor() { return mgr; } } }) as never;
  });

  it("scans (strongest first), connects, reads, writes and subscribes through react-native-ble-plx", async () => {
    vi.useFakeTimers();
    const found = call("bleScan", { seconds: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect((await found as { id: string }[]).map((d) => d.id)).toEqual(["p1", "far"]);
    vi.useRealTimers();
    expect(mgr.stopDeviceScan).toHaveBeenCalled();
    expect(await call("bleConnect", { id: "p1" })).toEqual({ id: "p1", name: "Lamp" });
    expect(await call("bleRead", { id: "p1", service: "ff01", characteristic: "ff02" })).toEqual({ hex: "6869", text: "hi" });
    await call("bleWrite", { id: "p1", service: "ff01", characteristic: "ff02", hex: "0102" });
    expect(phoneDev.writeCharacteristicWithResponseForService).toHaveBeenCalledWith(uuid("ff01"), uuid("ff02"), "AQI=");
    await call("bleSubscribe", { id: "p1", service: "ff01", characteristic: "ff02" });
    onChange(null, { value: "AQI=" });
    expect(sent.publish).toHaveBeenCalledWith("ble", expect.objectContaining({ id: "p1", hex: "0102" }));
    await call("bleDisconnect", { id: "p1" });
    expect(sub.remove).toHaveBeenCalled();
    expect(phoneDev.cancelConnection).toHaveBeenCalled();
  });

  it("asks you to turn Bluetooth on", async () => {
    mgr.state = async () => "PoweredOff";
    await expect(call("bleScan")).rejects.toThrow("Turn Bluetooth on");
  });
});

describe("USB serial", () => {
  beforeEach(() => void nav({}));
  it("is plainly unavailable on phones and in browsers without it", async () => {
    os.OS = "ios";
    await expect(call("serialOpen")).rejects.toThrow("USB serial isn't available on iPhone or iPad");
    os.OS = "android";
    await expect(call("serialOpen")).rejects.toThrow("USB serial isn't available on Android yet");
    os.OS = "web";
    await expect(call("serialWrite", { text: "x" })).rejects.toThrow("use Chrome or Edge");
  });

  it("opens a port in Chrome, sends, and collects what comes back", async () => {
    os.OS = "web";
    const chunks = [new TextEncoder().encode("ok"), new TextEncoder().encode("!")], written: Uint8Array[] = [];
    const port = {
      open: vi.fn(), close: vi.fn(),
      readable: new ReadableStream<Uint8Array>({ start: (c) => (chunks.forEach((x) => c.enqueue(x)), void 0) }),
      writable: new WritableStream<Uint8Array>({ write: (b) => void written.push(b) }),
    };
    nav({ serial: { requestPort: async () => port } });
    expect(await call("serialOpen", { baud: 115200 })).toEqual({ baud: 115200 });
    expect(port.open).toHaveBeenCalledWith({ baudRate: 115200 });
    await call("serialWrite", { text: "hi" });
    expect(written).toEqual([new TextEncoder().encode("hi")]);
    await new Promise((r) => setTimeout(r, 10));
    expect(await call("serialRead")).toEqual({ hex: "6f6b21", text: "ok!" });
    expect(await call("serialRead")).toEqual({ hex: "", text: "" });
    expect(await call("serialClose")).toBe(true);
    expect(port.close).toHaveBeenCalled();
    await expect(call("serialRead")).rejects.toThrow("No port open");
  });
});
