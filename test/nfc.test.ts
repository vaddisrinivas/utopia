// NFC (P11): the nfc native op writes a tag and a written utopia://run/<app>/<action> URL parses back to the action
// link P8 runs. The native (Android/iPhone) write path uses require("react-native-nfc-manager"), which vitest can't
// stub (require bypasses the alias and the real module can't load under node) — the same isUri branch runs on the web,
// so these tests cover the write-arg logic through the Web NFC path; the native write + real-tag read are manual
// on-device checks (no emulator fakes NFC). Loads the real device.ts with its Expo imports mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const plat = vi.hoisted(() => ({ OS: "web" as string }));

vi.mock("@utopia/runtime/runtime", () => ({ AppRuntime: class {} }));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, runHeadless: async () => ({ ok: true, text: "Done" }) }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: plat, AppState: { addEventListener: () => ({ remove() {} }) }, Share: {}, Linking: { openURL: vi.fn() }, Alert: {} })) }));
vi.mock("expo-notifications", () => ({ setNotificationHandler: vi.fn() }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
// expo-* device.ts imports but these tests don't exercise
vi.mock("expo-audio", () => ({}));
vi.mock("expo-battery", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-camera", () => ({}));
vi.mock("expo-clipboard", () => ({}));
vi.mock("expo-contacts/legacy", () => ({}));
vi.mock("expo-local-authentication", () => ({}));
vi.mock("expo-speech-recognition", () => ({}));
vi.mock("expo-document-picker", () => ({}));
vi.mock("expo-file-system", () => ({}));
vi.mock("expo-haptics", () => ({}));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-location", () => ({}));
vi.mock("expo-sensors", () => ({}));
vi.mock("expo-sharing", () => ({}));
vi.mock("expo-speech", () => ({}));
vi.mock("react-native-markdown-display", () => ({ default: () => null, MarkdownIt: () => ({}) }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });

const { native } = await import("@utopia/device/device");
const { runLink } = await import("@utopia/runtime/runlink");
const { driver } = await import("@utopia/native/nfc");
const { release } = await import("@utopia/util/held");
const { waitingNow } = await import("@utopia/util/waiting");

const calls: unknown[] = [];
beforeEach(() => {
  store.clear();
  plat.OS = "web";
  calls.length = 0;
  (globalThis as unknown as { NDEFReader: unknown }).NDEFReader = class {
    async scan() {}
    async write(m: unknown) { calls.push(m); }
    onreading = () => {};
  };
});

describe("nfc write (web: Android Chrome NDEFReader, same isUri branch as native)", () => {
  it("writes a url record for a utopia:// action link and returns nothing", async () => {
    expect(await native("nfc", { write: "utopia://run/calorie-log/water_up" })).toBeUndefined();
    expect(calls[0]).toEqual({ records: [{ recordType: "url", data: "utopia://run/calorie-log/water_up" }] });
  });

  it("writes a bare string for plain text", async () => {
    await native("nfc", { write: "buy milk" });
    expect(calls[0]).toBe("buy milk");
  });

  it("treats https and mailto/tel/geo/sms as links, bare words as text", async () => {
    for (const [value, link] of [["https://apps.thetechcruise.com/run/a/b", true], ["mailto:a@b.c", true], ["tel:123", true], ["sms:123", true], ["geo:1,2", true], ["note: later", false], ["buy milk", false]] as const) {
      calls.length = 0;
      await native("nfc", { write: value });
      expect(calls[0]).toEqual(link ? { records: [{ recordType: "url", data: value }] } : value);
    }
  });

  it("errors when the browser has no Web NFC", async () => {
    delete (globalThis as unknown as { NDEFReader?: unknown }).NDEFReader;
    await expect(native("nfc", { write: "x" })).rejects.toThrow(/isn't available/);
  });
});

describe("the URL a tag carries runs an action link (P8)", () => {
  // a written tag holds utopia://run/<app>/<action>?k=v; the OS hands the URL to Utopia, which routes /run/...
  const parse = (url: string) => { const u = new URL(url); return runLink(u.pathname.replace(/^\/+/, "").replace(/^run\//, "").split("/"), Object.fromEntries(u.searchParams)); };
  it("parses the intent URI into app, action and $event", () => {
    expect(parse("utopia://run/calorie-log/water_up?cups=2")).toEqual({ app: "calorie-log", action: "water_up", event: { cups: "2" } });
    expect(parse("https://apps.thetechcruise.com/run/tasks/addTask?title=Milk")).toEqual({ app: "tasks", action: "addTask", event: { title: "Milk" } });
  });
  it("rejects a URI that doesn't name exactly an app and an action", () => {
    for (const bad of ["utopia://run/onlyapp", "utopia://run/a/b/c", "utopia://run/Bad%20Id/x"]) expect(parse(bad)).toBeNull();
  });
});

describe("a tag session on a phone (fake manager)", () => {
  const fake = { isSupported: async () => true, isEnabled: vi.fn(async () => true), start: async () => {}, requestTechnology: vi.fn(), cancelTechnologyRequest: vi.fn(async () => {}), writeNdefMessage: vi.fn(async () => {}), getTag: async () => ({ id: "t1" }) };
  let tap: () => void;
  beforeEach(() => {
    plat.OS = "android";
    vi.clearAllMocks();
    fake.isEnabled.mockResolvedValue(true);
    fake.requestTechnology.mockImplementation(() => new Promise<void>((r) => (tap = r)));
    driver.nfc = () => ({ default: fake, NfcTech: { Ndef: "Ndef" }, Ndef: { encodeMessage: () => [1], uriRecord: () => 1, textRecord: () => 1 } }) as never;
    vi.useFakeTimers();
  });
  afterEach(() => (release("tags"), vi.useRealTimers()));
  const write = () => native("nfc", { write: "milk" }, "tags");
  const waiting = () => vi.waitFor(() => expect(fake.requestTechnology).toHaveBeenCalled());

  it("gives up after 30 s, and a tag held later is not written", async () => {
    const w = expect(write()).rejects.toThrow("30 seconds");
    await waiting();
    await vi.advanceTimersByTimeAsync(30_000);
    await w;
    tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.writeNdefMessage).not.toHaveBeenCalled();
    expect(fake.cancelTechnologyRequest).toHaveBeenCalledTimes(1);
  });
  it("reads a text, a link, and any other record as the plain text it is", async () => {
    const bytes = (s: string) => [...s].map((c) => c.charCodeAt(0)), read = async (type: string, payload: string) => {
      driver.nfc = () => ({ default: { ...fake, requestTechnology: async () => undefined, getTag: async () => ({ id: "t1", ndefMessage: [{ type: bytes(type), payload: bytes(payload) }] }) }, NfcTech: { Ndef: "Ndef" }, Ndef: { text: { decodePayload: () => "text" }, uri: { decodePayload: () => "uri" } } }) as never;
      return (await native("nfc", {}, "tags") as { text: string }).text;
    };
    expect([await read("T", "\u0002enhi"), await read("U", "x"), await read("text/vcard", "BEGIN:VCARD")]).toEqual(["text", "uri", "BEGIN:VCARD"]);
  });
  it("is cancelled by cancel, and by letting go of what the app holds", async () => {
    for (const stop of [() => native("nfc", { cancel: true }, "tags"), () => release("tags")]) {
      const w = write();
      await vi.waitFor(() => expect(fake.requestTechnology).toHaveBeenCalled());
      await stop();
      await expect(w).resolves.toBeUndefined();
      fake.requestTechnology.mockClear();
    }
    expect(fake.writeNdefMessage).not.toHaveBeenCalled();
  });
  it("Android: a sheet says what it waits for, its Cancel ends the wait, and it goes when a tag is read", async () => {
    const w = write();
    await waiting();
    expect(waitingNow()?.text).toBe("Hold a tag to write it");
    waitingNow()!.cancel();
    await expect(w).resolves.toBeUndefined();
    expect(fake.cancelTechnologyRequest).toHaveBeenCalled();
    expect(waitingNow()).toBeNull();
    fake.requestTechnology.mockClear();
    const again = write();
    await waiting();
    tap();
    await expect(again).resolves.toBe("written");
    expect(waitingNow()).toBeNull();
  });
  it("an iPhone has its own sheet: none of ours over it", async () => {
    plat.OS = "ios";
    const w = write();
    await waiting();
    expect(waitingNow()).toBeNull();
    tap();
    await w;
  });
  it("refuses a second call without breaking the first", async () => {
    const first = write();
    await expect(write()).rejects.toThrow("Already waiting");
    await waiting();
    expect(fake.cancelTechnologyRequest).not.toHaveBeenCalled();
    tap();
    await expect(first).resolves.toBe("written");
  });
  it("says when NFC is off", async () => {
    fake.isEnabled.mockResolvedValue(false);
    await expect(write()).rejects.toThrow("NFC is off");
    expect(fake.requestTechnology).not.toHaveBeenCalled();
  });
});
