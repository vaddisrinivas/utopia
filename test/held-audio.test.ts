// Sound, the microphone and the screen kept on belong to the app that asked: no player Stop doesn't know, none left at the end, no stuck recording.
import { beforeEach, describe, expect, it, vi } from "vitest";

const plat = vi.hoisted(() => ({ OS: "web" as string }));

vi.mock("@utopia/runtime/runtime", () => ({ AppRuntime: class {} }));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, runHeadless: async () => ({ ok: true, text: "Done" }) }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: plat, AppState: { addEventListener: () => ({ remove() {} }) }, Share: {}, Linking: { openURL: vi.fn() }, Alert: {} })) }));
vi.mock("expo-notifications", () => ({ setNotificationHandler: vi.fn() }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
// expo-* device.ts imports but these tests don't exercise
const audio = vi.hoisted(() => ({ players: [] as { playing: boolean; removed: boolean; finish(): void }[], mode: {} as Record<string, unknown>, recorders: [] as { stopped: boolean }[], fail: false }));
vi.mock("expo-audio", () => ({
  RecordingPresets: {}, requestRecordingPermissionsAsync: async () => ({ granted: true }), setAudioModeAsync: async (m: object) => void Object.assign(audio.mode, m),
  AudioModule: { AudioRecorder: class { stopped = false; uri = ""; constructor() { audio.recorders.push(this); } async prepareToRecordAsync() { if (audio.fail) throw new Error("mic busy"); } record() {} async stop() { this.stopped = true; } } },
  createAudioPlayer: () => {
    let on: (s: object) => void = () => {};
    const p = { playing: false, removed: false, loop: false, play: () => void (p.playing = true), pause: () => void (p.playing = false), remove: () => void ((p.removed = true), (p.playing = false)), seekTo: async () => {}, replace() {}, setActiveForLockScreen() {}, addListener: (_: string, f: typeof on) => ((on = f), { remove() {} }), finish: () => on({ didJustFinish: true }) };
    audio.players.push(p);
    return p;
  },
}));
vi.mock("expo-battery", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-camera", () => ({ Camera: { requestCameraPermissionsAsync: async () => ({ granted: true }) }, CameraView: { onModernBarcodeScanned: () => ({ remove() {} }), launchScanner: async () => { throw new Error("no scanner"); } } }));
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
const { GRACE, onScreen, release } = await import("@utopia/util/held");

beforeEach(() => { plat.OS = "ios"; release("a"); release("b"); audio.players.length = audio.recorders.length = 0; audio.mode = {}; audio.fail = false; });
const playing = () => audio.players.filter((p) => p.playing).length;

describe("play and loop", () => {
  it("two loops started at once leave nothing Stop cannot stop", async () => {
    const one = native("loop", { uri: "a.mp3" }, "a"), two = native("loop", { uri: "b.mp3" }, "a");
    await new Promise((r) => setTimeout(r, 0));
    await native("loop", { stop: true }, "a");
    await Promise.all([one, two]);
    expect(playing()).toBe(0);
  });
  it("a finished sound's player is removed; Stop and closing the app end the others", async () => {
    await native("play", "a.mp3", "a");
    audio.players[0].finish();
    expect(audio.players[0].removed).toBe(true);
    await native("play", "a.mp3", "a");
    await native("loop", { stop: true }, "a");
    await native("play", "a.mp3", "a");
    release("a");
    expect(audio.players.every((p) => p.removed)).toBe(true);
  });
});

describe("record", () => {
  it("a failed start leaves nothing stuck", async () => {
    audio.fail = true;
    await expect(native("record", {}, "a")).rejects.toThrow("mic busy");
    expect(audio.mode.allowsRecording).toBe(false);
    audio.fail = false;
    expect(await native("record", {}, "a")).toBe("recording");
  });
  it("resets the audio mode after, and only its app can stop it", async () => {
    await native("record", {}, "a");
    await expect(native("record", {}, "b")).rejects.toThrow("Another app is recording");
    expect(audio.recorders[0].stopped).toBe(false);
    await native("record", {}, "a");
    expect(audio.recorders[0].stopped).toBe(true);
    expect(audio.mode.allowsRecording).toBe(false);
  });
  it("stops when its app is closed", async () => {
    await native("record", {}, "a");
    release("a");
    await vi.waitFor(() => expect(audio.mode.allowsRecording).toBe(false));
    expect(audio.recorders[0].stopped).toBe(true);
  });
});

describe("leaving the app's screen", () => {
  it("leaves a loop, a sound and a recording going; the person comes back and ends them", async () => {
    vi.useFakeTimers();
    try {
      const close = onScreen("a");
      void native("loop", { uri: "a.mp3" }, "a");
      await vi.advanceTimersByTimeAsync(0);
      await native("play", "b.mp3", "a");
      await native("record", {}, "a");
      close();
      await vi.advanceTimersByTimeAsync(GRACE);
      expect(playing()).toBe(2);
      expect(audio.recorders[0].stopped).toBe(false);
    } finally { vi.useRealTimers(); }
  });
});

describe("scan", () => {
  it("fails, instead of waiting for ever, when the scanner does not open", async () => {
    await expect(native("scan", {}, "a")).rejects.toThrow("no scanner");
  });
});
