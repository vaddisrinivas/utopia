// Bluetooth LE on a phone (fake react-native-ble-plx): one link per device counted by app, one subscription per characteristic, one shared scan.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const os = vi.hoisted(() => ({ OS: "ios", Version: 34 }));
const sent = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: os, AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, PermissionsAndroid: { PERMISSIONS: { BLUETOOTH_SCAN: "scan", BLUETOOTH_CONNECT: "connect", ACCESS_FINE_LOCATION: "fine" }, requestMultiple: async (l: string[]) => Object.fromEntries(l.map((p) => [p, "granted"])) } }));
vi.mock("@utopia/sync/channel", () => ({ open: () => ({ publish: sent.publish }) }));

const { natives } = await import("@utopia/native/registry");
const { driver } = await import("@utopia/native/ble");
const { release } = await import("@utopia/util/held");
const call = async (kind: string, a: Record<string, unknown> = {}, app = "one") => natives.get(kind)!.run!({ kind, args: a, a, text: "", web: false, app });
const at = { id: "d", service: "ff01", characteristic: "ff02" };

let monitor: (e: Error | null, c: { value: string } | null) => void, lost: () => void, state: string;
const subs: { remove: ReturnType<typeof vi.fn> }[] = [];
const dev = {
  id: "d", name: "Lamp", isConnected: async () => true, cancelConnection: vi.fn(async () => {}), requestMTU: vi.fn(async () => dev),
  discoverAllServicesAndCharacteristics: vi.fn(async () => dev), onDisconnected: (f: () => void) => ((lost = f), { remove() {} }),
  monitorCharacteristicForService: vi.fn((_s: string, _c: string, f: typeof monitor) => { monitor = f; const sub = { remove: vi.fn() }; subs.push(sub); return sub; }),
};
const mgr = { state: vi.fn(async () => state), connectToDevice: vi.fn(async (_id: string, _o?: { timeout: number }) => dev), cancelDeviceConnection: vi.fn(async () => {}), startDeviceScan: vi.fn(), stopDeviceScan: vi.fn() };
driver.plx = () => ({ BleManager: class { constructor() { return mgr; } } }) as never;

beforeEach(() => { vi.clearAllMocks(); subs.length = 0; state = "PoweredOn"; os.OS = "ios"; });
afterEach(async () => { release("one"); release("two"); vi.useRealTimers(); await new Promise((r) => setTimeout(r, 0)); });

describe("a link", () => {
  it("has a connect timeout, and asks Android for larger packets", async () => {
    os.OS = "android";
    await call("bleConnect", at);
    expect(mgr.connectToDevice).toHaveBeenCalledWith("d", { timeout: 15000 });
    expect(dev.requestMTU).toHaveBeenCalledWith(517);
  });
  it("a long write without a reply goes in pieces a packet holds; with one it goes whole", async () => {
    const sent: number[][] = [], bytes = Array.from({ length: 50 }, (_, i) => i), hex = bytes.map((x) => x.toString(16).padStart(2, "0")).join("");
    const no = vi.fn(async (_s: string, _c: string, v: string) => void sent.push([...Buffer.from(v, "base64")])), yes = vi.fn(async () => undefined);
    Object.assign(dev, { writeCharacteristicWithoutResponseForService: no, writeCharacteristicWithResponseForService: yes });
    await call("bleConnect", at);
    await call("bleWrite", { ...at, hex, reply: false });
    expect(sent.map((x) => x.length)).toEqual([20, 20, 10]); // the size every device takes, until it says more
    expect(sent.flat()).toEqual(bytes);
    await call("bleWrite", { ...at, hex });
    expect(yes).toHaveBeenCalledTimes(1);
    await call("bleDisconnect", at);
    os.OS = "android"; sent.length = 0;
    dev.requestMTU.mockResolvedValueOnce({ ...dev, mtu: 43 } as never);
    await call("bleConnect", at);
    await call("bleWrite", { ...at, hex, reply: false });
    expect(sent.map((x) => x.length)).toEqual([40, 10]);
  });
  it("is closed again when discovery fails", async () => {
    dev.discoverAllServicesAndCharacteristics.mockRejectedValueOnce(new Error("GATT 133"));
    await expect(call("bleConnect", at)).rejects.toThrow("GATT 133");
    expect(dev.cancelConnection).toHaveBeenCalledTimes(1);
  });
  it("can be given up while connecting", async () => {
    let done!: (d: typeof dev) => void;
    mgr.connectToDevice.mockImplementationOnce(() => new Promise((r) => (done = r)));
    const c = expect(call("bleConnect", at)).rejects.toThrow("Not connected");
    await vi.waitFor(() => expect(mgr.connectToDevice).toHaveBeenCalled());
    await call("bleDisconnect", at);
    expect(mgr.cancelDeviceConnection).toHaveBeenCalledWith("d");
    done(dev);
    await c;
    expect(dev.cancelConnection).toHaveBeenCalled();
  });
  it("shared by two apps stays until the last one lets go", async () => {
    await call("bleConnect", at, "one");
    await call("bleConnect", at, "two");
    expect(mgr.connectToDevice).toHaveBeenCalledTimes(1);
    await call("bleDisconnect", at, "two");
    expect(dev.cancelConnection).not.toHaveBeenCalled();
    release("one");
    await vi.waitFor(() => expect(dev.cancelConnection).toHaveBeenCalledTimes(1));
  });
  it("tells the app when the device goes away", async () => {
    await call("bleConnect", at);
    await call("bleSubscribe", { ...at, event: "pulse" });
    lost();
    await vi.waitFor(() => expect(sent.publish).toHaveBeenCalledWith("pulse", { id: "d", disconnected: true }));
    expect(subs[0].remove).toHaveBeenCalled();
    await expect(call("bleRead", at)).rejects.toThrow("Not connected");
  });
  it("tells the app when a subscription fails", async () => {
    await call("bleConnect", at);
    await call("bleSubscribe", at);
    monitor(new Error("out of range"), null);
    await vi.waitFor(() => expect(sent.publish).toHaveBeenCalledWith("ble", expect.objectContaining({ id: "d", error: "out of range" })));
  });
  it("keeps one monitor when subscribed twice at once", async () => {
    await call("bleConnect", at);
    await Promise.all([call("bleSubscribe", at), call("bleSubscribe", at)]);
    await call("bleDisconnect", at);
    expect(subs.every((s) => s.remove.mock.calls.length === 1)).toBe(true);
  });
  it("waits for the radio to report its first state", async () => {
    mgr.state.mockResolvedValueOnce("Unknown");
    await expect(call("bleConnect", at)).resolves.toMatchObject({ id: "d" });
  });
});

describe("a scan", () => {
  it("is shared: a second caller does not cut the first short", async () => {
    vi.useFakeTimers();
    const first = call("bleScan", { seconds: 2 });
    await vi.advanceTimersByTimeAsync(1500);
    const second = call("bleScan", { seconds: 2 }, "two");
    await vi.waitFor(() => expect(mgr.state).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(mgr.startDeviceScan).toHaveBeenCalledTimes(1);
    mgr.startDeviceScan.mock.calls[0][2](null, { id: "p", name: "Lamp", rssi: -1 });
    await vi.advanceTimersByTimeAsync(2000); // to the later of the two ends
    await expect(first).resolves.toHaveLength(1);
    await expect(second).resolves.toHaveLength(1);
  });
  it("can be started again at once after an error", async () => {
    vi.useFakeTimers();
    const bad = expect(call("bleScan", { seconds: 5 })).rejects.toThrow("scan failed");
    await vi.advanceTimersByTimeAsync(0);
    mgr.startDeviceScan.mock.calls[0][2](new Error("scan failed"), null);
    await bad;
    const again = call("bleScan", { seconds: 10 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(mgr.stopDeviceScan).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(again).resolves.toEqual([]);
  });
});
