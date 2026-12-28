// A person taps Record in an entry that already has a recording: what the entry holds stays until a new sound is really there.
import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

const plat = vi.hoisted(() => ({ OS: "web" as string }));

vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, runHeadless: async () => ({ ok: true, text: "Done" }) }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: plat, AppState: { addEventListener: () => ({ remove() {} }) }, Share: {}, Linking: { openURL: vi.fn() }, Alert: {} })) }));
vi.mock("expo-notifications", () => ({ setNotificationHandler: vi.fn() }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: {} } } }));
// expo-* device.ts imports but these tests don't exercise
const audio = vi.hoisted(() => ({ played: [] as unknown[], players: [] as { playing: boolean; removed: boolean; finish(): void }[], mode: {} as Record<string, unknown>, recorders: [] as { stopped: boolean; going: boolean }[], fail: false }));
vi.mock("expo-audio", () => ({
  RecordingPresets: {}, requestRecordingPermissionsAsync: async () => ({ granted: true }), setAudioModeAsync: async (m: object) => void Object.assign(audio.mode, m),
  AudioModule: { AudioRecorder: class { stopped = false; going = false; uri = "file:///cache/new.m4a"; constructor() { audio.recorders.push(this); } async prepareToRecordAsync() { if (audio.fail) throw new Error("mic busy"); } record() { this.going = true; } async stop() { this.going = false; this.stopped = true; } } },
  createAudioPlayer: (src: unknown) => { audio.played.push(src);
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
const fs = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-file-system", () => ({ Paths: { document: "file:///docs", cache: "file:///cache" }, File: class {
  uri: string; constructor(...p: string[]) { this.uri = p.join("/"); }
  get exists() { return fs.has(this.uri); } get size() { return fs.get(this.uri)?.length ?? 0; }
  async digest() { return "fedcba9876543210".repeat(4); } async copy(d: { uri: string }) { fs.set(d.uri, fs.get(this.uri)!); } delete() { fs.delete(this.uri); }
} }));
vi.mock("expo-haptics", () => ({}));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-location", () => ({}));
vi.mock("expo-sensors", () => ({}));
vi.mock("expo-sharing", () => ({}));
vi.mock("expo-speech", () => ({}));
vi.mock("react-native-markdown-display", () => ({ default: () => null, MarkdownIt: () => ({}) }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });

const { library, native, raw } = await import("@utopia/device/device");
const { sinceMoved } = await import("@utopia/native/ownFiles");
const { subscribe: onToast } = await import("@utopia/util/toast");
const { filesIn } = await import("@utopia/sync/folder");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { tapes } = await import("@utopia/runtime/recording");
const { parsePackage } = await import("@utopia/runtime/package");

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ID = "warranty-vault", OLD = `file:///docs/f-${ID}-0123456789abcdef.m4a`, NEW = `file:///docs/f-${ID}-fedcba9876543210.m4a`;
const row = () => (library.data(ID) as Any).warranties[0] as Any;
/** The app as it opens from what this device stored; every save is stored. */
const open = () => new AppRuntime(library.get(ID)!, library.data(ID), { save: ((d: Any) => void library.save(ID, d as never)) as never, toast: () => undefined, native: (k: string, a: unknown) => native(k, a, ID) } as never);
const tap = (rt: InstanceType<typeof AppRuntime>, name: string, context: Any = {}) => rt.onAction({ action: { name, context } } as never);
let rt: InstanceType<typeof AppRuntime>;
beforeEach(async () => {
  plat.OS = "ios"; await native("record", { stop: true }, ID).catch(() => undefined); tapes.clear(); store.clear(); fs.clear(); fs.set(OLD, "old"); fs.set("file:///cache/new.m4a", "new");
  library.install(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8")))); library.grant(ID);
  library.save(ID, { warranties: [{ id: "w", product: "Kettle", audio: OLD }] } as never);
  rt = open(); await tap(rt, "edit", { id: "w" }); await tap(rt, "record");
});
const named = () => filesIn(raw(ID)).has(OLD.split("/").pop()!);
const draft = () => (library.data(ID) as Any).draft?.audio;

it("while it records, the kept data still names the old one; the word is only on screen", () => { expect([draft(), named(), (rt as Any).data.draft.audio]).toEqual([OLD, true, "recording"]); });
it("a recording too long for the other devices stays on this phone, never lost", async () => {
  const said: string[] = [], off = onToast((t) => void (t && said.push(t.msg)));
  await native("record", { stop: true }, ID); fs.set("file:///cache/new.m4a", "x".repeat(26 * 2 ** 20));
  await native("record", { keep: false }, ID); const uri = await native("record", { keep: false }, ID) as string;
  expect(uri).toMatch(/^file:\/\/\/docs\/file-warranty-vault-/); expect(fs.has(uri)).toBe(true);
  expect(said).toEqual(["This device only"]); off();
  const old = uri.replace("file:///docs", "file:///var/mobile/Containers/Data/Application/0A1B/Documents"); // stored before an update of Utopia moved its folder
  expect([sinceMoved({ uri: old, n: 1 }), sinceMoved([old]), sinceMoved(old.replace("file-w", "x-w"))]).toEqual([{ uri, n: 1 }, [uri], old.replace("file-w", "x-w")]);
  audio.played.length = 0; await native("play", { uri: old }, ID); expect(audio.played).toEqual([uri]);
  await expect(native("play", { uri: old }, "other-app"), "still no other app's").rejects.toThrow("isn't this app's");
});
it("Save without stop ends the recording and keeps the new sound", async () => {
  await tap(rt, "save");
  expect([row().audio, fs.has(NEW), audio.recorders.at(-1)!.stopped]).toEqual([NEW, true, true]);
});
it("two quick taps on Save: the new sound, never the word", async () => { await Promise.all([tap(rt, "save"), tap(rt, "save")]); expect(row().audio).toBe(NEW); });
it("a phone call ends the recording by itself: Save keeps what was recorded up to then", async () => {
  audio.recorders.at(-1)!.going = false; // the system stopped it; the app hears of it only when it asks for the sound
  await tap(rt, "save"); expect([row().audio, fs.has(NEW)]).toEqual([NEW, true]);
});
it("no sound came of it: Save keeps the old one and says so", async () => {
  const said: string[] = []; (rt as Any).host.toast = (m: string) => said.push(m); (audio.recorders.at(-1) as Any).stop = async () => { throw new Error("interrupted"); };
  await tap(rt, "save");
  expect([row().audio, named(), said.at(-1)]).toEqual([OLD, true, "The new recording wasn't kept"]); // after the app's own "Saved"
});
it("leaves the screen and comes back: Save still takes the new sound", async () => { rt = open(); expect(draft()).toBe(OLD); await tap(rt, "save"); expect(row().audio).toBe(NEW); });
it("killed while recording: opened again, Save keeps the old one", async () => {
  await native("record", { stop: true }, ID); // the microphone went with the app
  tapes.clear(); rt = open();
  expect([row().audio, draft()]).toEqual([OLD, OLD]);
  await tap(rt, "save"); expect([row().audio, named()]).toEqual([OLD, true]);
});
it("stopped the normal way: the new one takes its place, and only the Save lets go of the old one", async () => {
  await tap(rt, "record"); expect([draft(), named()]).toEqual([NEW, true]);
  await tap(rt, "save"); expect([row().audio, named()]).toEqual([NEW, false]);
});
it("Cancel ends the microphone and leaves the entry as it was", async () => { await tap(rt, "cancel"); expect([row().audio, audio.recorders.at(-1)!.stopped, tapes.size]).toEqual([OLD, true, 0]); });
it.each(["new", "edit"])("%s for another entry while it records: the form is that entry's, and it says the sound wasn't kept", async (name) => {
  const said: string[] = []; (rt as Any).host.toast = (m: string) => said.push(m);
  await tap(rt, name, { id: "w" });
  expect([said, row().audio, tapes.size]).toEqual([["The new recording wasn't kept"], OLD, 0]);
});
it("an app of one's own whose button calls another action that records: its second tap ends the recording", async () => {
  const pkg = library.get(ID)!, mine = { ...pkg, utopia: { ...pkg.utopia, actions: { ...pkg.utopia.actions, mic: [{ set: "/draft/title", to: { "@path": "/draft/audio" } }, { call: "record" }] } } };
  await tap(rt, "cancel"); audio.recorders.length = 0;
  const own = new AppRuntime(mine as never, library.data(ID), { native: (k: string, a: unknown) => native(k, a, ID) } as never);
  await tap(own, "mic"); await tap(own, "mic");
  expect([audio.recorders.length, audio.recorders[0].stopped, (own as Any).data.draft.audio, tapes.size]).toEqual([1, true, NEW, 0]);
});
it("a step that has nothing to do with it lets it run on", async () => { await tap(rt, "nothing"); expect([tapes.size, audio.recorders.at(-1)!.stopped]).toEqual([1, false]); });
it("an entry that kept only the word (an earlier version): recording again gives it a sound", async () => {
  await tap(rt, "cancel"); library.save(ID, { warranties: [{ id: "w", product: "Kettle", audio: "recording" }] } as never);
  rt = open(); await tap(rt, "edit", { id: "w" }); await tap(rt, "save"); expect(row().audio).toBe("recording"); // nothing is made up for it
  await tap(rt, "edit", { id: "w" }); await tap(rt, "record"); await tap(rt, "save"); expect(row().audio).toBe(NEW);
});
/** Every action of every app that records, tapped once: no list may get an entry that holds only the word. */
it("the first tap on Record adds no entry without a sound, in any app", async () => {
  const wrong: string[] = []; let ran = 0;
  for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
    const text = readFileSync(`apps/${f}`, "utf8");
    if (!text.includes('"name":"record"')) continue;
    const pkg = parsePackage(JSON.parse(text));
    for (const [name, ops] of Object.entries(pkg.utopia.actions ?? {})) if (JSON.stringify(ops).includes('"native":"record"')) {
      tapes.clear(); ran++;
      const app = new AppRuntime(pkg, undefined, { toast: () => undefined, native: async (k: string) => (k === "record" ? "recording" : undefined) } as never);
      await tap(app, name);
      for (const [k, v] of Object.entries(app.data)) if (Array.isArray(v) && JSON.stringify(v).includes(':"recording"')) wrong.push(`${f} ${name}: ${k}`);
    }
  }
  tapes.clear();
  expect(wrong).toEqual([]); expect(ran).toBeGreaterThan(50);
});
