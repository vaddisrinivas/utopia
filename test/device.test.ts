// Device features: forged apps use them end to end (fake phone), and the real bridge calls the right platform APIs.
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { stringify } from "yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sum, type Store } from "@utopia/sync/folder";
import { gate, lint } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { v1to2 } from "@utopia/spec/src/v1to2";
import { AppRuntime } from "@utopia/runtime/runtime";
import { fakeDevice } from "./fakeDevice";

const tomorrow = () => new Date(Date.now() + 864e5).toLocaleDateString("en-CA");

describe("a forged app uses photos, places, reminders, sharing and haptics", () => {
  const pkg = parsePackage(JSON.parse(readFileSync("apps/bird-sightings.utopia.json", "utf8")));
  const fire = (rt: AppRuntime, name: string, context: Record<string, unknown> = {}) =>
    rt.onAction({ version: "1.0", action: { name, context, surfaceId: rt.current, sourceComponentId: "t", timestamp: "" } });

  it("declares what it uses", () => expect(pkg.utopia.permissions).toEqual(expect.arrayContaining(["camera", "location", "notify", "share"])));

  it("adds a sighting with a photo, a place and a reminder", async () => {
    const device = fakeDevice(pkg.utopia.permissions);
    const rt = new AppRuntime(pkg, undefined, { native: device.native, toast: () => {} });
    await fire(rt, "new");
    expect(rt.current).toBe("add");
    await fire(rt, "photo");
    await fire(rt, "here");
    await rt.run([{ set: "/draft/species", to: "American robin" }, { set: "/draft/date", to: tomorrow() }, { set: "/draft/remind", to: true }], {});
    await fire(rt, "save");
    const saved = (rt.data.sightings as Record<string, unknown>[])[0];
    expect(saved).toMatchObject({ species: "American robin", photo: "data:image/jpeg;base64,/9j/AAAA", place: { lat: 47.6062, lng: -122.3321 } });
    expect(device.calls.map(([k]) => k)).toEqual(["pickImage", "location", "haptic", "notify", "haptic"]);
    expect(device.calls[3][1]).toMatchObject({ title: "🐦 American robin", at: tomorrow() });
    expect(rt.failures).toEqual([]);

    await fire(rt, "map", saved.place as Record<string, unknown>);
    expect(device.calls.at(-1)).toEqual(["openUrl", "https://maps.google.com/?q=47.6062,-122.3321"]);
    await fire(rt, "share");
    expect(String(device.calls.at(-1)![1])).toContain("• American robin");
  });

  it("does not remind for past dates, and refuses features it never asked for", async () => {
    const device = fakeDevice(pkg.utopia.permissions);
    const rt = new AppRuntime(pkg, undefined, { native: device.native, toast: () => {} });
    await fire(rt, "new");
    await rt.run([{ set: "/draft/species", to: "Crow" }, { set: "/draft/date", to: "2020-01-01" }, { set: "/draft/remind", to: true }], {});
    await fire(rt, "save");
    expect(device.calls.map(([k]) => k)).not.toContain("notify");
    await rt.run([{ native: "steps", into: "/x" }], {});
    expect(rt.failures.at(-1)).toMatch(/motion/);
  });
});

describe("people, notes, dates and codes use the phone too", () => {
  const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  const fire = (rt: AppRuntime, name: string, context: Record<string, unknown> = {}) =>
    rt.onAction({ version: "1.0", action: { name, context, surfaceId: rt.current, sourceComponentId: "t", timestamp: "" } });

  it("client book: pick a contact, dictate notes, call, text, add to calendar", async () => {
    const pkg = load("client-book");
    expect(pkg.utopia.permissions).toEqual(expect.arrayContaining(["contacts", "microphone", "calendar"]));
    expect(pkg.utopia.permissions).not.toContain("web"); // no scanner for people
    const device = fakeDevice(pkg.utopia.permissions);
    const rt = new AppRuntime(pkg, undefined, { native: device.native, toast: () => {} });
    await fire(rt, "new");
    await fire(rt, "who");
    await fire(rt, "dictate");
    await fire(rt, "dictate");
    expect(rt.data.draft).toMatchObject({ name: "Ada Lovelace", notes: "two lattes and a croissant two lattes and a croissant", contact: { phone: "+15550100" } });
    await fire(rt, "call", { phone: "+15550100" });
    await fire(rt, "text", { phone: "+15550100" });
    await fire(rt, "calendar", { title: "Ada Lovelace", at: "2030-01-02" });
    expect(device.calls.map(([k]) => k)).toEqual(["pickContact", "dictate", "dictate", "call", "sms", "addEvent"]);
    expect(device.calls.at(-1)![1]).toMatchObject({ at: "2030-01-02" });
    expect(rt.failures).toEqual([]);
  });

  it("asset register: scan a barcode and look it up", async () => {
    const pkg = load("asset-register");
    const device = fakeDevice(pkg.utopia.permissions);
    const rt = new AppRuntime(pkg, undefined, { native: device.native, toast: () => {} });
    await fire(rt, "new");
    await fire(rt, "scan");
    expect((rt.data.draft as Record<string, unknown>).code).toBe("https://utopia.dev");
    await fire(rt, "code_find", { code: "0123456789" });
    expect(device.calls.at(-1)).toEqual(["openUrl", "https://www.google.com/search?q=0123456789"]);
    expect(rt.failures).toEqual([]);
  });

  it("a code field filled from a text, only with the sms permission", async () => {
    const raw = (permissions: string[]) => ({ name: "Sign in", description: "", utopia: { v: 1, id: "signin", permissions, actions: { fill: [{ native: "smsCode", into: "/code" }] } },
      messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { code: "" }, components: [{ id: "root", component: "TextField", label: "Code", variant: "code", value: { path: "/code" } }] } }] });
    expect(check(raw([])).join("\n")).toMatch(/smsCode needs permission "sms"/);
    const pkg = parsePackage(raw(["sms"]));
    expect(lint(pkg).filter((w) => /permission|sms/.test(w))).toEqual([]); // declared and used
    expect(gate({ v: 1, id: "signin" }, "smsCode", undefined)).toBe("needs a permission: sms");
    const rt = new AppRuntime(pkg, undefined, { native: fakeDevice(["sms"]).native, toast: () => {} });
    await fire(rt, "fill");
    expect(rt.data.code).toBe("482913");
    expect(rt.failures).toEqual([]);
  });
});

describe("the code in a text", () => {
  it("is 4–10 letters and digits with a digit, nearest a word like code, digits first", async () => {
    const { codeIn } = await import("@utopia/device/device");
    expect(codeIn("Your code is 482913")).toBe("482913");
    expect(codeIn("482913 is your verification code. Call 5550100 if this wasn't you")).toBe("482913");
    expect(codeIn("Call 5550100 if this wasn't you. Code: 4829")).toBe("4829");
    expect(codeIn("G-482913 is your sign-in code")).toBe("482913");
    expect(codeIn("Use AB12CD to sign in")).toBe("AB12CD");
    expect(codeIn("Your code: 482 913")).toBe("482913");
    expect(codeIn("Your code: 482-913, valid 10 min")).toBe("482913");
    expect(codeIn("See you at 10:30")).toBeUndefined();
    expect(codeIn("Your passcode is 12345678901")).toBeUndefined(); // 11: too long
  });
});

describe("web lookups only reach declared hosts", () => {
  const fire = (rt: AppRuntime, name: string) => rt.onAction({ version: "1.0", action: { name, context: {}, surfaceId: rt.current, sourceComponentId: "t", timestamp: "" } });
  it("reading list: scanning an ISBN fills the title from Open Library", async () => {
    const pkg = parsePackage(JSON.parse(readFileSync("apps/reading-list.utopia.json", "utf8")));
    expect(pkg.utopia.hosts).toEqual(["openlibrary.org"]);
    const url = "https://openlibrary.org/isbn/https://utopia.dev.json"; // fake scanner returns a URL; any code works the same
    const device = fakeDevice(pkg.utopia.permissions, pkg.utopia.hosts, { [url]: { title: "Fantastic Mr Fox" } });
    const rt = new AppRuntime(pkg, undefined, { native: device.native, toast: () => {} });
    await fire(rt, "new");
    await fire(rt, "scan");
    expect(device.calls.map(([k]) => k)).toEqual(["scan", "haptic", "fetch"]);
    expect(Object.values(rt.data.draft as object)).toContain("Fantastic Mr Fox");
    expect(rt.failures).toEqual([]);
  });
  it("the gate refuses other hosts, plain http and undeclared permissions", () => {
    const meta = { v: 1 as const, id: "x", permissions: ["web" as const], hosts: ["openlibrary.org"] };
    expect(gate(meta, "fetch", { url: "https://covers.openlibrary.org/b/1.json" })).toBeNull();
    expect(gate(meta, "fetch", { url: "https://evil.example/steal?d=1" })).toMatch(/can't reach evil.example/);
    expect(gate(meta, "fetch", { url: "http://openlibrary.org/x" })).toMatch(/can't reach/);
    expect(gate(meta, "fetch", "not a url")).toMatch(/full https/);
    expect(gate({ ...meta, permissions: [] }, "fetch", { url: "https://openlibrary.org/x" })).toMatch(/web/);
  });
  it("a web address given to an op that opens files needs a declared host too", () => {
    const meta = { v: 1 as const, id: "x", permissions: ["files" as const, "camera" as const, "web" as const, "share" as const], hosts: ["openlibrary.org"] };
    for (const kind of ["play", "ocr", "thumbnail", "savePhoto", "docOpen", "packInstall", "visionAsk"])
      for (const url of ["https://other.example/a", "http://openlibrary.org/a", "HTTPS://other.example/a", "//other.example/a", "/\\other.example/a", " https://other.example/a"]) {
        expect(gate(meta, kind, { uri: url }), `${kind} ${url}`).toMatch(/can't reach/);
        expect(gate(meta, kind, url), kind).toMatch(/can't reach/);
      }
    expect(gate(meta, "loop", { queue: [{ uri: "media:a" }, { uri: "https://other.example/a.mp3" }] })).toMatch(/can't reach other.example/);
    expect(gate(meta, "mapRegionAdd", { tiles: "https://other.example/{z}/{x}/{y}.png" })).toMatch(/can't reach/);
    for (const uri of ["https://covers.openlibrary.org/a.mp3", "media:a", "file:///x/a.wav", "data:audio/wav;base64,//8=", "blob:https://other.example/1", "f-x-0123456789abcdef.png"]) expect(gate(meta, "play", { uri, title: "https://other.example" }), uri).toBeNull();
    expect(gate(meta, "shareFile", { name: "a.txt", text: "https://other.example/a" })).toBeNull();
  });
});

// --- the real bridge, web branch (jsdom) and phone branch (mocked platform) ---
const os = vi.hoisted(() => ({ OS: "web" }));
const m = vi.hoisted(() => ({
  player: null as null | Record<string, any>, haptic: vi.fn(), play: vi.fn(), event: vi.fn(async () => ({ action: "saved" })), clip: vi.fn(async () => true), speak: vi.fn(), schedule: vi.fn(async () => "n1"), copy: vi.fn(),
}));
const open = vi.hoisted(() => vi.fn());
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: os, AppState: { addEventListener: () => ({ remove() {} }) }, Share: { share: vi.fn(async () => ({})) }, Linking: { openURL: open }, Alert: { alert: (_t: string, _m: unknown, b: { onPress: () => void }[]) => b[0].onPress() } })) }));
vi.mock("expo-haptics", () => ({ impactAsync: m.haptic, ImpactFeedbackStyle: { Light: "light" } }));
vi.mock("expo-clipboard", () => ({ setStringAsync: m.clip }));
vi.mock("expo-speech", () => ({ speak: m.speak }));
vi.mock("expo-sensors", () => ({ Pedometer: { isAvailableAsync: async () => true, requestPermissionsAsync: async () => ({ granted: true }), getStepCountAsync: async () => ({ steps: 812 }) } }));
vi.mock("expo-location", () => ({ Accuracy: { Balanced: 3 }, requestForegroundPermissionsAsync: async () => ({ status: "granted" }), getCurrentPositionAsync: async () => ({ coords: { latitude: 51.5007292, longitude: -0.1246254 } }), getHeadingAsync: async () => ({ trueHeading: 91.6, magHeading: 90 }) }));
vi.mock("expo-audio", () => ({ AudioModule: { AudioRecorder: class { uri = "file:///cache/rec.m4a"; prepareToRecordAsync = async () => {}; record = () => {}; stop = async () => {}; } }, RecordingPresets: {}, createAudioPlayer: (uri: string) => {
  type Fin = (st: { didJustFinish: boolean }) => void;
  const fins: Fin[] = [];
  m.player = { uri, loop: false, play: m.play, pause: vi.fn(), remove: vi.fn(), seekTo: vi.fn(async () => {}), setActiveForLockScreen: vi.fn(), replace: vi.fn((u: string) => void (m.player!.uri = u)), addListener: (_: string, f: Fin) => (fins.push(f), { remove() {} }), finish: () => fins.forEach((f) => f({ didJustFinish: true })) };
  return m.player;
}, requestRecordingPermissionsAsync: async () => ({ granted: true }), setAudioModeAsync: async () => {} }));
vi.mock("expo-battery", () => ({ getBatteryLevelAsync: async () => 0.42, getBatteryStateAsync: async () => 3, BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3, NOT_CHARGING: 4 } }));
vi.mock("expo-calendar/legacy", () => ({ createEventInCalendarAsync: m.event }));
vi.mock("expo-contacts/legacy", () => ({ presentContactPickerAsync: async () => ({ name: "Ada", phoneNumbers: [{ number: "+1 555" }], emails: [] }) }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 3, authenticateAsync: async () => ({ success: true }) }));
vi.mock("expo-camera", () => ({ Camera: { requestCameraPermissionsAsync: async () => ({ granted: true }) }, CameraView: { onModernBarcodeScanned: (f: (e: { data: string }) => void) => (setTimeout(() => f({ data: "QR!" })), { remove() {} }), launchScanner: async () => {}, dismissScanner: async () => {} } }));
vi.mock("expo-speech-recognition", () => {
  const l: Record<string, (e: unknown) => void> = {};
  return { ExpoSpeechRecognitionModule: { isRecognitionAvailable: () => true, requestPermissionsAsync: async () => ({ granted: true }), addListener: (n: string, f: (e: unknown) => void) => ((l[n] = f), { remove() {} }), start: () => setTimeout(() => (l.result({ results: [{ transcript: "buy milk" }] }), l.end(null))), stop: () => {} } };
});
vi.mock("expo-notifications", () => ({ setNotificationHandler: () => {}, requestPermissionsAsync: async () => ({ granted: true }), scheduleNotificationAsync: m.schedule, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => {}, getExactAlarmPermissionsAsync: async () => ({ granted: true }), SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily" } }));
vi.mock("expo-image-picker", () => ({ requestCameraPermissionsAsync: async () => ({ granted: true }), launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: "file:///cache/pick.jpg" }] }), launchImageLibraryAsync: async () => ({ canceled: true }) }));
// a phone's files in memory, by URI; the folder the library syncs with (null: none connected); the file picker
const disk = vi.hoisted(() => ({ fs: new Map<string, Uint8Array>(), folder: null as null | import("@utopia/sync/folder").Store, pick: vi.fn() }));
vi.mock("expo-file-system", async () => {
  const { createHash } = await import("node:crypto");
  const at = (u: string) => disk.fs.get(u) ?? Promise.reject(new Error(`no file ${u}`));
  return { Paths: { document: "file:///docs", cache: "file:///cache" }, File: class {
    uri: string; type = "";
    constructor(...p: string[]) { this.uri = p.join("/"); }
    get exists() { return disk.fs.has(this.uri); }
    get size() { return disk.fs.get(this.uri)?.length ?? null; }
    bytes = async () => at(this.uri);
    write = async (b: Uint8Array) => void disk.fs.set(this.uri, b);
    delete = () => void disk.fs.delete(this.uri);
    digest = async () => createHash("sha256").update(await at(this.uri)).digest("hex");
    copy = async (to: { uri: string }) => (m.copy(to), void disk.fs.set(to.uri, await at(this.uri)));
  } };
});
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => disk.folder }));
vi.mock("@utopia/sync/clouds", () => ({ openCloud: () => null })); // OneDrive/Dropbox: none connected here
vi.mock("expo-sharing", () => ({}));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: disk.pick }));
// modules/utopia-sms: resolves the approved text, null when declined (null module: a build without it)
const sms = vi.hoisted(() => ({ receive: vi.fn(), on: true }));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: (name: string) => (name === "UtopiaSms" && sms.on ? { receive: sms.receive } : null) }));

describe("native bridge", () => {
  const kept = new Map<string, string>(); // reminders keep their list
  beforeEach(() => {
    vi.clearAllMocks();
    kept.clear();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
    ["file:///cache/pick.jpg", "file:///cache/rec.m4a"].forEach((u) => disk.fs.set(u, new TextEncoder().encode(u))); // what the camera and the recorder left
  });
  const load = () => import("@utopia/device/device").then((d) => d.native);

  it("a link nothing here can open, and a copy the browser refuses, are said, never passed over", async () => {
    os.OS = "ios";
    const native = await load();
    for (const [kind, args] of [["call", "+1555"], ["sms", { phone: "+1555" }], ["email", { to: "a@b.example" }], ["openUrl", "https://a.example"]] as const) {
      open.mockRejectedValueOnce(new Error("Unable to open URL"));
      await expect(native(kind, args)).rejects.toThrow("Nothing on this device can open that");
    }
    const { tapOut } = await import("@utopia/util/openOut"), { current } = await import("@utopia/util/toast"), { hook } = await import("@utopia/util/say"), was = hook.w;
    hook.w = (s, v) => `de:${was(s, v)}`;
    try {
      open.mockRejectedValueOnce(new Error("Unable to open URL"));
      tapOut("https://a.example");
      await vi.waitFor(() => expect(current()?.msg).toBe("de:Nothing on this device can open that"));
    } finally { hook.w = was; }
    m.clip.mockResolvedValueOnce(false);
    await expect(native("clipboard", "hi")).rejects.toThrow("Couldn't copy that");
  });
  it("links carry an app and its data, compressed, and old links still open", async () => {
    os.OS = "ios";
    const { linkFor, fromLink } = await import("@utopia/device/device");
    const pkg = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
    const data = { habits: [{ id: "a", name: "Run", done: true }] };
    expect(linkFor(pkg).length).toBeLessThan(JSON.stringify(pkg).length / 2);
    expect(fromLink(linkFor(pkg)).pkg.utopia.id).toBe("habits");
    expect(fromLink(linkFor(pkg, data)).data).toEqual(data);
    const old = `x/open#${Buffer.from(JSON.stringify(v1to2(pkg as never))).toString("base64url")}`;
    expect(fromLink(old).pkg.name).toBe(pkg.name);
    const yaml = `x/open#z${Buffer.from(deflateRawSync(Buffer.from(stringify(v1to2(pkg as never))))).toString("base64url")}`; // a double-clicked .utopia.yaml (Mac)
    expect(fromLink(yaml).pkg.name).toBe(pkg.name);
  });

  it("on a phone: haptics, clipboard, speech, steps, location, camera photo kept, dated reminder", async () => {
    os.OS = "ios";
    const native = await load();
    await native("haptic", undefined);
    expect(m.haptic).toHaveBeenCalled();
    await native("clipboard", "hi");
    expect(m.clip).toHaveBeenCalledWith("hi");
    await native("speak", "hello");
    expect(m.speak).toHaveBeenCalledWith("hello", { language: "en-US" });
    expect(await native("steps", undefined)).toBe(812);
    expect(await native("location", undefined)).toEqual({ lat: 51.50073, lng: -0.12463 });
    expect(await native("pickImage", { camera: true })).toMatch(/^file:\/\/\/docs\/f-utopia-[0-9a-f]{16}\.jpg$/); // a media file, named by its bytes
    expect(m.copy).toHaveBeenCalled();
    const at = tomorrow();
    expect(await native("notify", { title: "Water", at })).toMatch(/^r\w+$/); // the reminder's id (test/reminders.test.ts has the rest)
    expect(m.schedule).toHaveBeenCalledWith({ identifier: expect.stringMatching(/^utopia:/), content: expect.objectContaining({ title: "Water", body: "", categoryIdentifier: "utopia.remind" }), trigger: { type: "date", date: new Date(`${at}T09:00`).getTime() } });
    expect(await native("notify", { at: "2020-01-01" })).toBe("past");
    await expect(native("teleport", undefined)).rejects.toThrow(/Unknown native/);
  });

  it("on a phone: voice, scan, contacts, calendar, Face ID, compass, battery, intents", async () => {
    os.OS = "ios";
    const native = await load();
    expect(await native("dictate", undefined)).toBe("buy milk");
    expect(await native("record", undefined)).toBe("recording");
    expect(await native("record", undefined)).toMatch(/^file:\/\/\/docs\/f-utopia-[0-9a-f]{16}\.m4a$/);
    await native("play", "file:///docs/x.m4a");
    expect(m.play).toHaveBeenCalled();
    expect(await native("scan", undefined)).toBe("QR!");
    expect(await native("pickContact", undefined)).toEqual({ name: "Ada", phone: "+1 555", email: "" });
    expect(await native("addEvent", { title: "Dentist", at: "2030-01-02T10:00", minutes: 30 })).toBe(true);
    expect(m.event).toHaveBeenCalledWith(expect.objectContaining({ title: "Dentist", endDate: new Date("2030-01-02T10:30") }));
    expect(await native("unlock", undefined)).toBe(true);
    expect(await native("heading", undefined)).toBe(92);
    expect(await native("battery", undefined)).toBe(42);
    await native("call", "+1 (555) 010-0");
    await native("sms", { phone: "555", text: "on my way" });
    await native("email", { to: "a@b.c", subject: "Hi", text: "x y" });
    expect(open.mock.calls.map(([u]) => u)).toEqual(["tel:+15550100", "sms:555&body=on%20my%20way", "mailto:a@b.c?subject=Hi&body=x%20y"]);
  });

  it("loops audio a number of times, or until stopped, and keeps one loop at a time", async () => {
    os.OS = "ios";
    const native = await load();
    const tick = () => new Promise((r) => setTimeout(r));
    const three = native("loop", { uri: "file:///docs/rain.m4a", times: 3, title: "Rain" });
    await tick();
    const p = m.player!;
    expect(p.loop).toBe(false);
    expect(p.setActiveForLockScreen).toHaveBeenCalledWith(true, { title: "Rain", artist: "Utopia" });
    p.finish(); p.finish(); p.finish();
    expect(await three).toEqual({ played: 3, why: "count" });
    expect(p.seekTo).toHaveBeenCalledTimes(2);
    expect(p.remove).toHaveBeenCalled();
    const forever = native("loop", { uri: "file:///docs/rain.m4a" });
    await tick();
    expect(m.player!.loop).toBe(true); // gapless
    const next = native("loop", { uri: "file:///docs/waves.m4a" }); // a new loop ends the old one
    expect(await forever).toEqual({ played: 0, why: "stopped" });
    await tick();
    expect(await native("loop", { stop: true })).toBe("stopped");
    expect(await next).toEqual({ played: 0, why: "stopped" });
  });

  it("plays a playlist in order, each sound its own number of times, for a number of rounds", async () => {
    os.OS = "ios";
    const native = await load();
    const tick = () => new Promise((r) => setTimeout(r));
    const run = native("loop", { queue: [{ uri: "file:///a.m4a", name: "A", times: 2 }, { uri: "file:///b.m4a", name: "B" }], rounds: 2 });
    await tick();
    const p = m.player!, heard: string[] = [];
    expect(p.loop).toBe(false);
    for (let i = 0; i < 6; i++) (heard.push(p.uri), p.finish());
    expect(heard).toEqual(["file:///a.m4a", "file:///a.m4a", "file:///b.m4a", "file:///a.m4a", "file:///a.m4a", "file:///b.m4a"]);
    expect(await run).toEqual({ played: 6, why: "count" });
    expect(p.setActiveForLockScreen).toHaveBeenCalledWith(true, { title: "B", artist: "Utopia" }); // the lock screen follows the track
    const empty = native("loop", { queue: [] }); // nothing ticked: only waits, like a YouTube loop
    await tick();
    expect(await native("loop", { stop: true })).toBe("stopped");
    expect(await empty).toEqual({ played: 0, why: "stopped" });
  });

  it("loops stop after a while or at a clock time; with no sound they only wait", async () => {
    const { native, minutesOf, loopEndsAt } = await import("@utopia/device/device");
    expect(["90", "45m", "1h", "2hr", "1h30m", "1h 30", "1.5h", "1h2", "soon"].map(minutesOf)).toEqual([90, 45, 60, 120, 90, 90, 90, 62, 0]);
    const at = new Date("2030-01-01T22:00:00");
    expect(loopEndsAt({ for: "2h" }, at)).toBe(+new Date("2030-01-02T00:00:00"));
    expect(loopEndsAt({ until: "06:30" }, at)).toBe(+new Date("2030-01-02T06:30:00")); // the next 6:30
    expect(loopEndsAt({ until: "23:15" }, at)).toBe(+new Date("2030-01-01T23:15:00"));
    expect(loopEndsAt({}, at)).toBe(Infinity);
    vi.useFakeTimers();
    let out: unknown;
    void native("loop", { for: "45m" }).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(44 * 60_000);
    expect(out).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(out).toEqual({ played: 0, why: "time" });
    vi.useRealTimers();
  });

  it("smsCode: on Android the code in the one text approved; elsewhere it says it can't", async () => {
    os.OS = "android";
    const native = await load();
    sms.receive.mockResolvedValueOnce("Your code is 482913. Don't share it.").mockResolvedValueOnce(null).mockResolvedValueOnce("Running late, see you soon")
      .mockRejectedValueOnce(new Error("No text with a code came in 5 minutes"));
    expect(await native("smsCode", undefined)).toBe("482913");
    expect(await native("smsCode", undefined)).toBeUndefined(); // declined
    await expect(native("smsCode", undefined)).rejects.toThrow("That text has no code in it");
    await expect(native("smsCode", undefined)).rejects.toThrow(/5 minutes/);
    sms.on = false; // an Android build from before modules/utopia-sms
    await expect(native("smsCode", undefined)).rejects.toThrow(/newest Utopia app/);
    sms.on = true;
    os.OS = "ios";
    await expect(native("smsCode", undefined)).rejects.toThrow("Reading a code from a text isn't possible on this device: tap the code the keyboard offers");
    os.OS = "web"; // the Mac app and Windows too
    await expect(native("smsCode", undefined)).rejects.toThrow("isn't possible on this device: type the code");
    expect(sms.receive).toHaveBeenCalledTimes(4);
  });

  it("on the web: settings say there is nothing to open, and motion gives up", async () => {
    os.OS = "web";
    const native = await load();
    await expect(native("settings", undefined)).rejects.toThrow(/no device settings to open/);
    expect(open).not.toHaveBeenCalled();
    vi.useFakeTimers();
    vi.stubGlobal("addEventListener", () => {}); // node has no window
    vi.stubGlobal("removeEventListener", () => {});
    const out = expect(native("motion", undefined)).rejects.toThrow("no motion sensor here");
    await vi.advanceTimersByTimeAsync(3000);
    await out;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("on the web: browser fallbacks", async () => {
    os.OS = "web";
    const native = await load();
    const vibrate = vi.fn();
    Object.assign(navigator, { vibrate, share: undefined });
    await native("haptic", undefined);
    expect(vibrate).toHaveBeenCalledWith(15);
    await native("share", "list");
    expect(m.clip).toHaveBeenCalledWith("list"); // no Web Share → copied instead
    vi.useFakeTimers();
    const shown: string[] = [];
    globalThis.Notification = Object.assign(function (this: unknown, t: string) { shown.push(t); }, { permission: "granted", requestPermission: vi.fn() }) as never;
    await native("notify", { title: "Soon", inSeconds: 5 });
    await vi.advanceTimersByTimeAsync(5000); // no service worker here: the page shows it
    expect(shown).toEqual(["Soon"]);
    expect(m.schedule).not.toHaveBeenCalled();
    vi.useRealTimers();
    await expect(native("steps", undefined)).rejects.toThrow(/isn't available/);
    // scan: the in-page camera sheet answers while it's mounted (packages/native/ScanSheet.tsx)
    const { webScan } = await import("@utopia/device/device");
    await expect(native("scan", undefined)).rejects.toThrow(/screen open/);
    webScan.open = async (types) => (types.includes("qr") && types.includes("ean13") ? "https://example.com/x" : undefined);
    expect(await native("scan", undefined)).toBe("https://example.com/x");
    webScan.open = undefined;
    await expect(native("health", { type: "sleep", days: 7 })).rejects.toThrow("Health data isn't available here: only iPhone, iPad and Android phones have it");
    await expect(native("health", { type: "mood" })).rejects.toThrow(/must be one of steps, distance, sleep/);
  });
});

describe("workflows move new items between apps you opted in", () => {
  const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  it("adds to the target app, notes it in the inbox, respects opt-in, and stops loops", async () => {
    os.OS = "ios";
    const { library } = await import("@utopia/device/device");
    const { startFlows } = await import("@utopia/runner/flows");
    const m = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } });
    const notes = load("notes"), money = load("money");
    [notes, money].forEach((p) => library.install(p));
    library.save("workflows", { flows: [
      { id: "f1", name: "Spend → note", on: "money/expenses", then: "notes/pages", item: { title: "Spent {amount}", body: "{note}" } },
      { id: "f2", name: "Loop", on: "notes/pages", then: "money/expenses", item: { amount: "1" } },
    ] } as never);
    const stop = startFlows();
    const before = library.data("notes")?.pages ?? (await import("@utopia/runtime/package")).initialData(notes).pages;
    const add = () => library.save("money", { ...(library.data("money") ?? {}), expenses: [...((library.data("money")?.expenses as unknown[]) ?? []), { id: `e${Math.random()}`, amount: 12, note: "lunch" }] } as never);
    add();
    expect(library.data("notes")).toBeUndefined(); // nobody opted in yet
    library.setFlows("money", true);
    library.setFlows("notes", true);
    add();
    const pages = library.data("notes")!.pages as { title: string }[];
    expect(pages.some((p) => p.title === "Spent 12")).toBe(true);
    expect((pages as unknown[]).length).toBe(((before as unknown[])?.length ?? 0) + 2); // one hop each way, then the loop is cut off
    expect(library.inbox()[0].title).toMatch(/Spend → note|Loop/);
    stop();
  });
});


describe("home: widgets and things shared from other apps", () => {
  it("computes an app's widget without opening it, and drops a shared link into a list shaped like its items", async () => {
    const { library } = await import("@utopia/device/device");
    const { widget, drop, dropTargets } = await import("@utopia/device/home");
    const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
    const money = load("money"), notes = load("notes");
    [money, notes].forEach((p) => library.install(p));
    library.save("money", { ...(await import("@utopia/runtime/package")).initialData(money), $demoTagged: true } as never); // rows of the person's own: a widget never counts sample rows (ADR 0077)
    const w = widget(money)!;
    expect(w.stats[0]).toMatchObject({ label: "Spent this month" });
    expect(w.stats[0].pct).toBeTypeOf("number"); // spent of budget
    expect(dropTargets([notes]).map((t) => t.key)).toContain("pages");
    drop(notes, "pages", { text: "Great article", url: "https://example.com/a" });
    const top = (library.data("notes")!.pages as Record<string, unknown>[])[0];
    expect(top.title).toBe("Great article");
    expect(JSON.stringify(top)).toContain("https://example.com/a");
  });
});

describe("workflow runs are recorded, testable, and ignore synced items", () => {
  const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  const setup = async () => {
    os.OS = "ios";
    const mem = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } });
    const { library } = await import("@utopia/device/device");
    const flows = await import("@utopia/runner/flows");
    [load("notes"), load("money")].forEach((p) => library.install(p));
    library.save("workflows", { flows: [{ id: "f1", name: "Spend → note", on: "money/expenses", then: "notes/pages", item: { title: "Spent {amount}" } }] } as never);
    library.setFlows("money", true);
    const spend = (amount: number) => library.save("money", { ...(library.data("money") ?? {}), expenses: [...((library.data("money")?.expenses as unknown[]) ?? []), { id: `t${amount}`, amount, note: "lunch" }] } as never);
    return { library, flows, spend };
  };
  it("records a success, a failure (with an inbox note), and a dry run that adds nothing", async () => {
    const { library, flows, spend } = await setup();
    const stop = flows.startFlows();
    spend(1); // notes not opted in: fails
    expect(flows.flowRuns()[0]).toMatchObject({ flow: "Spend → note", ok: false });
    expect(flows.flowRuns()[0].text).toMatch(/not switched on/);
    expect(library.inbox()[0].title).toMatch(/failed/);
    library.setFlows("notes", true);
    const f = (library.data("workflows")!.flows as never[])[0];
    const dry = flows.testFlow(f);
    expect(dry.ok).toBe(true);
    expect(dry.text).toMatch(/^Would add to .*Spent 1/);
    expect(library.data("notes")).toBeUndefined(); // dry run wrote nothing
    expect(flows.flowRuns()).toHaveLength(1); // and recorded nothing
    spend(2);
    expect(flows.flowRuns()[0].ok).toBe(true);
    expect(flows.flowRuns()[0].text).toMatch(/Added to .*Spent 2/);
    for (let i = 3; i < 110; i++) spend(i);
    expect(flows.flowRuns()).toHaveLength(100);
    stop();
  });
  it("library.apply (sync) never calls save listeners, so synced items fire no rules", async () => {
    const { library, flows } = await setup();
    library.setFlows("notes", true);
    const stop = flows.startFlows();
    library.apply({ order: ["money"], apps: { money: load("money") }, data: { money: { expenses: [{ id: "x1", amount: 5 }] } }, grants: {} } as never);
    expect(flows.flowRuns()).toHaveLength(0);
    expect(library.data("notes")).toBeUndefined();
    stop();
  });
  it("a synced change or removal fires no changed or removed rule either; the same change saved here does", async () => {
    const { library, flows, spend } = await setup();
    library.setFlows("notes", true);
    spend(5);
    library.save("workflows", { flows: [{ id: "c", name: "Changed", when: "changed", on: "money/expenses", then: "notify" }, { id: "r", name: "Removed", when: "removed", on: "money/expenses", then: "notify" }] } as never);
    const stop = flows.startFlows(), money = library.data("money")!;
    library.apply({ order: ["money"], apps: { money: load("money") }, data: { money: { ...money, expenses: [{ id: "t5", amount: 6, note: "lunch" }] } }, grants: {} } as never);
    library.apply({ order: ["money"], apps: { money: load("money") }, data: { money: { ...money, expenses: [] } }, grants: {} } as never);
    expect(flows.flowRuns().filter((r) => r.flow !== "Spend → note")).toEqual([]);
    library.save("money", { ...money, expenses: [{ id: "t5", amount: 6 }] } as never); // added: neither rule
    expect(flows.flowRuns()).toEqual([]);
    library.save("money", { ...money, expenses: [{ id: "t5", amount: 7 }] } as never);
    expect(flows.flowRuns()[0]).toMatchObject({ flow: "Changed", ok: true });
    stop();
  });
});

describe("saving the same data again", () => {
  it("writes nothing, fires no save listeners and schedules no sync (a synced reload would loop)", async () => {
    os.OS = "ios";
    const mem = new Map<string, string>(), ls = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } });
    const { library } = await import("@utopia/device/device");
    library.save("notes", { pages: [{ id: "a" }] });
    const seen: string[] = [], off = library.onSave((id) => seen.push(id)), sync = vi.spyOn(library, "syncSoon");
    library.save("notes", { pages: [{ id: "a" }] });
    expect(seen).toEqual([]);
    expect(sync).not.toHaveBeenCalled();
    library.save("notes", { pages: [{ id: "a" }, { id: "b" }] });
    expect(seen).toEqual(["notes"]);
    off(), sync.mockRestore();
    Object.defineProperty(globalThis, "localStorage", ls!);
  });
});

describe("media files travel through the folder", () => {
  const cache = new Map<string, [Uint8Array, string]>(); // the browser's Cache Storage
  beforeEach(() => {
    cache.clear();
    disk.fs.clear();
    vi.stubGlobal("location", { origin: "https://utopia.test" });
    vi.stubGlobal("caches", { open: async () => ({
      match: async (k: string) => (cache.has(k) ? new Response(cache.get(k)![0] as Uint8Array<ArrayBuffer>, { headers: { "content-type": cache.get(k)![1] } }) : undefined),
      put: async (k: string, r: Response) => void cache.set(k, [new Uint8Array(await r.arrayBuffer()), r.headers.get("content-type") ?? ""]),
      delete: async (k: string) => cache.delete(k),
    }) });
  });
  afterEach(() => (vi.unstubAllGlobals(), (disk.folder = null)));
  const memory = () => {
    const files: Record<string, string> = {}, bytes: Record<string, Uint8Array> = {};
    const s: Store = { name: "mem", list: async () => [...Object.keys(files), ...Object.keys(bytes)], read: async (n) => files[n] ?? null, write: async (n, t) => void (files[n] = t),
      readBytes: async (n) => bytes[n] ?? null, writeBytes: async (n, b) => void (bytes[n] = b), remove: async (n) => void (delete files[n], delete bytes[n]), url: async (n) => n };
    return Object.assign(s, { files, bytes });
  };
  /** A device: its own copy of device.ts (what it kept just now), its own saved state, its platform. Returns "run this step as it". */
  const device = async (platform: string) => {
    const ls = new Map<string, string>(), store = { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() };
    ls.set("utopia:storePlain", "1"); // these tests look at the folder's bytes: readable files (sealing is in storage-backends.test)
    vi.resetModules();
    const mod = await import("@utopia/device/device");
    vi.spyOn(mod.library, "syncSoon").mockImplementation(() => undefined as never); // rounds run when the test says
    return async (step: (d: typeof mod) => Promise<void>) => {
      os.OS = platform;
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
      await step(mod);
    };
  };
  const picked = (name: string, b: Uint8Array, uri = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" }))) => disk.pick.mockResolvedValueOnce({ canceled: false, assets: [{ name, size: b.length, uri }] });
  const tick = () => new Promise((r) => setTimeout(r));
  /** The device is on for three more days, with a round on each (a faked Date). */
  const days = async (library: { daySeen(): void }, round: () => Promise<unknown> = async () => undefined) => { for (let i = 0; i < 3; i++) { vi.setSystemTime(Date.now() + 864e5); library.daySeen(); await tick(); await round(); } };

  it("a file that no backup held says so after a restore, not that another device added it", async () => {
    const a = await device("ios"), pkg = parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8"))), ref = "media:f-audio-loop-0123456789abcdef.m4a";
    let text = "";
    await a(async ({ library }) => {
      library.install(pkg);
      library.save("audio-loop", { sounds: [{ id: "a", name: "Rec", uri: ref, times: 1, on: true }] });
      text = (await import("@utopia/device/backup")).backupText();
    });
    const b = await device("ios");
    await b(async () => {
      const m = await import("@utopia/device/backup");
      m.restoreBackup(m.parseBackup(text), "replace");
      const { modelUri } = await import("@utopia/native/device");
      await expect(modelUri(ref)).rejects.toThrow("wasn't in the backup you restored");
    });
  });

  it("a device whose clock is days ahead: the inbox says so, once", async () => {
    disk.folder = memory();
    const web = await device("web"), phone = await device("ios"), pkg = parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8"))), title = "Your devices' clocks disagree";
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.now();
    await web(async ({ library }) => {
      await library.syncFolder(); // a first round has no base: what it holds is filled in as old, not as edits
      vi.setSystemTime(now + 3 * 864e5);
      library.install(pkg);
      library.save("audio-loop", { sounds: [{ id: "a", name: "Rain", uri: "x", times: 1, on: true }] });
      await library.syncFolder();
    });
    vi.setSystemTime(now);
    await phone(async ({ library }) => {
      await library.syncFolder();
      await library.syncFolder();
      expect(library.inbox().filter((n) => n.title === title)).toHaveLength(1);
      expect(library.inbox().find((n) => n.title === title)!.body).toMatch(/7\d h ahead/);
    });
    vi.useRealTimers();
  });

  it("a sound added on the web plays on a phone; the same sound on both is one file; removing it cleans up", async () => {
    const f = (disk.folder = memory()), rain = new TextEncoder().encode("the sound of rain"), n = `f-audio-loop-${sum(rain)}.mp3`, ref = `media:${n}`, onPhone = `file:///docs/${n}`;
    const pkg = parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")));
    const sounds = (...ids: string[]) => ({ sounds: ids.map((id) => ({ id, name: "Rain", uri: ref, times: 1, on: true })) });
    const web = await device("web"), phone = await device("ios");

    await web(async ({ library, native }) => { // kept in the browser, then in the folder (before the data naming it)
      library.install(pkg);
      picked("Rain.mp3", rain);
      expect(await native("pickFile", { keep: false }, "audio-loop")).toEqual({ name: "Rain.mp3", size: rain.length, uri: ref });
      library.save("audio-loop", sounds("a"));
      await library.syncFolder();
    });
    expect(f.bytes[n]).toEqual(rain);
    expect(f.files["audio-loop.data.json"]).toContain(ref);

    await phone(async ({ library, native }) => {
      await library.syncFolder();
      expect(library.data("audio-loop")).toEqual(sounds("a"));
      expect(disk.fs.has(onPhone)).toBe(false); // nothing downloaded until it's played
      await native("play", ref);
      expect([m.player!.uri, disk.fs.get(onPhone)]).toEqual([onPhone, rain]);
      disk.fs.set("file:///cache/Rain copy.mp3", rain); // the same sound picked on the phone: the same name
      picked("Rain copy.mp3", rain, "file:///cache/Rain copy.mp3");
      expect(await native("pickFile", { keep: false }, "audio-loop")).toMatchObject({ uri: ref });
      library.save("audio-loop", sounds("a", "b"));
      await library.syncFolder();
    });
    expect(Object.keys(f.bytes)).toEqual([n]); // one file

    vi.useFakeTimers({ toFake: ["Date"] });
    await web(async ({ library }) => {
      await library.syncFolder();
      library.save("audio-loop", sounds("b"));
      await library.syncFolder();
      expect(f.bytes[n]).toEqual(rain); // b still names it
      library.save("audio-loop", sounds());
      await library.syncFolder();
      expect(f.bytes[n]).toEqual(rain); // named by nothing, for the first time
      await days(library, () => library.syncFolder());
      expect(f.bytes[n]).toBeUndefined();
      expect(cache.size).toBe(1); // History holds the version with b: a restore still plays here
    });
    await phone(async ({ library }) => {
      await library.syncFolder();
      expect([library.data("audio-loop"), disk.fs.has(onPhone)]).toEqual([sounds(), true]); // History again
      library.remove("audio-loop");
      expect(disk.fs.has(onPhone)).toBe(true); // Recently removed keeps its files for 30 days, so a restore plays
      library.emptyTrash();
      await days(library);
      expect(disk.fs.has(onPhone)).toBe(false);
    });
    await web(async ({ library }) => (library.remove("audio-loop"), library.emptyTrash(), await days(library), expect(cache.size).toBe(0)));
    vi.useRealTimers();
  });

  it("with sync on, a sound goes sealed to the storage you picked and the relay carries only its name", async () => {
    const f = (disk.folder = memory()), rain = new TextEncoder().encode("the sound of rain"), n = `f-audio-loop-${sum(rain)}.mp3`, ref = `media:${n}`, onPhone = `file:///docs/${n}`;
    const relay: { rev: number; blob?: string } = { rev: 0 }, sent: string[] = [], real = globalThis.fetch;
    vi.stubGlobal("fetch", async (u: string | URL | Request, init?: RequestInit) => { // scripts/relay.mts in memory
      if (!String(u).startsWith("https://relay.test/")) return real(u, init);
      if (init?.method !== "PUT") return new Response(JSON.stringify(relay));
      sent.push(String(init.body));
      const { rev, blob } = JSON.parse(String(init.body));
      if (rev !== relay.rev) return new Response("", { status: 409 });
      Object.assign(relay, { rev: rev + 1, blob });
      return new Response(JSON.stringify({ rev: rev + 1 }));
    });
    const pkg = parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")));
    const web = await device("web"), phone = await device("ios"), on = { relay: "https://relay.test", code: "abcd-efgh-ijkl" };
    await web(async ({ library, native }) => {
      library.setSync(on);
      library.install(pkg);
      picked("Rain.mp3", rain);
      await native("pickFile", { keep: false }, "audio-loop");
      library.save("audio-loop", { sounds: [{ id: "a", name: "Rain", uri: ref, times: 1, on: true }] });
      await library.syncRelay();
    });
    expect(Object.keys(f.bytes)).toEqual([expect.stringMatching(/^u-[0-9a-f]{32}\.bin$/)]); // sealed, no plain copy
    expect(Buffer.from(Object.values(f.bytes)[0]).includes(Buffer.from(rain))).toBe(false);
    expect(sent.join("").length).toBeLessThan(200_000);
    await phone(async ({ library, native }) => {
      library.setSync(on);
      await library.syncRelay();
      expect(disk.fs.has(onPhone)).toBe(false); // nothing fetched until it's played
      await native("play", ref);
      expect([m.player!.uri, disk.fs.get(onPhone)]).toEqual([onPhone, rain]);
      await library.syncRelay();
    });
    expect(Object.keys(f.bytes)).toHaveLength(1); // already there: not sent again
    vi.useFakeTimers({ toFake: ["Date"] });
    await web(async ({ library }) => {
      await library.syncRelay();
      library.save("audio-loop", { sounds: [] });
      library.remove("audio-loop");
      await library.syncRelay();
      await days(library, () => library.syncRelay());
    });
    expect(Object.keys(f.bytes)).toEqual([]); // named by nothing: gone from the store
    vi.useRealTimers();
  });

  it("a sound kept just now, not saved yet, outlives a round that clears its name; a later round clears it if it never was", async () => {
    const f = (disk.folder = memory()), web = await device("web"), waves = new TextEncoder().encode("waves"), n = `f-audio-loop-${sum(waves)}.mp3`;
    await web(async ({ library, native }) => {
      library.install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8"))));
      picked("Waves.mp3", waves);
      await native("pickFile", { keep: false }, "audio-loop");
      library.save("audio-loop", { sounds: [{ id: "a", uri: `media:${n}` }] });
      await library.syncFolder();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 61_000);
      library.save("audio-loop", { sounds: [] }); // removed, then picked again; a round runs before the app saves it
      picked("Waves.mp3", waves);
      await native("pickFile", { keep: false }, "audio-loop");
      await library.syncFolder();
      expect([f.bytes[n], cache.size]).toEqual([waves, 1]);
      vi.setSystemTime(Date.now() + 61_000);
      await library.syncFolder();
      expect([f.bytes[n], cache.size]).toEqual([waves, 1]); // a minute is not enough
      await days(library, () => library.syncFolder());
      expect([f.bytes[n], cache.size]).toEqual([undefined, 0]);
      vi.useRealTimers();
    });
  });

  it("dropFile frees a sound once nothing here names it; over 25 MB is refused; older web sounds play where they were added", async () => {
    const web = await device("web"), waves = new TextEncoder().encode("waves"), ref = `media:f-audio-loop-${sum(waves)}.mp3`;
    await web(async ({ library, native }) => {
      library.install(parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8"))));
      picked("Waves.mp3", waves);
      picked("Waves.mp3", waves);
      expect(await native("pickFile", { keep: false }, "audio-loop")).toMatchObject({ uri: ref });
      await native("pickFile", { keep: false }, "audio-loop");
      library.save("audio-loop", { sounds: [{ id: "a", uri: ref }, { id: "b", uri: ref }] });
      vi.useFakeTimers();
      await native("dropFile", ref); // the app drops a, then saves
      library.save("audio-loop", { sounds: [{ id: "b", uri: ref }] });
      await vi.advanceTimersByTimeAsync(2000);
      expect(cache.size).toBe(1); // b still plays
      await native("dropFile", { uri: ref });
      library.save("audio-loop", { sounds: [] });
      await vi.advanceTimersByTimeAsync(2000);
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ["Date"] });
      await days(library);
      expect(cache.size).toBe(0);
      vi.useRealTimers();
      await expect(native("play", ref)).rejects.toThrow("choose where photos and files live");
      disk.folder = memory();
      await expect(native("play", ref)).rejects.toThrow("hasn't reached mem yet");
      picked("Long.mp3", new Uint8Array(25 * 2 ** 20 + 1));
      await expect(native("pickFile", { keep: false }, "audio-loop")).rejects.toThrow("over 25 MB");
      cache.set("https://utopia.test/__media/k2x9abc", [waves, "audio/mpeg"]); // an older web sound: by id, this browser only
      await native("play", "media:k2x9abc");
      expect(m.player!.uri).toMatch(/^blob:/);
      cache.clear();
      await expect(native("play", "media:k2x9abc")).rejects.toThrow("isn't on this device any more");
    });
  });
});

describe("a phone's full disk", () => {
  it("doesn't throw at whoever saved: it reaches the listener that shows the banner", async () => {
    os.OS = "ios";
    const { library } = await import("@utopia/device/device");
    const { onSaveFailed } = await import("@utopia/sync/storage");
    const ls = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem: () => { throw new Error("database or disk is full"); }, removeItem: () => {} } });
    const seen: unknown[] = [], off = onSaveFailed((e) => seen.push(e));
    expect(() => library.save("notes", { pages: [] })).not.toThrow();
    expect(seen.map(String).join()).toMatch(/disk is full/);
    off();
    Object.defineProperty(globalThis, "localStorage", ls!);
  });
});

describe("battery and network for workflow triggers", () => {
  it("reads the battery on a phone and in a browser with the Battery API, and says null without it; the network from the browser", async () => {
    const { power, net, onPower, onNet } = await import("@utopia/device/device");
    os.OS = "ios";
    expect(await power()).toEqual({ level: 42, charging: true }); // full and plugged in
    os.OS = "web";
    const nav = globalThis.navigator as unknown as Record<string, unknown>, had = Object.getOwnPropertyDescriptor(nav, "onLine");
    onTestFinished(() => { delete nav.getBattery; delete nav.connection; if (had) Object.defineProperty(nav, "onLine", had); else delete nav.onLine; os.OS = "web"; });
    delete nav.getBattery;
    expect(await power()).toBeNull();
    expect(() => onPower(() => undefined)()).not.toThrow(); // nothing to listen to either
    const b = Object.assign(new EventTarget(), { level: 0.15, charging: false });
    nav.getBattery = async () => b;
    expect(await power()).toEqual({ level: 15, charging: false });
    const win = new EventTarget(); // the page: node has no window events
    vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
    vi.stubGlobal("removeEventListener", win.removeEventListener.bind(win));
    onTestFinished(() => void vi.unstubAllGlobals());
    const heard: string[] = [], stop = onPower(() => heard.push("power")), stopNet = onNet(() => heard.push("net"));
    await Promise.resolve();
    b.dispatchEvent(new Event("chargingchange"));
    win.dispatchEvent(new Event("offline"));
    stop(), stopNet();
    b.dispatchEvent(new Event("levelchange"));
    win.dispatchEvent(new Event("online"));
    expect(heard).toEqual(["power", "net"]);
    Object.defineProperty(nav, "onLine", { configurable: true, get: () => false });
    expect(await net()).toEqual({ online: false, wifi: false });
    Object.defineProperty(nav, "onLine", { configurable: true, get: () => true });
    nav.connection = { type: "wifi" };
    expect(await net()).toEqual({ online: true, wifi: true });
  });
});
