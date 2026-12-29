// The first-class matrix (owner directive 2026-12-14, UTOPIA.md item 8): is every feature native on every platform it can run on?
// Rows are every component, native op, block capability, shell capability family and OS surface; columns are the platforms. Cells come from the code:
//   native    a native module, plugin or Swift/Kotlin file for that platform is in the repo (evidence: its path)
//   web       it runs through a browser API (the best the web column can be; a degraded stand-in on any other column)
//   fallback  it runs, but through something lesser (a system viewer, a mirrored screen, a subset)
//   missing   no path, though the platform has hardware and an API for it
//   n/a       the platform physically can't (NFC on a TV, a camera on a watch)
// Written by hand, once, below: FEATURES (which OS API each feature maps to, and the files that prove it is used), LACKS (what hardware a platform has not)
// and BRIDGES (the generic bridge that would fill a cell). Everything else is read from src/, packages/, modules/, plugins/, targets/, desktop/ and node_modules.
//   npx tsx scripts/first-class.mts            write docs/reference/first-class.md and .json
//   npx tsx scripts/first-class.mts --check    exit 1 when either is out of date (test/first-class.test.ts holds the ratchet)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MANIFESTS } from "@utopia/capabilities/registry.gen";
import { specOf } from "@utopia/capabilities";
import { KIT_COMPONENTS, NATIVE, UTOPIA_COMPONENTS } from "@utopia/runtime/package";
import { BASIC_COMPONENT_TYPES } from "@utopia/a2ui/catalog";

const root = fileURLToPath(new URL("..", import.meta.url));
export const FINE = ["android", "ios", "ipados", "web", "mac", "windows", "linux", "tvAndroid", "tvos", "wearos", "watchos", "auto", "carplay", "headset"] as const;
export type Fine = (typeof FINE)[number];
export const COLUMNS = { android: ["android"], ios: ["ios"], ipados: ["ipados"], web: ["web"], mac: ["mac"], windows: ["windows"], linux: ["linux"], tv: ["tvAndroid", "tvos"], watch: ["wearos", "watchos"], car: ["auto", "carplay"], headset: ["headset"] } as const;
export type Column = keyof typeof COLUMNS;
export type Cell = "native" | "web" | "fallback" | "missing" | "n/a";
export type Entry = { cell: Cell; ev: string };
export type Row = { kind: "component" | "op" | "block" | "capability" | "surface"; id: string; feature: string; api: Partial<Record<Fine, string>>; fine: Record<Fine, Entry> };
export const RANK: Record<Cell, number> = { native: 3, web: 2, fallback: 1, missing: 0, "n/a": 4 };

// ---- what each platform has not (hardware, not policy) -------------------------------------------------------------------------------------------------------
const TV = ["camera", "gps", "motion", "pedometer", "baro", "compass", "nfc", "telephony", "haptic", "bio", "health", "ar", "printer", "files", "battery", "serial"];
const CAR = ["camera", "nfc", "telephony", "motion", "pedometer", "baro", "compass", "haptic", "bio", "health", "ar", "printer", "serial", "battery", "files", "keyboard", "clipboard"];
const WATCH = ["camera", "nfc", "telephony", "bio", "ar", "printer", "serial", "files", "keyboard", "clipboard"];
const DESK = ["nfc", "telephony", "pedometer", "motion", "baro", "compass", "health", "ar"];
export const LACKS: Record<Fine, string[]> = {
  android: [], ios: ["serial"], ipados: ["serial", "nfc", "telephony", "haptic", "pedometer"], web: ["health"] /* no web API reads health data */, mac: DESK, windows: [...DESK, "haptic"], linux: [...DESK, "haptic"],
  tvAndroid: TV, tvos: TV, wearos: WATCH, watchos: WATCH, auto: CAR, carplay: CAR,
  headset: ["nfc", "telephony", "pedometer", "health", "bio", "printer", "serial", "camera", "gps", "battery", "motion", "baro", "compass"],
};
// What a wrist can't sensibly do, a row at a time ("kind:id"; LACKS above is hardware, this is the screen and the use). A watch has no camera, files, printer or serial, and a 40 mm
// screen has no room for the dense or large views; the shell's own screens (settings, library, discover) stay on the phone, which runs the shell and answers the watch (ADR 0033, 0055).
export const WATCH_NA: Record<string, string> = {};
const wrist = (why: string, ...keys: string[]) => keys.forEach((k) => (WATCH_NA[k] = why));
wrist("no video playback in a watch app: the system plays media in its own Now Playing view", "component:Video");
wrist("no web view in a watch app (watchOS has none; Wear OS has no browser to embed)", "component:Embed");
wrist("too dense for a 40 mm screen: the glance's chart draws a small series instead", "component:Board", "component:Calendar", "component:TimeGrid", "component:Heatmap", "component:Plot", "component:VegaChart", "component:AppPreview");
wrist("3D and canvas engines (Skia, Rive, Lottie, Scene3D) are not offered on a watch; its own games are drawn natively (Games.swift, Games.kt)", "component:Plot3D", "component:Scene3D", "component:Thumb3D", "component:Skia", "component:Rive", "component:Lottie", "component:Game", "block:game", "block:scene3d", "block:plot3d", "block:thumb3d");
wrist("drawing needs a finger's precision on a screen the size of a thumb", "component:Sketch");
wrist("no files or drag and drop on a wrist", "op:dropFile");
wrist("no contact picker on a watch: ask by voice, the phone knows the contacts", "op:pickContact");
wrist("no mail composer or browser on a watch: the phone opens it", "op:email", "op:openUrl");
wrist("the system owns the watch's brightness and its always-on display", "op:brightness", "op:awake");
wrist("needs a camera, which a watch has not", "op:ocr");
wrist("publishing and inviting need a keyboard and a screen to check what goes out", "op:publish", "op:invite");
wrist("the shell's own screens (settings, library, discover, help) live on the phone, which runs the shell; the watch draws the glance and asks (ADR 0033)", ...["accessibility", "appearance", "appframe", "apps", "appsettings", "car", "chat", "connections", "create", "devices", "diagnostics", "discover", "docs", "embed", "features", "feed", "find", "flows", "folders", "help", "history", "intro", "language", "library", "nav", "oauth", "open", "os", "people", "privacy", "publish", "removed", "sections", "settings", "shortcuts", "solo", "sources", "ways"].map((x) => `capability:${x}`));
// A fine platform inherits the API of another when it runs the same SDK.
const INHERIT: Partial<Record<Fine, Fine>> = { ipados: "ios", tvAndroid: "android", tvos: "ios", headset: "web" };

// ---- the generic bridges (a cell it would fill points here) ---------------------------------------------------------------------------------------------------
export const BRIDGES: Record<string, { name: string; libs: string; effort: number; note: string }> = {
  tauri: { name: "Tauri 2 desktop shell for Windows and Linux", libs: "tauri (Apache-2.0/MIT); plugins notification, dialog, fs, clipboard-manager, global-shortcut, deep-link, autostart, os (Apache-2.0/MIT); btleplug / tauri-plugin-blec (MIT/Apache-2.0); tauri-plugin-serialplugin (MIT); tts (MIT); windows-rs (MIT/Apache-2.0) for Hello, geolocation, share", effort: 4, note: "one shell, one bridge file per op as desktop/mac/ops does" },
  "mac-ops": { name: "More handlers in desktop/mac/ops (AppKit, UserNotifications, AVFoundation)", libs: "system frameworks only", effort: 2, note: "one Swift enum per op, the pattern already there" },
  "own-module": { name: "Thin own Expo modules over system SDKs (modules/utopia-*)", libs: "expo-modules-core (MIT); system SDKs", effort: 3, note: "ActivityKit, App Intents, AppFunctions, Health Services bits not in a library" },
  "expo-widgets": { name: "expo-widgets (installed): widget families, Live Activities, lock-screen and watch widgets", libs: "expo-widgets, @expo/ui (MIT)", effort: 2, note: "already a dependency; add the missing families and a Live Activity" },
  "apple-targets": { name: "@bacons/apple-targets (installed): extra Apple targets (Share extension, App Intents, watch complications)", libs: "@bacons/apple-targets (MIT)", effort: 3, note: "targets/watch already uses it" },
  "quick-actions": { name: "expo-quick-actions: home-screen and dock shortcuts", libs: "expo-quick-actions (MIT)", effort: 1, note: "one config plugin, a list from the library" },
  "rn-tvos": { name: "react-native-tvos for a native Apple TV build", libs: "react-native-tvos, @react-native-tvos/config-tv (MIT)", effort: 4, note: "swaps the react-native package for tvOS targets in a TV build copy (scripts/tv.mts, ADR 0055)" },
  "watch-apps": { name: "Companion watch apps: SwiftUI (watchOS) and Compose (Wear OS)", libs: "@bacons/apple-targets (MIT); androidx.wear.compose, androidx.health:health-services-client (Apache-2.0)", effort: 3, note: "extends targets/watch and plugins/wear beyond the controller" },
  "car-app-library": { name: "Android Auto / Automotive templates", libs: "androidx.car.app (Apache-2.0)", effort: 3, note: "modules/utopia-voice already has media and messaging; templates are next" },
  carplay: { name: "CarPlay templates from JS", libs: "@g4rb4g3/react-native-carplay (MIT)", effort: 3, note: "plugins/car/UtopiaCarPlay.swift is the start" },
  "web-api": { name: "Browser standard APIs (no library)", libs: "Web platform: Web Share, Web NFC, Web Bluetooth, Web Serial, Wake Lock, Badging, Contact Picker", effort: 1, note: "feature-detect and use; no install" },
  webxr: { name: "WebXR on headset browsers", libs: "three (MIT, installed)", effort: 1, note: "scene3d lane" },
  "rn-desktop": { name: "react-native-windows + react-native-macos: native widgets for the renderer", libs: "react-native-windows, react-native-macos (MIT)", effort: 5, note: "renderer-level, not a bridge; listed so desktop component cells are counted once" },
  "xr-module": { name: "modules/utopia-ar: ARKit + RealityKit and ARCore + SceneView (lane X3)", libs: "ARKit, ARCore, SceneView (Apache-2.0)", effort: 3, note: "owned by the XR lane" },
};
const DEFAULT_BRIDGE: Partial<Record<Fine, string>> = { windows: "tauri", linux: "tauri", mac: "mac-ops", tvos: "rn-tvos", wearos: "watch-apps", watchos: "watch-apps", auto: "car-app-library", carplay: "carplay", web: "web-api", headset: "webxr", android: "own-module", ios: "own-module", ipados: "own-module", tvAndroid: "own-module" };

// ---- the features: the OS API behind each, and the files that prove it is used -------------------------------------------------------------------------------
type Probe = [fine: Fine, path: RegExp, text?: RegExp];
type Feature = { id: string; hw?: string[]; ops?: string[]; fam?: string[]; surface?: boolean; api?: string; probe?: Probe[]; bridge?: Partial<Record<Fine, string>> };
const KEYS: Record<string, Fine> = { v: "tvAndroid", a: "android", i: "ios", m: "mac", w: "windows", l: "linux", b: "web", o: "wearos", s: "watchos", t: "tvos", u: "auto", c: "carplay" };
const apiOf = (s = "", surface = false): Partial<Record<Fine, string>> => {
  const own = Object.fromEntries(s.split(";").filter(Boolean).map((p) => [KEYS[p.split("=")[0].trim()], p.split("=")[1].trim()])) as Partial<Record<Fine, string>>;
  for (const [f, from] of Object.entries(INHERIT) as [Fine, Fine][]) if (!own[f] && own[from] && (!surface || f === "ipados")) own[f] = own[from];
  return own;
};
const f = (id: string, o: Omit<Feature, "id">): Feature => ({ id, ...o });
/** The Windows and Linux shell (desktop/tauri/src/ops/*.rs): a probe for both, on the file whose text names the op. */
const T = (path: RegExp, text?: RegExp): Probe[] => [["windows", path, text], ["linux", path, text]];
const FEATURES: Feature[] = [
  f("shell", { fam: ["*"] }), // pure shell logic: JS on every platform, no OS API behind it
  f("core", { ops: ["fetch", "tool", "publish", "connector", "dropFile", "invite", "navigate", "picture", "loop", "mediaSearch", "agent", "webrtc.call", "media.render", "media.trim", "audio.spatial", "video.seek"] }),
  f("camera", { hw: ["camera"], ops: ["pickImage", "scan", "pickVideo"], fam: ["scan"], api: "a=CameraX / ML Kit;i=AVFoundation / VisionKit;m=AVFoundation;w=MediaCapture;l=PipeWire;b=getUserMedia", probe: [["mac", /^desktop\/mac\/ops\/Scan\.swift$/]], bridge: { mac: "mac-ops" } }),
  f("photos", { hw: ["camera"], ops: ["savePhoto", "thumbnail"], api: "a=MediaStore;i=PhotoKit;m=PhotoKit;w=Windows.Storage Pictures;l=xdg portal;b=File System Access" }),
  f("ocr", { ops: ["ocr"], api: "a=ML Kit text recognition;i=Vision;m=Vision;w=Windows.Media.Ocr;b=TextDetector", probe: [["mac", /^desktop\/mac\/main\.swift$/, /Vision|VNRecognizeText/]] }),
  f("location", { hw: ["gps"], ops: ["location"], api: "a=FusedLocationProvider;i=CoreLocation;m=CoreLocation;w=Windows.Devices.Geolocation;l=GeoClue;b=Geolocation;o=FusedLocationProvider;s=CoreLocation", probe: [["mac", /^desktop\/mac\/ops\/Location\.swift$/], ["watchos", /^targets\/watch\/.*\.swift$/, /CLLocationManager/], ["wearos", /^plugins\/wear\/.*\.kt$/, /isGpsEnabled/]] }), // the watch apps read the GPS for a workout's route (Workout.swift, Workout.kt)
  f("heading", { hw: ["gps"], ops: ["heading", "address"], api: "a=FusedLocationProvider;i=CoreLocation;m=CoreLocation;w=Windows.Devices.Geolocation;l=GeoClue;b=Geolocation;o=FusedLocationProvider;s=CoreLocation", probe: [["mac", /^desktop\/mac\/ops\/Location\.swift$/]] }),
  f("geofence", { hw: ["gps"], api: "a=GeofencingClient;i=CLCircularRegion", probe: [["android", /^packages\/native\/geofence\.ts$/], ["ios", /^packages\/native\/geofence\.ts$/]], bridge: { mac: "mac-ops" } }),
  f("sensors", { hw: ["motion"], ops: ["motion", "pressure"], api: "a=SensorManager;i=CoreMotion;b=Generic Sensor / DeviceMotion;o=SensorManager;s=CoreMotion" }),
  f("steps", { hw: ["pedometer"], ops: ["steps"], api: "a=Sensor.TYPE_STEP_COUNTER;i=CMPedometer;o=Health Services;s=HealthKit" }),
  f("health", { hw: ["health"], ops: ["health"], api: "a=Health Connect;i=HealthKit;o=Health Services;s=HealthKit workout", probe: [["watchos", /^targets\/watch\/.*\.swift$/, /HKWorkoutSession/], ["wearos", /^plugins\/wear\/.*\.kt$/, /MeasureClient/]] }),
  f("notify", { hw: ["notify"], ops: ["notify"], api: "a=NotificationManager;i=UserNotifications;m=UserNotifications;w=ToastNotification;l=libnotify (D-Bus);b=Notification;o=ongoing notifications;s=UserNotifications;u=MessagingStyle", probe: [["mac", /^desktop\/mac\/ops\/Small\.swift$/, /Badge/], ["auto", /^modules\/utopia-voice\/.*CarMessages\.kt$/], ["watchos", /^targets\/watch\/.*\.swift$/, /UNUserNotificationCenter/], ["wearos", /^plugins\/wear\/.*\.kt$/, /NotificationChannel/]] }),
  f("badge", { hw: ["notify"], ops: ["badge"], api: "a=NotificationManager;i=UserNotifications;m=UserNotifications;w=ToastNotification;l=libnotify (D-Bus);b=Notification;o=ongoing notifications;s=UserNotifications;u=MessagingStyle", probe: [["linux", /^desktop\/tauri\/src\/ops\/small\.rs$/, /"badge"/], ["mac", /^desktop\/mac\/ops\/Small\.swift$/, /Badge/], ["auto", /^modules\/utopia-voice\/.*CarMessages\.kt$/]] }), // a watch has no icon to badge
  f("contacts", { ops: ["pickContact"], api: "a=ContactsContract;i=Contacts;m=Contacts;w=ContactPicker;l=Evolution Data Server;b=Contact Picker", probe: [["mac", /^desktop\/mac\/ops\/Contacts\.swift$/]] }),
  f("calendar", { ops: ["addEvent", "events"], api: "a=CalendarProvider;i=EventKit;m=EventKit;w=Appointments;l=Evolution Data Server", probe: [["mac", /^desktop\/mac\/ops\/Calendar\.swift$/]] }),
  f("biometrics", { hw: ["bio"], ops: ["unlock"], fam: ["lock", "locked"], api: "a=BiometricPrompt;i=LocalAuthentication;m=LocalAuthentication;w=Windows Hello;l=fprintd;b=WebAuthn", probe: [["mac", /^desktop\/mac\/ops\/Unlock\.swift$/]], bridge: { windows: "tauri" } }),
  f("passkeys", { hw: ["bio"], api: "a=Credential Manager;i=AuthenticationServices;m=AuthenticationServices;w=WebAuthn API;b=WebAuthn", probe: [["web", /^packages\/native\/webPasskey\.ts$/]] }),
  f("secrets", { api: "a=Keystore;i=Keychain;m=Keychain;w=Credential Locker;l=libsecret;b=WebCrypto + IndexedDB", probe: [["mac", /^desktop\/mac\/ops\/Keychain\.swift$/], ["android", /^packages\/native\/secrets\.ts$/, /expo-secure-store/], ["ios", /^packages\/native\/secrets\.ts$/, /expo-secure-store/]] }),
  f("nfc", { hw: ["nfc"], ops: ["nfc"], api: "a=NfcAdapter;i=Core NFC;b=Web NFC", probe: [["android", /^packages\/native\/legacy\.ts$/, /react-native-nfc-manager/], ["ios", /^packages\/native\/legacy\.ts$/, /react-native-nfc-manager/]] }),
  f("bluetooth", { hw: ["ble"], ops: ["bleScan", "bleConnect", "bleRead", "bleWrite", "bleSubscribe", "bleDisconnect"], api: "a=BluetoothLeScanner;i=CoreBluetooth;m=CoreBluetooth;w=WinRT Bluetooth LE;l=BlueZ;b=Web Bluetooth;s=CoreBluetooth;o=BluetoothLeScanner", probe: [...T(/^desktop\/tauri\/src\/ops\/ble\.rs$/), ["mac", /^desktop\/mac\/ops\/Ble\.swift$/], ["web", /^packages\/native\/ble\.ts$/, /requestDevice/]] }),
  f("serial", { hw: ["serial"], ops: ["serialOpen", "serialWrite", "serialRead", "serialClose"], api: "a=UsbManager;m=IOKit;w=SerialDevice;l=termios;b=Web Serial", probe: [["web", /^packages\/native\/serial\.ts$/, /requestPort/]] }),
  f("files", { hw: ["files"], ops: ["pickFile", "folder"], fam: ["storage", "backup", "import"], api: "a=Storage Access Framework;i=UIDocumentPicker;m=NSOpenPanel;w=FilePicker;l=xdg-desktop-portal;b=File System Access", probe: [["mac", /^desktop\/mac\/ops\/Folder\.swift$/, /folderRead|NSOpenPanel/]] }),
  f("share", { ops: ["share", "shareFile"], fam: ["share"], api: "a=ShareSheet;i=UIActivityViewController;m=NSSharingServicePicker;w=DataTransferManager;l=xdg-desktop-portal;b=Web Share", probe: [["mac", /^desktop\/mac\/ops\/Small\.swift$/, /NSSharingService/]] }),
  f("print", { hw: ["printer"], ops: ["print", "pdf"], api: "a=PrintManager;i=UIPrintInteractionController;m=NSPrintOperation;w=PrintManager;l=CUPS;b=window.print"  }),
  f("clipboard", { hw: ["clipboard"], ops: ["clipboard", "paste"], api: "a=ClipboardManager;i=UIPasteboard;m=NSPasteboard;w=Clipboard;l=wl-clipboard;b=Clipboard API", probe: [["mac", /^desktop\/mac\/ops\/Small\.swift$/, /NSPasteboard/]] }),
  f("haptics", { hw: ["haptic"], ops: ["haptic"], api: "a=VibrationEffect;i=UIImpactFeedbackGenerator;m=NSHapticFeedbackManager;b=Vibration API;o=VibrationEffect;s=WKInterfaceDevice", probe: [["mac", /^desktop\/mac\/ops\/Small\.swift$/, /NSHaptic/], ["watchos", /^targets\/watch\/.*\.swift$/, /WKInterfaceDevice/], ["wearos", /^plugins\/wear\/.*\.kt$/, /VibrationEffect/]] }),
  f("speech-out", { ops: ["speak"], fam: ["voice"], api: "a=TextToSpeech;i=AVSpeechSynthesizer;m=NSSpeechSynthesizer;w=SpeechSynthesizer;l=speech-dispatcher;b=speechSynthesis;s=AVSpeechSynthesizer;o=TextToSpeech", probe: [...T(/^desktop\/tauri\/src\/ops\/small\.rs$/, /"speak"/), ["mac", /^desktop\/mac\/ops\/Small\.swift$/, /Speech|AVSpeech/]] }),
  f("speech-in", { hw: ["mic"], ops: ["record"], api: "a=SpeechRecognizer / MediaRecorder;i=Speech / AVAudioRecorder;m=SFSpeechRecognizer;w=SpeechRecognition;b=SpeechRecognition / MediaRecorder" }),
  f("dictation", { hw: ["mic"], ops: ["dictate"], api: "a=SpeechRecognizer / MediaRecorder;i=Speech / AVAudioRecorder;m=SFSpeechRecognizer;w=SpeechRecognition;b=SpeechRecognition / MediaRecorder;o=RecognizerIntent;s=TextFieldLink (system dictation)", probe: [["watchos", /^targets\/watch\/.*\.swift$/, /TextFieldLink/], ["wearos", /^plugins\/wear\/.*\.kt$/, /RecognizerIntent/]] }),
  f("audio", { ops: ["play"], api: "a=MediaSession;i=AVPlayer + Now Playing;m=AVPlayer + Now Playing;w=SystemMediaTransportControls;l=MPRIS;b=Media Session;u=MediaBrowserService;c=CPNowPlayingTemplate;s=NowPlayingView (the phone's media);o=media keys", probe: [["watchos", /^targets\/watch\/.*\.swift$/, /NowPlayingView/], ["wearos", /^plugins\/wear\/.*\.kt$/, /dispatchMediaKeyEvent/], ["auto", /^modules\/utopia-voice\/.*CarAudio\.kt$/], ["carplay", /^plugins\/car\/UtopiaCarPlay\.swift$/, /CPNowPlaying|CPTemplate/]] }),
  f("battery", { hw: ["battery"], ops: ["battery"], api: "a=BatteryManager;i=UIDevice.batteryLevel;m=IOKit power sources;w=PowerManager;l=UPower;b=Battery Status", probe: [["mac", /^desktop\/mac\/ops\/Small\.swift$/, /IOPS|battery/i]] }),
  f("awake", { ops: ["awake"], api: "a=FLAG_KEEP_SCREEN_ON;i=idleTimerDisabled;m=IOPMAssertion;w=DisplayRequest;l=org.freedesktop.ScreenSaver;b=Screen Wake Lock", probe: [["mac", /^desktop\/mac\/ops\/Small\.swift$/, /IOPM|assertion/i]] }),
  f("display", { ops: ["brightness"], api: "a=WindowManager.screenBrightness;i=UIScreen.brightness" }),
  f("telephony", { hw: ["telephony"], ops: ["call", "sms"], api: "a=ACTION_DIAL / SmsManager;i=tel: / MFMessageCompose" }),
  // ADR 0154: packages/native/deviceOps.ts and modules/utopia-device
  f("live-status", { ops: ["liveStart", "liveUpdate", "liveEnd"], api: "a=ongoing notification;i=ActivityKit;b=Notification", probe: [["ios", /^packages\/native\/liveLayout\.ios\.tsx$/, /createLiveActivity/], ["android", /^packages\/native\/live\.ts$/, /sticky/], ["web", /^packages\/native\/live\.ts$/, /new Note\(/], ["headset", /^packages\/native\/live\.ts$/, /new Note\(/]] }),
  f("alarms", { ops: ["alarmSet", "alarmCancel"], api: "a=AlarmManager.setAlarmClock;i=AlarmKit (iOS 26)", probe: [["android", /^modules\/utopia-device\/android\/.*Alarms\.kt$/], ["ios", /^modules\/utopia-device\/ios\/Alarms\.swift$/]] }),
  f("route-recording", { hw: ["gps"], ops: ["trackStart", "trackRoute", "trackStop"], api: "a=location foreground service;i=Core Location background updates;b=Geolocation.watchPosition" }),
  f("health-write", { hw: ["health"], ops: ["healthWrite"], api: "a=Health Connect;i=HealthKit" }),
  f("maps-offline", { ops: ["mapRegionAdd", "mapRegions", "mapRegionRemove"], api: "b=Cache Storage" }),
  f("data-packs", { ops: ["packInstall", "packList", "packRead", "packRemove"] }),
  f("doc-preview", { ops: ["docOpen"], api: "a=ACTION_VIEW and FileProvider;i=QLPreviewController;b=window.open", probe: [["android", /^modules\/utopia-device\/android\/.*UtopiaDeviceModule\.kt$/, /ACTION_VIEW/], ["ios", /^modules\/utopia-device\/ios\/Preview\.swift$/]] }),
  f("vision", { ops: ["visionAsk"], api: "a=text and codes only;i=Vision;b=Shape Detection API", probe: [["ios", /^modules\/utopia-device\/ios\/Labels\.swift$/]] }),
  f("graph-layout", { ops: ["graphLayout"] }),
  f("transcribe", { hw: ["mic"], ops: ["transcribe"], api: "a=SpeechRecognizer EXTRA_AUDIO_SOURCE;i=SFSpeechURLRecognitionRequest", probe: [["android", /^modules\/utopia-device\/android\/.*Decode\.kt$/]] }),
  f("contacts-bulk", { ops: ["contactsExport", "contactsImport", "contactsMerge"], api: "a=ContactsContract (read);i=Contacts" }),
  f("nfc-write", { hw: ["nfc"], ops: ["nfcWrite"], api: "a=NfcAdapter;i=Core NFC;b=Web NFC" }),
  f("sms-code", { hw: ["telephony"], ops: ["smsCode"], api: "a=SMS User Consent;i=textContentType oneTimeCode", probe: [["android", /^modules\/utopia-sms\/.*\.kt$/]] }),
  f("email", { ops: ["email", "openUrl"], api: "a=ACTION_SENDTO;i=MFMailComposeViewController", probe: [["web", /^packages\/native\/device\.ts$/, /open(URL|Out)\(`mailto:/]] }),
  f("device", { ops: ["device", "network", "locale", "settings"], api: "a=Build / ConnectivityManager;i=UIDevice / NWPathMonitor;b=navigator", probe: [["mac", /^desktop\/mac\/ops\/Small\.swift$/, /Device|Settings/], ["web", /^packages\/native\/device\.ts$/, /Localization\.getLocales/]] }),
  f("background", { ops: ["background"], api: "a=WorkManager;i=BGTaskScheduler;m=ServiceManagement login item;w=Background tasks;l=systemd user units;b=Periodic Background Sync", probe: [...T(/^desktop\/tauri\/src\/ops\/login\.rs$/), ["mac", /^desktop\/mac\/ops\/Login\.swift$/], ["web", /^packages\/native\/background\.ts$/, /periodicSync/]] }),
  f("ar", { hw: ["ar"], ops: ["arStart"], api: "a=ARCore + SceneView;i=ARKit + RealityKit;b=WebXR;h=WebXR", probe: [["android", /^modules\/utopia-ar\//], ["ios", /^modules\/utopia-ar\//], ["web", /^packages\/core\/ar\.tsx$/, /WebXR/], ["headset", /^packages\/core\/ar\.tsx$/, /WebXR/], ["headset", /^modules\/utopia-ar\/androidxr\/.*\.kt$/]], bridge: { android: "xr-module", ios: "xr-module", ipados: "xr-module" } }),
  // surfaces: no op, no component; the OS makes a place for the app
  f("widgets", { surface: true, hw: [], api: "a=App Widgets (Glance);i=WidgetKit;m=WidgetKit;w=Widgets board;o=Tiles;s=WidgetKit accessory", probe: [["android", /^packages\/native\/widget\.android\.tsx$/], ["ios", /^packages\/native\/widget\.ios\.tsx$/], ["wearos", /^plugins\/wear\/.*Tile\.kt$/], ["watchos", /^targets\/watch-widget\/.*\.swift$/, /WidgetKit/]], bridge: { ios: "expo-widgets", ipados: "expo-widgets", mac: "expo-widgets", watchos: "expo-widgets", android: "expo-widgets" } }),
  f("live-activities", { surface: true, api: "a=Live Updates (ProgressStyle notifications);i=ActivityKit", probe: [["ios", /^(packages|src|plugins|modules|targets)\/.*\.(swift|tsx?)$/, /ActivityKit|LiveActivity/]], bridge: { ios: "expo-widgets", ipados: "expo-widgets" } }),
  f("complications", { surface: true, api: "o=ComplicationDataSourceService;s=WidgetKit accessory families", probe: [["wearos", /^plugins\/wear\/.*\.kt$/, /ComplicationDataSourceService/], ["watchos", /^targets\/watch-widget\/.*\.swift$/, /accessoryCircular/]] }),
  f("assistant", { surface: true, api: "a=App Actions / AppFunctions;i=App Intents + Siri;m=App Intents;s=App Intents", probe: [["ios", /^plugins\/voice\/UtopiaIntents\.swift$/], ["android", /^modules\/utopia-voice\/.*UtopiaFunctions\.kt$/]], bridge: { mac: "apple-targets", watchos: "apple-targets" } }),
  f("quick-actions", { surface: true, api: "a=ShortcutManager;i=UIApplicationShortcutItem;m=Dock menu;w=Jump Lists;l=desktop actions;b=Web App Manifest shortcuts", probe: [...T(/^desktop\/tauri\/src\/menu\.rs$/, /PLACES/), ["web", /^public\/manifest.*\.(json|webmanifest)$/, /"shortcuts"/], ["mac", /^desktop\/mac\/main\.swift$/, /applicationDockMenu/], ["android", /^package\.json$/, /expo-quick-actions/], ["ios", /^package\.json$/, /expo-quick-actions/]], bridge: { android: "quick-actions", ios: "quick-actions", ipados: "quick-actions" } }),
  f("share-target", { surface: true, api: "a=Intent filters;i=Share extension;w=Share target;b=Web Share Target", probe: [["android", /^package\.json$/, /expo-share-intent/], ["ios", /^package\.json$/, /expo-share-intent/], ["web", /^public\/manifest.*\.(json|webmanifest)$/, /"share_target"/]], bridge: { mac: "apple-targets", windows: "tauri", linux: "tauri" } }),
  f("deep-links", { surface: true, api: "a=App Links;i=Universal Links;m=URL scheme;w=Protocol activation;l=xdg-mime;b=Protocol handlers", probe: [...T(/^desktop\/tauri\/src\/links\.rs$/), ["android", /^app\.config\.ts$/, /intentFilters|scheme/], ["ios", /^app\.(json|config\.ts)$/, /intentFilters|scheme|associatedDomains/], ["mac", /^desktop\/mac\/(site|main)\.swift$/, /scheme|URLScheme|handleGetURL/], ["web", /^public\/manifest.*\.(json|webmanifest)$/, /"protocol_handlers"/]] }),
  f("desktop-keys", { surface: true, hw: ["keyboard"], api: "a=KeyboardShortcutGroup;i=UIKeyCommand + UIMenuBuilder;m=NSMenu key equivalents;w=Accelerators + menu bar;l=GAction accelerators;b=KeyboardEvent", probe: [...T(/^desktop\/tauri\/src\/menu\.rs$/, /CmdOrCtrl/), ["web", /^src\/shell\/keys\.web\.ts$/], ["mac", /^desktop\/mac\/main\.swift$/, /NSMenu|keyEquivalent/]], bridge: { android: "own-module", ios: "own-module", ipados: "own-module" } }),
  f("tv-focus", { surface: true, api: "v=Leanback focus search;t=UIFocusEngine", probe: [["tvAndroid", /^src\/utopia\/tv\.ts$/], ["tvAndroid", /^plugins\/surfaces\.js$/, /LEANBACK/], ["tvos", /^src\/shell\/tvKeys\.ts$/, /TVFocusGuideView/]] }),
  f("car-templates", { surface: true, api: "u=Car App Library templates;c=CarPlay templates (CPTemplate)", probe: [["carplay", /^plugins\/car\/UtopiaCarPlay\.swift$/, /CPTemplate/], ["auto", /^modules\/utopia-voice\/.*Car\.kt$/, /androidx\.car\.app/]] }),
  f("watch-link", { surface: true, api: "o=Wearable Data Layer;s=WatchConnectivity;a=WearableListenerService;i=WatchConnectivity", probe: [["watchos", /^targets\/watch\/Link\.swift$/], ["wearos", /^plugins\/wear\/.*Phone\.kt$/], ["android", /^modules\/utopia-watch\/android\/.*\.kt$/], ["ios", /^modules\/utopia-watch\/ios\/.*\.swift$/]] }),
  f("nearby", { surface: true, hw: ["ble"], api: "a=NsdManager + BLE;i=Network.framework + CoreBluetooth;m=Network.framework;w=WinRT networking;l=Avahi", probe: [["android", /^modules\/utopia-nearby\/android\/.*\.kt$/], ["ios", /^modules\/utopia-nearby\/ios\/.*\.swift$/], ["mac", /^desktop\/mac\/ops\/Ble\.swift$/]] }),
  f("focus-modes", { surface: true, api: "a=NotificationManager interruption filter;i=Focus filters (App Intents)", probe: [["ios", /^plugins\/modes\/UtopiaFocus\.swift$/], ["android", /^modules\/utopia-modes\/android\/.*\.kt$/]] }),
  f("os-search", { surface: true, api: "a=AppSearch / ShortcutManager;i=Core Spotlight;m=Spotlight", probe: [["ios", /^packages\/native\/osSearch\.ts$/, /Spotlight|CoreSpotlight/], ["mac", /^desktop\/mac\/ops\/Spotlight\.swift$/]] }),
];
const FEATURE: Record<string, Feature> = Object.fromEntries(FEATURES.map((x) => [x.id, x]));
const FEAT_OF_OP = new Map(FEATURES.flatMap((x) => (x.ops ?? []).map((o) => [o, x.id] as const)));
const FEAT_OF_FAM = new Map(FEATURES.filter((x) => x.id !== "shell").flatMap((x) => (x.fam ?? []).map((o) => [o, x.id] as const)));
const PERM_HW: Record<string, string> = { camera: "camera", location: "gps", ar: "ar", bluetooth: "ble", nfc: "nfc", biometrics: "bio", motion: "motion" };

// ---- reading the repo ----------------------------------------------------------------------------------------------------------------------------------------
const files = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((p) => /\.(tsx?|mts|swift|kt|rs|js|json|xml|webmanifest)$/.test(p) && !/^(test|docs|apps|eval|review|games|packs|specs|spec|assets)\//.test(p) && p !== "scripts/first-class.mts" && !/\.gen\.|package-lock/.test(p));
const text = new Map<string, string>();
const read = (p: string) => (text.has(p) ? text.get(p)! : (text.set(p, existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : ""), text.get(p)!));
const has = (p: string) => files.includes(p);
const find = (path: RegExp, body?: RegExp) => files.find((p) => path.test(p) && (!body || body.test(read(p))));

type Pkg = { android: boolean; ios: boolean; web: boolean; native: boolean };
const pkgCache = new Map<string, Pkg>();
const listed = Object.keys((JSON.parse(read("package.json")) as { dependencies: Record<string, string> }).dependencies);
/** Where a package is installed, looked for as Node does: a git worktree inside the checkout has none of its own and uses the one above it. */
export function dirOf(name: string, from = root): string | undefined {
  const dir = (createRequire(join(from, "package.json")).resolve.paths(name) ?? []).map((d) => join(d, name)).find((d) => existsSync(d));
  if (!dir && listed.includes(name)) throw new Error(`${name} is in package.json but not installed: run npm ci first, or its cells would wrongly read "missing"`);
  return dir;
}
function pkg(name: string): Pkg {
  if (pkgCache.has(name)) return pkgCache.get(name)!;
  const none: Pkg = { android: false, ios: false, web: false, native: false };
  let out = none;
  const dir = dirOf(name);
  if (name === "react-native") out = { android: true, ios: true, web: false, native: true };
  else if (dir) {
    const cfg = existsSync(join(dir, "expo-module.config.json")) ? (JSON.parse(readFileSync(join(dir, "expo-module.config.json"), "utf8")) as { platforms?: string[] }) : null;
    const plat = cfg?.platforms ?? [];
    const android = plat.includes("android") || existsSync(join(dir, "android")), ios = plat.some((p) => p === "ios" || p === "apple") || existsSync(join(dir, "ios"));
    const web = plat.includes("web") || (!!cfg && existsSync(join(dir, "build")) && execFileSync("find", [join(dir, "build"), "-name", "*.web.js", "-maxdepth", "2"], { encoding: "utf8" }).trim() !== "") || (!android && !ios);
    out = { android, ios, web, native: android || ios };
  }
  pkgCache.set(name, out);
  return out;
}
const importsOf = (src: string) => [...src.matchAll(/^import\s+(type\s+)?([^;]*?)\s+from\s+"([^"]+)"/gm)].filter((m) => !m[1]).map((m) => ({ names: m[2], spec: m[3] }));
const resolveLocal = (from: string, spec: string) => {
  const base = join(from, "..", spec).replace(/\\/g, "/");
  return [".ts", ".tsx", "/index.ts", "/index.tsx", ".web.ts", ".web.tsx"].map((e) => base + e).find(has);
};
/** The index after the parenthesis that closes the one at `from` (strings and comments skipped); the end of the text if it never closes. */
function closing(src: string, from: number) {
  let depth = 0, i = from;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") i = src.indexOf("\n", i);
    else if (c === "/" && src[i + 1] === "*") i = src.indexOf("*/", i) + 1;
    else if (c === '"' || c === "'" || c === "`") { for (i++; i < src.length && src[i] !== c; i++) if (src[i] === "\\") i++; }
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
    if (i < 0) return src.length;
  }
  return src.length;
}
type Look = { file?: string; pkgs: Set<string>; web: boolean };
/** Ops of deviceRun.ts and of the optional parts (ADR 0208) → the file that runs them: `op: () => import("./file")`, or a name for the same. */
const lazyOps = (() => {
  const src = read("packages/native/deviceRun.ts"), at = new Map([...src.matchAll(/(\w+)(?:: | = )\(\) => import\("\.\/(\w+)"\)/g)].map((m) => [m[1], `packages/native/${m[2]}.ts`]));
  for (const [, op, name] of src.matchAll(/(\w+): (\w+)(?=[,\n])/g)) if (at.has(name)) at.set(op, at.get(name)!);
  for (const [, op, file] of read("src/parts/index.ts").matchAll(/^op\("(\w+)", \(\) => import\("\.\/([\w/]+)"\)/gm)) at.set(op, `src/parts/${file}.ts`);
  return at;
})();
/** The npm packages an op's code reaches (its own body and the local code it calls, two files deep) and whether it has a browser branch. */
function look(op: string): Look {
  const lazy = lazyOps.get(op); // ADR 0154: registered in one list, each run from its own file
  if (lazy) return { file: lazy, pkgs: new Set(importsOf(read(lazy)).map((i) => i.spec).filter((n) => !/^(\.|@utopia\/)/.test(n))), web: /\bweb\b|isWeb\(\)/.test(read(lazy)) && !/^(?!.*b=)./.test(FEATURE[FEAT_OF_OP.get(op) ?? "core"].api ?? "") }; // its file names the web only to refuse it when the feature has no browser API
  const re = new RegExp(`defineNative\\(\\s*"${op}"|for \\(const \\w+ of \\[[^\\]]*"${op}"[^\\]]*\\]\\) defineNative`);
  const file = files.find((p) => /^(packages\/native|src)\/.*\.tsx?$/.test(p) && re.test(read(p)) && /run\s*:/.test(read(p).slice(read(p).search(re), read(p).search(re) + 400)));
  const out: Look = { file: file ?? files.find((p) => /^src\/.*\.tsx?$/.test(p) && new RegExp(`kind === "${op}"`).test(read(p))), pkgs: new Set(), web: false };
  if (!file) return out;
  const src = read(file), at = src.indexOf("defineNative(", src.search(re)), body = src.slice(at, closing(src, at + "defineNative".length));
  const seen = new Set<string>();
  const walk = (path: string, code: string, depth: number) => {
    out.web ||= /\bweb\b\s*[?&|)]|\(web\)|isWeb\(\)|navigator\.|document\.|window\.|globalThis\./.test(code);
    const ids = new Set(code.replace(/\/\*[\s\S]*?\*\/|(?<![:\\"'`])\/\/.*$/gm, "").match(/[A-Za-z_]\w*/g) ?? []); // a word in a comment is not a use ("when" read as reminders' `when`)
    for (const { names, spec } of importsOf(read(path))) {
      const bound = new Set((names.match(/[A-Za-z_$][\w$]*/g) ?? []).filter((n) => !["as", "type", "default"].includes(n))); if (![...ids].some((i) => bound.has(i))) continue;
      if (!spec.startsWith(".")) { out.pkgs.add(spec); continue; }
      const target = resolveLocal(path, spec);
      if (target?.startsWith("packages/native/") && depth > 0 && !seen.has(target)) { seen.add(target); out.web ||= files.some((p) => p.replace(/\.web\./, ".") === target && /\.web\./.test(p)); walk(target, read(target), depth - 1); }
    }
  };
  // a run may hand its work to a function further down the same file (record: tapRecord): read that too
  const own = [...new Set([...body.matchAll(/\b([A-Za-z_]\w*)\(call\)/g)].map((m) => m[1]))].map((id) => src.match(new RegExp(`^(?:const|(?:async )?function) ${id}\\b[\\s\\S]*?^\\}`, "m"))?.[0] ?? "");
  walk(file, [body, ...own].join("\n"), 2);
  return out;
}
const macOps = (() => {
  const out = new Map<string, string>();
  for (const p of files.filter((x) => /^desktop\/mac\/ops\/.*\.swift$/.test(x))) for (const blk of read(p).split(/\nenum /).slice(1)) { const n = blk.match(/static let name = "(\w+)"/)?.[1]; if (n && !/native: Bool \{ false \}/.test(blk)) out.set(n, p); }
  return out;
})();
const tauriOps = (() => {
  const out = new Map<string, string>();
  for (const p of files.filter((x) => /^desktop\/tauri\/src\/ops\/.*\.rs$/.test(x))) for (const m of read(p).matchAll(/pub const (?:NATIVE|OPS): &\[&str\] = &\[([^\]]*)\]/g)) for (const n of m[1].matchAll(/"(\w+)"/g)) out.set(n[1], p);
  return out;
})();
const TVOS_OFF = JSON.parse(read("scripts/tvos-off.json")) as string[];
const hasTvos = /@react-native-tvos\/config-tv/.test(read("app.json")) && /react-native-tvos@/.test(read("scripts/tv.mts")); // a TV build from the fork exists (ADR 0055); phone builds stay on stock react-native

// ---- building cells -------------------------------------------------------------------------------------------------------------------------------------------
const E = (cell: Cell, ev = ""): Entry => ({ cell, ev });
const empty = () => Object.fromEntries(FINE.map((x) => [x, E("missing")])) as Record<Fine, Entry>;
function apply(row: Row, feat: Feature) {
  for (const [fine, path, body] of feat.probe ?? []) { const p = find(path, body); if (p) row.fine[fine] = E(fine === "web" || (fine === "headset" && !p.startsWith("modules/")) ? "web" : "native", p); }
  if (feat.probe?.some(([x]) => x === "web") && !feat.probe.some(([x]) => x === "headset") && row.fine.web.cell === "web") row.fine.headset = { ...row.fine.web }; // the headset's browser is the web's
  for (const [fine, from] of Object.entries(INHERIT) as [Fine, Fine][]) if (feat.probe?.some(([x]) => x === from) && !feat.probe.some(([x]) => x === fine) && fine !== "headset" && fine !== "tvos" && row.fine[from].cell === "native" && row.fine[fine].cell !== "native" && fine !== "tvAndroid") row.fine[fine] = { ...row.fine[from] };
  for (const fine of FINE) if ((feat.hw ?? []).some((h) => LACKS[fine].includes(h))) row.fine[fine] = E("n/a", `no ${(feat.hw ?? []).find((h) => LACKS[fine].includes(h))} on this platform`);
  if (feat.surface) for (const fine of FINE) if (!row.api[fine] && row.fine[fine].cell !== "native") row.fine[fine] = E("n/a", "this surface does not exist here");
  return row;
}
function opRow(op: string): Row {
  const fid = FEAT_OF_OP.get(op), feat = FEATURE[fid ?? "core"], l = look(op), fine = empty();
  const pure = !feat.api;
  const p = [...l.pkgs].map(pkg);
  const on = (k: "android" | "ios") => (pure ? !!l.file : p.some((x) => x[k]) || (!!l.file && p.every((x) => !x.native)));
  const nat = [...l.pkgs].filter((n) => pkg(n).native), ev = l.file ? `${l.file}${nat.length ? ` (${nat.join(", ")})` : ""}` : "no run handler registered";
  for (const k of ["android", "ios"] as const) fine[k] = on(k) ? E("native", ev) : E("missing", ev);
  fine.ipados = { ...fine.ios }; fine.tvAndroid = { ...fine.android };
  const web = l.web || p.some((x) => x.web && x.native) ? E("web", ev) : E(pure && l.file ? "web" : "missing", ev);
  const tauri = tauriOps.has(op) ? E("native", tauriOps.get(op)!) : web, noWindows = op === "badge"; // Windows shows a badge as a taskbar overlay icon: not drawn yet, so its cell stays web
  Object.assign(fine, { web, windows: noWindows ? web : tauri, linux: tauri, headset: web, mac: macOps.has(op) ? E("native", macOps.get(op)!) : web });
  const noTvos = [...l.pkgs].filter((n) => TVOS_OFF.includes(n)); // a library with no tvOS build is stubbed there (scripts/tvos-off.json), so the op is not native on Apple TV
  fine.tvos = hasTvos ? (noTvos.length ? E("fallback", `no tvOS build of ${noTvos.join(", ")}: shown mirrored from a phone (ADR 0034)`) : { ...fine.ios }) : pure ? E("fallback", "no native tvOS build: the screen is mirrored from a phone (ADR 0034)") : E("missing", "no native tvOS build");
  for (const k of ["wearos", "watchos", "auto", "carplay"] as const) fine[k] = E("missing", "the watch and car apps draw the glance and ask the phone; this op is not on the wrist yet");
  if (feat.id === "ar") for (const k of ["android", "ios", "ipados", "tvAndroid"] as Fine[]) fine[k] = E("fallback", `${ev}: Scene Viewer / AR Quick Look, the system viewers`);
  return apply({ kind: "op", id: op, feature: feat.id, api: apiOf(feat.api), fine }, feat);
}
const RN: Fine[] = ["android", "ios", "ipados", "tvAndroid"];
const DEVICE_FINE: Record<string, Fine[]> = { phone: ["android", "ios"], tablet: ["ipados", "android"], desktop: ["mac", "windows", "linux"], web: ["web"], headset: ["headset"] };
const rendererFile = (name: string) => files.filter((p) => /^packages\/core\/.*\.tsx$/.test(p)).find((p) => new RegExp(`(^|[\\s,{(])${name}\\s*[:=(]|case "${name}"|"${name}"`).test(read(p))) ?? "packages/kit/catalog/utopiaCatalog.tsx";
const NO_TVOS: Record<string, string> = { Slider: "@react-native-community/slider", DateTimeInput: "@react-native-community/datetimepicker", Rive: "rive-react-native", Embed: "react-native-webview", Game: "react-native-webview" };
function componentRow(name: string, kind: Row["kind"] = "component"): Row {
  const spec = specOf(name), cap = MANIFESTS.find((m) => name in m.components), file = rendererFile(name), fine = empty();
  const feat = FEATURE[name === "ARScene" ? "ar" : "shell"];
  const api: Partial<Record<Fine, string>> = Object.fromEntries(([...RN, "tvos"] as Fine[]).map((x) => [x, "native view"]));
  const web = E("web", file);
  Object.assign(fine, Object.fromEntries(RN.map((x) => [x, E("native", file)])), { web, mac: E("web", "desktop/mac/main.swift (the page in a web view)"), windows: web, linux: web, headset: web });
  const lib = NO_TVOS[name]; // a component drawn by a library that has no tvOS build (scripts/tvos-off.json) is not native on Apple TV
  fine.tvos = hasTvos ? (lib ? E("fallback", `no tvOS build of ${lib}: shown mirrored from a phone (ADR 0034)`) : E("native", file)) : E("fallback", "packages/util/tv.ts (TV view mirrored from a phone, ADR 0034)");
  for (const k of ["wearos", "watchos", "auto", "carplay"] as const) {
    const dirs = k === "wearos" ? /^plugins\/wear\/.*\.kt$/ : k === "watchos" ? /^targets\/watch\/.*\.swift$/ : k === "auto" ? /^modules\/utopia-voice\/.*\.kt$/ : /^plugins\/car\/.*\.swift$/;
    const hit = files.find((p) => dirs.test(p) && new RegExp(`"${name}"`).test(read(p)));
    const own = k === "wearos" || k === "watchos"; // the watch apps draw the glance's nodes with SwiftUI and Compose themselves; the car screens stay templates
    fine[k] = hit ? (own && !(k === "wearos" && name === "Map") ? E("native", hit) : E("fallback", hit)) : E("missing", "not drawn on this surface"); // Wear: a map view needs the builder's own Maps key (ADR 0057), so Map is the distance and a hand-off
  }
  const hw = spec?.permission ? [PERM_HW[spec.permission] ?? ""].filter(Boolean) : [];
  const devices = cap && typeof cap.targets !== "function" ? cap.targets.devices : undefined;
  if (devices) { const ok = new Set(devices.flatMap((d) => DEVICE_FINE[d] ?? [])); for (const x of FINE) if (!ok.has(x) && !hw.some((h) => LACKS[x].includes(h))) fine[x] = E("missing", `manifest ${cap!.name}: devices ${devices.join(", ")}`); }
  if (name === "ARScene") for (const x of ["android", "ios", "ipados"] as Fine[]) fine[x] = has("modules/utopia-ar/expo-module.config.json") ? E("native", "modules/utopia-ar") : E("fallback", "src/parts/ar/ops.ts (Scene Viewer / AR Quick Look, system viewers)");
  if (name === "ARScene") { const x = files.find((p) => /^packages\/core\/ar\.tsx$/.test(p) && /immersive-ar|WebXR/.test(read(p))); if (x) fine.web = fine.headset = E("web", `${x} (WebXR)`); }
  if (name === "ARScene") { const v = files.find((p) => /^modules\/utopia-ar\/visionos\/.*\.swift$/.test(p)), a = files.find((p) => /^modules\/utopia-ar\/androidxr\/.*\.kt$/.test(p)); if (v && a) fine.headset = E("native", `${v} (RealityKit) and ${a} (SceneCore)`); }
  const row: Row = { kind, id: name, feature: feat.id, api, fine };
  for (const x of FINE) if (hw.some((h) => LACKS[x].includes(h))) row.fine[x] = E("n/a", `no ${hw[0]} on this platform`);
  return row;
}
function blockRow(name: string): Row {
  const m = MANIFESTS.find((x) => x.name === name)!, owner = Object.keys(m.components)[0], comp = componentRow(owner);
  return { kind: "block", id: `block:${name}`, feature: comp.feature, api: {}, fine: comp.fine };
}
function famRow(fam: string): Row {
  const fid = FEAT_OF_FAM.get(fam) ?? "shell", feat = FEATURE[fid], fine = empty(), src = has(`src/shell/sys/${fam}.ts`) ? `src/shell/sys/${fam}.ts` : "src/shell/capabilities.ts";
  Object.assign(fine, Object.fromEntries(FINE.map((x) => [x, RN.includes(x) ? E("native", src) : x === "web" || x === "mac" || x === "windows" || x === "linux" || x === "headset" ? E("web", src) : x === "tvos" ? E("fallback", "mirrored from a phone") : E("missing", "not the runtime")])));
  const row: Row = { kind: "capability", id: fam, feature: fid, api: apiOf(feat.api), fine };
  if (fid === "shell") row.api = {};
  else for (const x of FINE) { const probed = (feat.probe ?? []).some(([p]) => p === x); if (!probed && row.api[x] && row.fine[x].cell !== "n/a" && !RN.includes(x)) row.fine[x] = E("web", src); }
  return apply(row, feat);
}
function surfaceRow(feat: Feature): Row {
  const fine = empty(), row: Row = { kind: "surface", id: feat.id, feature: feat.id, api: apiOf(feat.api, true), fine };
  for (const x of FINE) fine[x] = E("missing", "no code for it yet");
  return apply(row, feat);
}

export function build() {
  const families = [...new Set([...(JSON.parse(readFileSync(join(root, "packages/spec/v2/capabilities.json"), "utf8")) as { providers: { name: string }[]; ops: { name: string }[] }).providers.map((p) => p.name), ...(JSON.parse(readFileSync(join(root, "packages/spec/v2/capabilities.json"), "utf8")) as { ops: { name: string }[] }).ops.map((o) => o.name.split(".")[0])])].sort();
  const blocks = MANIFESTS.map((m) => m.name), comps = [...new Set([...BASIC_COMPONENT_TYPES, ...UTOPIA_COMPONENTS, ...KIT_COMPONENTS])];
  const rows = [...comps.map((c) => componentRow(c)), ...blocks.map(blockRow), ...Object.keys(NATIVE).map(opRow), ...families.map(famRow), ...FEATURES.filter((x) => x.surface).map(surfaceRow)];
  // A headset runs the web build in its own browser (Quest Browser, Safari on Vision Pro): where the browser API behind a row is used, the headset's cell is as native as the browser gets.
  for (const r of rows) if (r.fine.headset.cell === "web" && r.api.headset && r.kind !== "component" && r.kind !== "block") r.fine.headset = E("native", `${r.fine.headset.ev} (the headset's own browser: ${r.api.headset})`);
  for (const r of rows) for (const k of ["wearos", "watchos"] as const) { const why = WATCH_NA[`${r.kind}:${r.id}`]; if (why) r.fine[k] = E("n/a", why); }
  const unmapped = Object.keys(NATIVE).filter((o) => !FEAT_OF_OP.has(o));
  return { rows, unmapped };
}

// ---- gaps, columns, output ------------------------------------------------------------------------------------------------------------------------------------
/** A cell below what the platform's own API gives: not native (web is native on the web column, and on desktops and headsets for components, which share one renderer). */
export function isGap(row: Row, fine: Fine, e: Entry): boolean {
  if (e.cell === "n/a" || e.cell === "native" || !row.api[fine]) return false;
  return !(e.cell === "web" && fine === "web");
}
const worst = (es: Entry[]): Entry => { const live = es.filter((e) => e.cell !== "n/a"); return live.length ? live.reduce((a, b) => (RANK[b.cell] < RANK[a.cell] ? b : a)) : es[0]; };
export const columnOf = (row: Row, c: Column): Entry => { const es = COLUMNS[c].map((x) => row.fine[x]), w = worst(es); return { cell: w.cell, ev: [...new Set(es.map((e) => e.ev))].join(" | ") }; };
export const gapsOf = (rows: Row[]) => rows.flatMap((r) => FINE.filter((x) => isGap(r, x, r.fine[x])).map((x) => ({ row: r, fine: x, bridge: (FEATURE[r.feature]?.bridge?.[x] ?? DEFAULT_BRIDGE[x]) as string })));
export const live = (rows: Row[]) => Object.fromEntries(FINE.map((x) => [x, rows.some((r) => r.fine[x].cell === "native")])) as Record<Fine, boolean>;
export const counts = (rows: Row[]) => Object.fromEntries(Object.keys(COLUMNS).map((c) => [c, Object.fromEntries((["native", "web", "fallback", "missing", "n/a"] as Cell[]).map((k) => [k, rows.filter((r) => columnOf(r, c as Column).cell === k).length]))])) as Record<Column, Record<Cell, number>>;

const SYM: Record<Cell, string> = { native: "N", web: "W", fallback: "F", missing: "**M**", "n/a": "·" };
export function render(rows: Row[]) {
  const cols = Object.keys(COLUMNS) as Column[], gaps = gapsOf(rows), by = new Map<string, typeof gaps>();
  for (const g of gaps) by.set(g.bridge, [...(by.get(g.bridge) ?? []), g]);
  const ranked = [...by].sort((a, b) => b[1].length - a[1].length || BRIDGES[a[0]].effort - BRIDGES[b[0]].effort);
  const head = `---\ntitle: First-class matrix\nsummary: Whether each component, native op, capability and OS surface is native on each platform, generated from the code.\n---\n\n<!-- Generated by scripts/first-class.mts. Edit that script, not this file. -->\n\n# First-class matrix\n\nOwner rule (UTOPIA.md, item 8): every feature is first-class on every platform it can run on, with the platform's own API where one exists and no degraded stand-in. Cells: **N** native (a module, plugin or native file is in the repo), **W** web (a browser API: the best the web column can be, a stand-in elsewhere), **F** fallback (it runs, through something lesser), **M** missing (the platform has hardware and an API, we have no path), **·** n/a (the platform physically can't). A column of two platforms (tv, watch, car) shows the worse of them. The evidence for each cell is in \`first-class.json\`.\n\nCheck: \`npx tsx scripts/first-class.mts --check\`. \`test/first-class.test.ts\` fails when a cell gets worse than the committed \`first-class.json\`, or when a new row is below native where its platform is already live and has a native API.\n\n`;
  const sum = `## Counts per platform\n\n| Platform | native | web | fallback | missing | n/a |\n| --- | --- | --- | --- | --- | --- |\n${cols.map((c) => { const k = counts(rows)[c]; return `| ${c} | ${k.native} | ${k.web} | ${k.fallback} | ${k.missing} | ${k["n/a"]} |`; }).join("\n")}\n\n`;
  const kinds: Row["kind"][] = ["component", "block", "op", "capability", "surface"], title: Record<string, string> = { component: "Components", block: "Block capabilities (packages/capabilities)", op: "Native ops", capability: "Shell capability families (packages/spec/v2/capabilities.json)", surface: "OS surfaces" };
  const tables = kinds.map((k) => `## ${title[k]}\n\n| Row | Feature | ${cols.join(" | ")} |\n| --- | --- | ${cols.map(() => "---").join(" | ")} |\n${rows.filter((r) => r.kind === k).map((r) => `| \`${r.id}\` | ${r.feature} | ${cols.map((c) => SYM[columnOf(r, c).cell]).join(" | ")} |`).join("\n")}\n`).join("\n");
  const rk = `## Gaps by bridge (fewest bridges that fill the most cells, least code first on a tie)\n\nA gap is a cell below native where the platform has a native API for the feature. Components count only on Android, iOS, iPadOS and TV (one renderer draws them everywhere else).\n\n| # | Bridge | Cells | Effort (1 least) | Libraries and licences |\n| --- | --- | --- | --- | --- |\n${ranked.map(([b, g], i) => `| ${i + 1} | ${BRIDGES[b].name} | ${g.length} | ${BRIDGES[b].effort} | ${BRIDGES[b].libs} |`).join("\n")}\n`;
  const detail = ranked.map(([b, g], i) => { const byRow = new Map<string, string[]>(); for (const x of g) byRow.set(`${x.row.kind === "component" ? "" : x.row.kind + " "}${x.row.id}`, [...(byRow.get(`${x.row.kind === "component" ? "" : x.row.kind + " "}${x.row.id}`) ?? []), x.fine]); return `### ${i + 1}. ${BRIDGES[b].name}\n\n${BRIDGES[b].note}. Fills: ${[...byRow].map(([r, fs]) => `\`${r}\` (${fs.join(", ")})`).join("; ")}.\n`; }).join("\n");
  return head + sum + rk + "\n" + detail + "\n" + tables;
}
export const payload = (rows: Row[]) => ({ note: "Generated by scripts/first-class.mts. Cells: native, web, fallback, missing, n/a; ev is the file that proves the cell.", rows: rows.map((r) => ({ kind: r.kind, id: r.id, feature: r.feature, api: r.api, fine: r.fine })) });

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { rows, unmapped } = build(), md = render(rows), json = JSON.stringify(payload(rows), null, 1) + "\n", mdPath = join(root, "docs/reference/first-class.md"), jsonPath = join(root, "docs/reference/first-class.json");
  if (unmapped.length) { console.error(`first-class: native ops with no feature: ${unmapped.join(", ")} (map them in FEATURES)`); process.exit(1); }
  if (process.argv.includes("--check")) {
    const stale = (p: string, s: string) => !existsSync(p) || readFileSync(p, "utf8") !== s;
    if (stale(mdPath, md) || stale(jsonPath, json)) { console.error("first-class: docs/reference/first-class.{md,json} are out of date: run npx tsx scripts/first-class.mts"); process.exit(1); }
  } else {
    writeFileSync(mdPath, md); writeFileSync(jsonPath, json);
    const k = counts(rows);
    console.log(Object.entries(k).map(([c, v]) => `${c}: native ${v.native}, web ${v.web}, fallback ${v.fallback}, missing ${v.missing}, n/a ${v["n/a"]}`).join("\n"));
  }
}
