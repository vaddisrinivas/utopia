// Device features: forged apps use them end to end (fake phone), and the real bridge calls the right platform APIs.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { gate, parsePackage } from "../src/utopia/package";
import { AppRuntime } from "../src/utopia/runtime";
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
    await fire(rt, "look", { code: "0123456789" });
    expect(device.calls.at(-1)).toEqual(["openUrl", "https://www.google.com/search?q=0123456789"]);
    expect(rt.failures).toEqual([]);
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
});

// --- the real bridge, web branch (jsdom) and phone branch (mocked platform) ---
const os = vi.hoisted(() => ({ OS: "web" }));
const m = vi.hoisted(() => ({
  player: null as null | Record<string, any>, haptic: vi.fn(), play: vi.fn(), event: vi.fn(async () => ({ action: "saved" })), clip: vi.fn(async () => true), speak: vi.fn(), schedule: vi.fn(async () => "n1"), copy: vi.fn(),
}));
const open = vi.hoisted(() => vi.fn());
vi.mock("react-native", () => ({ Platform: os, AppState: { addEventListener: () => ({ remove() {} }) }, Share: { share: vi.fn(async () => ({})) }, Linking: { openURL: open }, Alert: { alert: (_t: string, _m: unknown, b: { onPress: () => void }[]) => b[0].onPress() } }));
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
vi.mock("expo-battery", () => ({ getBatteryLevelAsync: async () => 0.42 }));
vi.mock("expo-calendar/legacy", () => ({ createEventInCalendarAsync: m.event }));
vi.mock("expo-contacts/legacy", () => ({ presentContactPickerAsync: async () => ({ name: "Ada", phoneNumbers: [{ number: "+1 555" }], emails: [] }) }));
vi.mock("expo-local-authentication", () => ({ hasHardwareAsync: async () => true, isEnrolledAsync: async () => true, authenticateAsync: async () => ({ success: true }) }));
vi.mock("expo-camera", () => ({ Camera: { requestCameraPermissionsAsync: async () => ({ granted: true }) }, CameraView: { onModernBarcodeScanned: (f: (e: { data: string }) => void) => (setTimeout(() => f({ data: "QR!" })), { remove() {} }), launchScanner: async () => {}, dismissScanner: async () => {} } }));
vi.mock("expo-speech-recognition", () => {
  const l: Record<string, (e: unknown) => void> = {};
  return { ExpoSpeechRecognitionModule: { isRecognitionAvailable: () => true, requestPermissionsAsync: async () => ({ granted: true }), addListener: (n: string, f: (e: unknown) => void) => ((l[n] = f), { remove() {} }), start: () => setTimeout(() => (l.result({ results: [{ transcript: "buy milk" }] }), l.end(null))) } };
});
vi.mock("expo-notifications", () => ({ setNotificationHandler: () => {}, requestPermissionsAsync: async () => ({ granted: true }), scheduleNotificationAsync: m.schedule, SchedulableTriggerInputTypes: { DATE: "date" } }));
vi.mock("expo-image-picker", () => ({ requestCameraPermissionsAsync: async () => ({ granted: true }), launchCameraAsync: async () => ({ canceled: false, assets: [{ uri: "file:///cache/pick.jpg" }] }), launchImageLibraryAsync: async () => ({ canceled: true }) }));
vi.mock("expo-file-system", () => ({ Paths: { document: "file:///docs", cache: "file:///cache" }, File: class { uri: string; constructor(...p: string[]) { this.uri = p.join("/"); } copy = m.copy; } }));
vi.mock("expo-sharing", () => ({}));
vi.mock("expo-document-picker", () => ({}));

describe("native bridge", () => {
  beforeEach(() => vi.clearAllMocks());
  const load = () => import("../src/utopia/device").then((d) => d.native);

  it("links carry an app and its data, compressed, and old links still open", async () => {
    os.OS = "ios";
    const { linkFor, fromLink } = await import("../src/utopia/device");
    const pkg = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
    const data = { habits: [{ id: "a", name: "Run", done: true }] };
    expect(linkFor(pkg).length).toBeLessThan(JSON.stringify(pkg).length / 2);
    expect(fromLink(linkFor(pkg)).pkg.utopia.id).toBe("habits");
    expect(fromLink(linkFor(pkg, data)).data).toEqual(data);
    const old = `x/open#${Buffer.from(JSON.stringify(pkg)).toString("base64url")}`;
    expect(fromLink(old).pkg.name).toBe(pkg.name);
  });

  it("on a phone: haptics, clipboard, speech, steps, location, camera photo kept, dated reminder", async () => {
    os.OS = "ios";
    const native = await load();
    await native("haptic", undefined);
    expect(m.haptic).toHaveBeenCalled();
    await native("clipboard", "hi");
    expect(m.clip).toHaveBeenCalledWith("hi");
    await native("speak", "hello");
    expect(m.speak).toHaveBeenCalledWith("hello");
    expect(await native("steps", undefined)).toBe(812);
    expect(await native("location", undefined)).toEqual({ lat: 51.50073, lng: -0.12463 });
    expect(await native("pickImage", { camera: true })).toMatch(/^file:\/\/\/docs\/photo-\d+\.jpg$/);
    expect(m.copy).toHaveBeenCalled();
    const at = tomorrow();
    expect(await native("notify", { title: "Water", at })).toBe(new Date(`${at}T09:00`).toISOString());
    expect(m.schedule).toHaveBeenCalledWith({ content: { title: "Water", body: "" }, trigger: { type: "date", date: new Date(`${at}T09:00`) } });
    expect(await native("notify", { at: "2020-01-01" })).toBe("past");
    await expect(native("teleport", undefined)).rejects.toThrow(/Unknown native/);
  });

  it("on a phone: voice, scan, contacts, calendar, Face ID, compass, battery, intents", async () => {
    os.OS = "ios";
    const native = await load();
    expect(await native("dictate", undefined)).toBe("buy milk");
    expect(await native("record", undefined)).toBe("recording");
    expect(await native("record", undefined)).toMatch(/^file:\/\/\/docs\/file-\d+\.m4a$/);
    await native("play", "file:///docs/x.m4a");
    expect(m.play).toHaveBeenCalled();
    expect(await native("scan", undefined)).toBe("QR!");
    expect(await native("pickContact", undefined)).toEqual({ name: "Ada", phone: "+1 555", email: "" });
    expect(await native("addEvent", { title: "Dentist", at: "2030-01-02T10:00", minutes: 30 })).toBe("added");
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
    const { native, minutesOf, loopEndsAt } = await import("../src/utopia/device");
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
    vi.advanceTimersByTime(5000);
    expect(shown).toEqual(["Soon"]);
    expect(m.schedule).not.toHaveBeenCalled();
    vi.useRealTimers();
    await expect(native("steps", undefined)).rejects.toThrow(/isn't available/);
  });
});

describe("workflows move new items between apps you opted in", () => {
  const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  it("adds to the target app, notes it in the inbox, respects opt-in, and stops loops", async () => {
    os.OS = "ios";
    const { library } = await import("../src/utopia/device");
    const { startFlows } = await import("../src/utopia/flows");
    const m = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } });
    const notes = load("notes"), money = load("money");
    [notes, money].forEach((p) => library.install(p));
    library.save("workflows", { flows: [
      { id: "f1", name: "Spend → note", on: "money/expenses", then: "notes/pages", item: { title: "Spent {amount}", body: "{note}" } },
      { id: "f2", name: "Loop", on: "notes/pages", then: "money/expenses", item: { amount: "1" } },
    ] } as never);
    const stop = startFlows();
    const before = library.data("notes")?.pages ?? (await import("../src/utopia/package")).initialData(notes).pages;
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
    const { library } = await import("../src/utopia/device");
    const { widget, drop, dropTargets } = await import("../src/utopia/home");
    const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
    const money = load("money"), notes = load("notes");
    [money, notes].forEach((p) => library.install(p));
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
