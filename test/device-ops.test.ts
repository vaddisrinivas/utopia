// The device features of ADR 0154: what each op refuses, asks for and hands to the phone, with the phone's modules faked. The native halves are not run here.
import { beforeEach, describe, expect, it, vi } from "vitest";

const os = vi.hoisted(() => ({ OS: "web", Version: 34 }));
const lock = vi.hoisted(() => ({ on: false }));
const mod = vi.hoisted(() => ({ alarms: vi.fn(() => "alarm"), alarmSet: vi.fn(async () => undefined), alarmCancel: vi.fn(async () => undefined), alarmIds: vi.fn(async () => ["clock:wake", "other:x"]), preview: vi.fn(async () => undefined), decodeAudio: vi.fn(async () => ({ uri: "file:///c/p.pcm", sampleRate: 44100 })) }));
const N = vi.hoisted(() => ({ requestPermissionsAsync: vi.fn(async () => ({ granted: true })), scheduleNotificationAsync: vi.fn(async (_: unknown) => "x"), dismissNotificationAsync: vi.fn(async () => undefined), setNotificationChannelAsync: vi.fn(), requestExactAlarmPermissionsAsync: vi.fn(), AndroidImportance: { LOW: 2 } }));
const L = vi.hoisted(() => ({ on: false, fg: true, bg: true, start: vi.fn(), stop: vi.fn() }));
const bat = vi.hoisted(() => ({ level: 0.9 }));
const net = vi.hoisted(() => ({ get: vi.fn(async (_url: string): Promise<Response> => new Response("")), apps: [] as string[] }));
const remind = vi.hoisted(() => vi.fn(async () => "id"));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { ...os, get OS() { return os.OS; }, get Version() { return os.Version; }, select: (o: Record<string, unknown>) => o[os.OS] ?? o.default }, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-notifications", () => N);
vi.mock("expo-battery", () => ({ BatteryState: { CHARGING: 2, FULL: 3 }, getBatteryLevelAsync: async () => bat.level, getBatteryStateAsync: async () => 1, isLowPowerModeEnabledAsync: async () => false }));
vi.mock("expo-location", () => ({ Accuracy: { High: 4, Balanced: 3, Low: 2 }, ActivityType: { Fitness: 3 }, requestForegroundPermissionsAsync: async () => ({ granted: L.fg }), requestBackgroundPermissionsAsync: async () => ({ granted: L.bg }), hasStartedLocationUpdatesAsync: async () => L.on,
  startLocationUpdatesAsync: async (...a: unknown[]) => { L.on = true; L.start(...a); }, stopLocationUpdatesAsync: async () => { L.on = false; L.stop(); } }));
vi.mock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), isLocked: () => lock.on }));
vi.mock("@utopia/runtime/shut", async (orig) => ({ ...(await orig<object>()), isLocked: () => lock.on }));
vi.mock("@utopia/net/fetch", async (orig) => ({ ...(await orig<object>()), netFetch: (app: string) => (u: string) => (net.apps.push(app), net.get(u)) }));
vi.mock("@utopia/native/reminders", async (orig) => ({ ...(await orig<object>()), remind }));

const { natives, NATIVE } = await import("@utopia/native/registry");
await import("@utopia/native/catalog");
const { driver } = await import("@utopia/native/deviceModule");
const { library } = await import("@utopia/device/device");
const { release } = await import("@utopia/util/held");
const { emitRemoved } = await import("@utopia/util/removed");
const { gate } = await import("@utopia/runtime/package");
const run = async (kind: string, a: Record<string, unknown> = {}, app = "t") => natives.get(kind)!.run!({ kind, args: a, a, text: "", web: os.OS === "web", app });
const store = new Map<string, Response>(), saved = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k), key: (i: number) => [...saved.keys()][i] ?? null, get length() { return saved.size; } });
beforeEach(() => {
  vi.clearAllMocks();
  saved.clear();
  Object.assign(os, { OS: "web", Version: 34 });
  Object.assign(L, { on: false, fg: true, bg: true });
  lock.on = false; bat.level = 0.9; net.apps.length = 0; store.clear();
  driver.device = () => (os.OS === "web" ? null : (mod as never));
  vi.spyOn(library, "get").mockImplementation(((id: string) => ({ name: `App ${id}`, utopia: { id } })) as never);
  vi.stubGlobal("location", { origin: "https://utopia.test" });
  vi.stubGlobal("caches", { open: async () => ({ put: async (k: string, r: Response) => void store.set(k, r), match: async (k: string) => store.get(k)?.clone(), delete: async (k: string | { url: string }) => store.delete(typeof k === "string" ? k : k.url), keys: async () => [...store.keys()].map((url) => ({ url })) }) });
});

it("every op is off until the app names its permission", () => {
  const meta = { v: 1 as const, id: "x", permissions: [] };
  for (const [k, p] of Object.entries({ liveStart: "notify", alarmSet: "notify", trackStart: "location", healthWrite: "health", mapRegionAdd: "web", packInstall: "web", docOpen: "files", transcribe: "microphone", contactsExport: "contacts", nfcWrite: "nfc" })) {
    expect(gate(meta, k, {}), k).toBe(`needs a permission: ${p}`);
    expect(gate({ ...meta, permissions: [p] as never }, k, {}), k).toBeNull();
  }
  expect([NATIVE.visionAsk, NATIVE.graphLayout]).toEqual([null, null]);
});

describe("a live status", () => {
  it("on Android is one quiet notification, changed in place, and ends after a restart too", async () => {
    os.OS = "android";
    await run("liveStart", { id: "oven", title: "Roast", progress: 0.1 }, "kitchen");
    await run("liveUpdate", { id: "oven", progress: 7 }, "kitchen");
    expect(N.requestPermissionsAsync).toHaveBeenCalled();
    expect(N.scheduleNotificationAsync).toHaveBeenLastCalledWith(expect.objectContaining({ identifier: "kitchen:oven", trigger: { channelId: "utopia-live" }, content: expect.objectContaining({ title: "Roast", body: "100%", sticky: true }) }));
    saved.set("utopia:live:kitchen", saved.get("utopia:live:kitchen")!.replace("oven", "before")); // as another start of Utopia finds it
    expect(await run("liveEnd", { id: "before" }, "kitchen")).toBe(true);
    expect(N.dismissNotificationAsync).toHaveBeenCalledWith("kitchen:before");
  });
  it("says so when notifications are off, and shows a locked app's name only", async () => {
    os.OS = "android";
    N.requestPermissionsAsync.mockResolvedValueOnce({ granted: false });
    await expect(run("liveStart", { title: "Secret" })).rejects.toThrow("Allow this for Utopia in your device or browser settings: notifications.");
    lock.on = true;
    await run("liveStart", { title: "Secret", body: "words" });
    expect(JSON.stringify(N.scheduleNotificationAsync.mock.calls)).not.toMatch(/Secret|words/);
  });
  it("can't be changed before it is started, nor by another app", async () => {
    os.OS = "android";
    await run("liveStart", { id: "a", title: "T" }, "one");
    await expect(run("liveUpdate", { id: "a", title: "U" }, "two")).rejects.toThrow("isn't running");
    expect(await run("liveEnd", { id: "a" }, "two")).toBe(false);
  });
});

describe("alarms", async () => {
  const { alarmTime, weekdaysOf } = await import("@utopia/native/alarm");
  const now = new Date(2026, 11, 14, 8, 0); // a Monday
  it("a clock time is the next one; with days, the first of those days", () => {
    expect(new Date(alarmTime("07:30", [], now)).getDate()).toBe(15);
    expect(new Date(alarmTime("09:00", [], now)).getDate()).toBe(14);
    expect(new Date(alarmTime("07:30", weekdaysOf(["fri", 1]), now)).getDate()).toBe(18);
    expect(weekdaysOf(["Mon", "wednesday", 5, "x", 9])).toEqual([1, 3, 5]);
    for (const bad of ["soon", "25:10", ""]) expect(() => alarmTime(bad, [], now)).toThrow("needs a time");
    expect(() => alarmTime("2020-01-01T07:00", [], now)).toThrow("has passed");
  });
  it("goes to the phone's alarm clock under the app's own name, after asking for notifications", async () => {
    os.OS = "android";
    const at = Date.now() + 9 * 86_400_000;
    expect(await run("alarmSet", { id: "wake", at, title: "Wake" }, "clock")).toEqual({ id: "wake", at, mode: "alarm" });
    expect(mod.alarmSet).toHaveBeenCalledWith("clock:wake", at, "Wake", []);
    N.requestPermissionsAsync.mockResolvedValueOnce({ granted: false });
    await expect(run("alarmSet", { at })).rejects.toThrow("Allow this for Utopia in your device or browser settings: notifications.");
    mod.alarms.mockReturnValueOnce("denied");
    await expect(run("alarmSet", { at })).rejects.toThrow("Alarms & reminders");
    expect(N.requestExactAlarmPermissionsAsync).toHaveBeenCalledOnce();
    expect(mod.alarmSet).toHaveBeenCalledOnce();
  });
  it("without one it is a reminder, and says so", async () => {
    expect(await run("alarmSet", { at: "07:30", title: "Up", days: ["mon"] })).toMatchObject({ mode: "notification" });
    expect(remind).toHaveBeenCalledWith(expect.objectContaining({ id: "alarm-alarm", title: "Up", repeat: ["mon"], urgency: "urgent" }), "t");
  });
  it("a removed app's alarms go, and only its own", async () => {
    os.OS = "android";
    emitRemoved("clock");
    await vi.waitFor(() => expect(mod.alarmCancel).toHaveBeenCalledWith("clock:wake"));
    expect(mod.alarmCancel).toHaveBeenCalledOnce();
  });
});

describe("recording a route", async () => {
  const T = await import("@utopia/runner/track"), O = await import("@utopia/native/trackOps");
  const fix = (i: number) => ({ coords: { latitude: 51.5 + i * 0.001, longitude: -0.12, altitude: 10, accuracy: 5 }, timestamp: 1_800_000_000_000 + i * 10_000 });
  it("follows the battery, unless an app asked for more", () => {
    expect(T.trackPlan({ level: 0.9, charging: false }).accuracy).toBe("high");
    expect(T.trackPlan({ level: 0.9, charging: false, saver: true }).accuracy).toBe("balanced");
    expect(T.trackPlan({ level: 0.4, charging: false }, ["low", "high"]).accuracy).toBe("high");
    expect(T.trackPlan({ level: 0.03, charging: false }).stop).toBe(true);
    expect(T.trackPlan({ level: 0.03, charging: true }).stop).toBe(false);
  });
  it("two apps record at once: each has its own route, and the phone stops only after the second", async () => {
    os.OS = "android";
    expect(await run("trackStart", { name: "Run" }, "run")).toBe("recording");
    await run("trackStart", {}, "walk");
    await T.wake(Array.from({ length: 1201 }, (_, i) => fix(i)));
    const one = (await run("trackStop", { max: 10 }, "run")) as { points: number; meters: number; route: unknown[]; gpx: string; name: string };
    expect(one).toMatchObject({ points: 1201, name: "Run", seconds: 12_000 });
    expect(Math.abs(one.meters - 133_434)).toBeLessThan(200);
    expect(one.route).toHaveLength(10);
    expect(one.gpx.match(/<trkpt/g)).toHaveLength(1201);
    expect(L.stop).not.toHaveBeenCalled();
    await expect(run("trackStop", {}, "run")).rejects.toThrow("No route");
    expect(await run("trackRoute", {}, "walk")).toMatchObject({ points: 1201, recording: true });
    await run("trackStop", {}, "walk");
    expect(L.stop).toHaveBeenCalledOnce();
    expect([...saved.keys()].filter((k) => k.startsWith("utopia:track:"))).toEqual([]);
  });
  it("an almost empty battery stops it and keeps the route; losing the permission stops it too", async () => {
    os.OS = "android";
    await run("trackStart", {}, "run");
    bat.level = 0.04;
    await T.wake([fix(0), fix(1)]);
    expect(await run("trackRoute", {}, "run")).toMatchObject({ points: 2, recording: false, note: "Stopped to save the battery" });
    bat.level = 0.9;
    await run("trackStart", {}, "run");
    release("run", "location");
    await vi.waitFor(() => expect(L.on).toBe(false));
  });
  it("refused: no location, or a locked app", async () => {
    os.OS = "ios"; L.bg = false;
    await expect(run("trackStart")).rejects.toThrow("Set Location to Always");
    lock.on = true;
    await expect(run("trackStart")).rejects.toThrow("App t is locked");
    expect(L.start).not.toHaveBeenCalled();
  });
  it("a browser that refuses says so, and leaves nothing", async () => {
    vi.stubGlobal("navigator", { geolocation: { watchPosition: (_: unknown, no: (e: { code: number }) => void) => (setTimeout(() => no({ code: 1 })), 1), clearWatch: vi.fn() } });
    await expect(run("trackStart")).rejects.toThrow("turned off for this page");
    expect(T.trackOf("t")).toBeNull();
  });
  it("a poor fix isn't distance, and a thinned route keeps its ends", () => {
    const p = [0, 1, 2, 3].map((i) => ({ ...T.pointOf(fix(i)), ...(i === 1 && { lat: 60, acc: 900 }) }));
    expect(O.summary(p).meters).toBe(Math.round(O.metres(p[0], p[3])));
    expect(O.thin(p, 2)).toEqual([p[0], p[3]]);
  });
});

describe("writing health data", async () => {
  const H = await import("@utopia/native/healthWrite"), now = new Date("2026-12-14T08:00:00Z");
  it("refuses what can't be right", () => {
    for (const a of [{ type: "weight", value: 0 }, { type: "weight" }, { type: "heartRate", value: 900 }, { type: "sleep" }, { type: "weight", value: 70, at: "2027-01-01" }, { type: "weight", value: 70, at: "soon" }, { type: "workout", minutes: 9999 }, { type: "mood", value: 1 }]) expect(() => H.entryOf(a, now), JSON.stringify(a)).toThrow();
  });
  it("Android: asks for that one kind, then writes the record as typed in, not measured", async () => {
    os.OS = "android";
    const HC = { initialize: async () => true, getGrantedPermissions: async () => [], requestPermission: vi.fn(async (l: unknown[]) => l), insertRecords: vi.fn(), openHealthConnectSettings: vi.fn(), ExerciseType: { RUNNING: 56, OTHER_WORKOUT: 0 }, RecordingMethod: { RECORDING_METHOD_MANUAL_ENTRY: 3 } };
    H.driver.connect = () => HC as never;
    await run("healthWrite", { type: "height", value: 180, at: "2026-12-14T07:00:00Z" });
    expect(HC.requestPermission).toHaveBeenCalledWith([{ accessType: "write", recordType: "Height" }]);
    expect(HC.insertRecords).toHaveBeenCalledWith([{ recordType: "Height", metadata: { recordingMethod: 3 }, time: "2026-12-14T07:00:00.000Z", height: { value: 1.8, unit: "meters" } }]);
    HC.requestPermission.mockResolvedValueOnce([]);
    await expect(run("healthWrite", { type: "workout", minutes: 30, kind: "running" })).rejects.toThrow("Health Connect");
    expect(HC.insertRecords).toHaveBeenCalledOnce();
  });
  it("iPhone: a refusal is said, a run is a run", async () => {
    os.OS = "ios";
    let status = 1;
    const HK = { isHealthDataAvailable: () => true, requestAuthorization: vi.fn(), authorizationStatusFor: () => status, AuthorizationStatus: { sharingAuthorized: 2 }, WorkoutActivityType: { running: 37, other: 3000 }, saveWorkoutSample: vi.fn() };
    H.driver.kit = () => HK as never;
    await expect(run("healthWrite", { type: "workout", minutes: 30, kind: "Running" })).rejects.toThrow("Turn this on for Utopia in Health");
    status = 2;
    await run("healthWrite", { type: "workout", minutes: 30, kind: "Running" });
    expect(HK.saveWorkoutSample).toHaveBeenCalledWith(37, [], expect.any(Date), expect.any(Date));
  });
  it("elsewhere it says who can", async () => { await expect(run("healthWrite", { type: "weight", value: 70 })).rejects.toThrow("Only iPhone, iPad and Android"); });
});

describe("saved map parts", async () => {
  const R = await import("@utopia/native/regions");
  const paris = { name: "Paris", bounds: [2.3, 48.8, 2.4, 48.9], tiles: "https://maps.example.com/{z}/{x}/{y}.png", attribution: "© Example", minZoom: 10, maxZoom: 12 };
  it("refuses openstreetmap.org, a bad box and too much, before fetching anything", async () => {
    for (const [a, why] of [[{ tiles: "https://tile.openstreetmap.org/{z}/{x}/{y}.png" }, "don't allow"], [{ bounds: [3, 48, 2, 49] }, "bounds"], [{ bounds: [-20, 30, 40, 70], maxZoom: 14 }, "is the most"], [{ tiles: "http://x/{z}/{x}/{y}" }, "tiles"], [{ attribution: "" }, "attribution"]] as const) await expect(run("mapRegionAdd", { ...paris, ...a }), why).rejects.toThrow(why);
    expect(net.get).not.toHaveBeenCalled();
  });
  it("fetches through the app's own gate, keeps every tile, and gives them back per app", async () => {
    net.get.mockImplementation(async () => new Response("png"));
    const r = (await run("mapRegionAdd", paris, "trip")) as { tiles: number; bytes: number; dir: string };
    expect(net.get).toHaveBeenCalledTimes(r.tiles);
    expect(r.tiles).toBe(R.tileCount([2.3, 48.8, 2.4, 48.9], 10, 12));
    expect(r.bytes).toBe(3 * r.tiles);
    expect(new Set(net.apps)).toEqual(new Set(["trip"]));
    const key = String(net.get.mock.calls[0][0]).match(/com\/(.*)\.png/)![1];
    expect(Object.keys(await R.tileUrls(r.dir, [key, "10/0/0"]))).toEqual([key]);
    expect(await run("mapRegions", {}, "other")).toEqual([]);
    expect(await run("mapRegionRemove", { name: "Paris" }, "trip")).toBe(true);
    expect(store.size).toBe(0);
  });
  it("one tile refused: nothing is kept", async () => {
    net.get.mockImplementation(async () => new Response("no", { status: net.get.mock.calls.length > 3 ? 500 : 200 }));
    await expect(run("mapRegionAdd", paris, "trip")).rejects.toThrow("answered 500");
    expect(store.size).toBe(0);
    expect(await run("mapRegions", {}, "trip")).toEqual([]);
  });
});

describe("a document", async () => {
  const D = await import("@utopia/native/docView");
  it("a page or an SVG is never opened as Utopia's own page", () => {
    expect(D.inBrowser("application/pdf")).toBe(true);
    for (const m of ["text/html", "image/svg+xml", "application/xhtml+xml", ""]) expect(D.inBrowser(m)).toBe(false);
    expect(D.mimeOf("Report.DOCX?x=1")).toContain("wordprocessingml");
  });
  it("goes to the phone's viewer with its type", async () => {
    os.OS = "android";
    await run("docOpen", { uri: "file:///d/f-t-1.pdf" });
    expect(mod.preview).toHaveBeenCalledWith("file:///d/f-t-1.pdf", "application/pdf");
    driver.device = () => null;
    await expect(run("docOpen", { uri: "file:///d/a.pdf" })).rejects.toThrow("isn't available in this Utopia build");
  });
});

describe("a picture", async () => {
  const V = await import("@utopia/native/vision"), real = { ...V.eyes };
  beforeEach(() => void Object.assign(V.eyes, real));
  it("says what was found and names what this device can't find", async () => {
    Object.assign(V.eyes, { labels: async () => null, text: async () => "Total 12", barcodes: async () => [{ value: "978", format: "ean13" }] });
    expect(await run("visionAsk", { uri: "file:///p.jpg", ask: "How much?" })).toEqual({ text: "Total 12", barcodes: [{ value: "978", format: "ean13" }], missing: ["labels"], prompt: expect.stringMatching(/Total 12[\s\S]*978[\s\S]*Question: How much\?/) });
    await expect(run("visionAsk", { uri: "file:///p.jpg", tasks: "labels" })).rejects.toThrow("can't look at pictures that way");
    await expect(run("visionAsk", { uri: "https://x.com/p.jpg" })).rejects.toThrow("That is a web address");
  });
});

describe("a recording as text", async () => {
  const { joinPieces } = await import("@utopia/native/transcribe");
  const on: Record<string, (e: never) => void> = {}, STT = { isRecognitionAvailable: () => true, requestPermissionsAsync: async () => ({ granted: true }), getStateAsync: vi.fn(async () => "inactive"), start: vi.fn(), abort: vi.fn(), addListener: (k: string, f: (e: never) => void) => ((on[k] = f), { remove() {} }) }, gone = vi.fn();
  vi.doMock("expo-speech-recognition", () => ({ ExpoSpeechRecognitionModule: STT }));
  vi.doMock("expo-file-system", () => ({ File: class { exists = true; constructor(public uri: string) {} delete() { gone(this.uri); } } }));
  it("stays on the device, and the raw sound is deleted however it ends", async () => {
    os.OS = "android";
    const p = run("transcribe", { uri: "file:///r.m4a" });
    await vi.waitFor(() => expect(STT.start).toHaveBeenCalled());
    expect(STT.start).toHaveBeenCalledWith(expect.objectContaining({ requiresOnDeviceRecognition: true, audioSource: { uri: "file:///c/p.pcm", audioChannels: 1, sampleRate: 44100 } }));
    on.result({ results: [{ transcript: "hello" }], isFinal: true } as never);
    on.end(undefined as never);
    expect(await p).toEqual({ text: "hello" });
    expect(gone).toHaveBeenCalledWith("file:///c/p.pcm");
    STT.start.mockImplementationOnce(() => { throw new Error("no"); });
    await expect(run("transcribe", { uri: "file:///r.m4a" })).rejects.toThrow("no");
    expect(gone).toHaveBeenCalledTimes(2);
  });
  it("says where it can't", async () => {
    await expect(run("transcribe", { uri: "x" })).rejects.toThrow("A browser can't");
    Object.assign(os, { OS: "android", Version: 32 });
    await expect(run("transcribe", { uri: "x" })).rejects.toThrow("Android 13");
    os.Version = 34;
    STT.getStateAsync.mockResolvedValueOnce("recognizing");
    await expect(run("transcribe", { uri: "x" })).rejects.toThrow("already listening");
  });
  it("joins final pieces; an unfinished one counts only at the end", () => {
    expect(joinPieces([{ transcript: "a", isFinal: false }, { transcript: "a b", isFinal: true }, { transcript: "c", isFinal: false }])).toBe("a b c");
  });
});

describe("many contacts", async () => {
  const C = await import("@utopia/native/contactsBulk");
  const book = [{ name: "Ada Lovelace", emails: [{ email: "ada@example.com" }], phoneNumbers: [{ number: "+44 20 7946 0001" }], birthday: { month: 11, day: 10 } }], add = vi.fn(async (_: unknown) => "id"), get = vi.fn(async (_: { fields: string[] }) => ({ data: book }));
  vi.doMock("expo-contacts/legacy", () => ({ Fields: { PhoneNumbers: "p", Emails: "e", Company: "c", JobTitle: "j", Note: "note", UrlAddresses: "u", Birthday: "b", Addresses: "a" }, requestPermissionsAsync: async () => ({ granted: true }), getContactsAsync: get, addContactAsync: add }));
  const vcf = ["BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada L\r\nEMAIL:ADA@example.com\r\nEND:VCARD", "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Grace Hopper\r\nTEL:020 7946 0002\r\nEND:VCARD", "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Grace B Hopper\r\nTEL:+44 20 7946 0002\r\nEMAIL:grace@example.com\r\nEND:VCARD"].join("\r\n");
  it("joins one person through what two cards share, and loses nothing", () => {
    const card = (title: string, o: object) => C.cardOf({ title, ...o }), m = C.mergeCards([card("A", { email: "a@example.com" }), card("B B", { phone: "0123456789" }), card("A Long", { email: "A@example.com", phone: "+44123456789", notes: "n" })]);
    expect(m.cards).toHaveLength(1);
    expect(m.cards[0]).toMatchObject({ title: "A Long", email: ["a@example.com"], notes: "n" });
    expect(m.merged).toEqual([{ into: "A Long", from: ["A", "B B", "A Long"] }]);
  });
  it("iPhone: adds only who isn't there, and never asks for notes", async () => {
    os.OS = "ios";
    expect(await run("contactsImport", { vcard: vcf })).toMatchObject({ added: 1, skipped: 1, joined: 1, written: true });
    expect(add).toHaveBeenCalledOnce();
    expect(add.mock.calls[0][0]).toMatchObject({ firstName: "Grace B", lastName: "Hopper", phoneNumbers: [{ number: "020 7946 0002" }], emails: [{ email: "grace@example.com" }] });
    expect(get.mock.calls[0][0].fields).not.toContain("note");
  });
  it("Android and a browser give the file and write nothing", async () => {
    os.OS = "android";
    expect(await run("contactsImport", { vcard: vcf })).toMatchObject({ added: 0, written: false, vcard: expect.stringContaining("Grace B Hopper") });
    os.OS = "web";
    expect(await run("contactsImport", { vcard: vcf })).toMatchObject({ added: 0, written: false });
    await expect(run("contactsExport")).rejects.toThrow("no address book");
    expect(add).not.toHaveBeenCalled();
  });
  it("an address book goes out and comes back the same", async () => {
    os.OS = "android";
    const out = (await run("contactsExport")) as { vcard: string; count: number }, back = await run("contactsMerge", { vcard: out.vcard });
    expect(out.count).toBe(1);
    expect(back).toMatchObject({ count: 1, merged: [] });
    expect(out.vcard).toMatch(/BDAY[^\r]*12-?10/);
  });
});

it("a diagram's boxes don't overlap and its lines join them", async () => {
  const r = (await run("graphLayout", { nodes: ["a", "b", { id: "c", w: 200 }], edges: [{ from: "a", to: "b" }, { from: "a", to: "c" }], dir: "LR" })) as { nodes: { id: string; x: number; y: number; w: number; h: number }[]; edges: unknown[]; width: number };
  const [a, b, c] = r.nodes;
  expect(b.x).toBeGreaterThan(a.x + a.w);
  expect(b.y + b.h <= c.y || c.y + c.h <= b.y).toBe(true);
  expect(r.edges).toHaveLength(2);
  await expect(run("graphLayout", { nodes: ["a"], edges: [{ from: "a", to: "z" }] })).rejects.toThrow('"z"');
  expect(await run("graphLayout", { nodes: [] })).toMatchObject({ nodes: [], width: 0 });
});

describe("data packs", async () => {
  const { keygen, sign } = await import("@utopia/spec/sign"), me = keygen() as { secret: string; key: string }, thief = keygen() as { secret: string; key: string };
  const pack = (version: string, by = me, data: unknown = { foods: [{ name: "Oats" }] }) => sign({ id: "foods", version, data }, by.secret), serve = (p: unknown) => net.get.mockImplementation(async () => new Response(JSON.stringify(p)));
  const url = "https://data.example.com/foods.json";
  it("installs, reads a part, updates, and leaves the same version alone", async () => {
    serve(pack("1.9.0"));
    expect(await run("packInstall", { url, key: me.key })).toMatchObject({ version: "1.9.0", updated: false });
    expect(await run("packRead", { id: "foods", path: "foods.0.name" })).toBe("Oats");
    expect(await run("packRead", { id: "foods", path: "constructor" })).toBeNull();
    expect(await run("packRead", { id: "foods" }, "other")).toBeNull();
    serve(pack("1.10"));
    expect(await run("packInstall", { url })).toMatchObject({ version: "1.10", updated: true });
    expect(await run("packInstall", { url })).toMatchObject({ updated: false });
    expect(await run("packRemove", { id: "foods" })).toBe(true);
    expect(store.size).toBe(0);
  });
  it("refuses unsigned, changed, someone else's and older, and keeps what it had", async () => {
    serve(pack("2.0.0"));
    await run("packInstall", { url });
    for (const [p, why] of [[{ id: "foods", version: "3.0.0", data: 1 }, "isn't signed"], [{ ...pack("3.0.0"), data: 2 }, "was changed"], [pack("3.0.0", thief), "by its publisher"], [pack("1.0.0"), "is older"], [{ id: "../x", version: "1", data: 1 }, "didn't give"]] as const) { serve(p); await expect(run("packInstall", { url }), why).rejects.toThrow(why); }
    expect(await run("packList")).toMatchObject([{ id: "foods", version: "2.0.0", key: me.key }]);
    await expect(run("packInstall", { url: "http://x/y" })).rejects.toThrow("https");
  });
});

describe("writing an NFC tag", async () => {
  const W = await import("@utopia/native/nfcWrite"), { driver: nfc } = await import("@utopia/native/nfc");
  const tag = { maxSize: 100 }, write = vi.fn(), readOnly = vi.fn(), cancel = vi.fn(async () => undefined), request = vi.fn(async () => undefined);
  beforeEach(() => {
    os.OS = "android"; tag.maxSize = 100;
    nfc.nfc = () => ({ NfcTech: { Ndef: "Ndef" }, Ndef: { TNF_MIME_MEDIA: 2, uriRecord: (u: string) => u, textRecord: (t: string) => t, record: (_: number, m: string) => m, androidApplicationRecord: (p: string) => p, encodeMessage: (r: string[]) => Array(r.join("").length) },
      default: { isSupported: async () => true, start: async () => undefined, isEnabled: async () => true, requestTechnology: request, getTag: async () => tag, writeNdefMessage: write, cancelTechnologyRequest: cancel, ndefHandler: { makeReadOnly: readOnly } } }) as never;
  });
  it("turns what the app gave into records", () => {
    expect(W.recordsOf(["https://a.b", "hi", { type: "phone", value: "+44 20" }, { type: "email", value: "a@b.c" }])).toEqual([{ kind: "url", url: "https://a.b" }, { kind: "text", text: "hi", lang: "en" }, { kind: "url", url: "tel:+4420" }, { kind: "url", url: "mailto:a@b.c" }]);
    for (const bad of [[], [{ type: "url", value: "x" }], [{ type: "wifi" }], [{ type: "fax", value: "1" }], [{ type: "constructor", value: "1" }]]) expect(() => W.recordsOf(bad)).toThrow();
  });
  it("a Wi-Fi login is a Wi-Fi Simple Configuration credential", () => {
    const hex = [...W.wifi("ab", "secret12")].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(hex).toBe("100e002d1026000101104500026162100300020020100f000200081027000873656372657431321020" + "0006ffffffffffff");
  });
  it("writes, and locks only when asked", async () => {
    expect(await run("nfcWrite", { records: ["https://a.b"] })).toEqual({ written: 1, locked: false });
    expect(readOnly).not.toHaveBeenCalled();
    expect(await run("nfcWrite", { records: ["https://a.b"], lock: true })).toEqual({ written: 1, locked: true });
    expect(cancel).toHaveBeenCalled();
  });
  it("a tag too small is left as it was; leaving the app ends the wait", async () => {
    tag.maxSize = 4;
    await expect(run("nfcWrite", { records: ["https://a.b"], lock: true })).rejects.toThrow("this tag holds 4");
    expect(write).not.toHaveBeenCalled();
    expect(readOnly).not.toHaveBeenCalled();
    request.mockImplementationOnce(() => new Promise(() => undefined));
    const p = run("nfcWrite", { records: ["hi"] }, "shelf");
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await expect(run("nfcWrite", { records: ["hi"] })).rejects.toThrow("Already waiting");
    release("shelf");
    expect(await p).toBeUndefined();
  });
});

describe("a call that can't work says whose turn it is", () => {
  it.each([
    ["visionAsk", {}, "Choose a picture first"], ["transcribe", {}, "Choose a recording first"], ["docOpen", {}, "Choose a file first"], ["contactsImport", {}, "Choose a file first"],
    ["contactsImport", { uri: "https://x.com/a.vcf" }, "That is a web address"], ["nfcWrite", { records: [] }, "nothing to write"], ["nfcWrite", { records: [{ type: "wifi" }] }, "needs a name"], ["nfcWrite", { records: [{ type: "url", value: "x" }] }, "whole web address"],
    ["graphLayout", { nodes: Array.from({ length: 5000 }, (_, i) => `n${i}`) }, "too big"], ["graphLayout", { nodes: ["a", "a"] }, 'This app has a mistake in it, for its author to fix: Two nodes have the id "a"'], ["packInstall", { url: "http://x/y" }, "for its author to fix: packInstall needs an https url"],
  ] as const)("%s %j", async (kind, a, says) => {
    os.OS = "ios";
    const e = await run(kind, a as Record<string, unknown>).then(() => null, (x: unknown) => x) as { template?: string; message: string };
    expect(e.message).toContain(says);
    expect(e.template, "a sentence the shell can translate").toBeTruthy();
  });
});
