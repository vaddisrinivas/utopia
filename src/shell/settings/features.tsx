import { useState } from "react";
import { Platform, Text, View } from "react-native";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Btn, Muted, Row, Section } from "../../renderer/ui";
import { TASK, backgroundRun } from "../../utopia/background";
import { library, native, registerPush } from "../../utopia/device";
import { GEOFENCE_TASK } from "../../utopia/geofence";
import { link } from "../../brand";

const { color: c, size: t } = theme;
const web = Platform.OS === "web", ios = Platform.OS === "ios";
const inAnHour = () => new Date(Date.now() + 36e5).toISOString();

/** A row: what it is, and either a phone feature (`kind`, tried through native()) or a check of its own (`run`). Labels are the device scripts' test ids: keep them. */
type Feature = { icon: string; label: string; kind?: string; args?: () => unknown; run?: () => Promise<string>; note?: string };
const f = (kind: string, icon: string, label: string, args?: () => unknown): Feature => ({ kind, icon, label, args });

/** Optional native modules, absent on web and in older builds. */
const opt = <T,>(name: () => T): T | null => {
  if (web) return null;
  try { return name(); } catch { return null; }
};

/** Things that only show their worth on a real phone, each with a check that says plainly whether it's ready and what to do next. */
const PHONE: Feature[] = [
  f("nfc", "nfc", "NFC tag"),
  {
    icon: "edit", label: "Write a test NFC tag", note: "Writes a link to this page onto a blank or rewritable tag. Tap the tag later and Utopia opens here.",
    run: async () => ((await native("nfc", { write: link("settings/features") })) === undefined ? "Written" : "Written: tap the tag to try it"),
  },
  {
    icon: "campaign", label: "Push from outside", note: "Lets your always-on runner or a webhook reach this phone while Utopia is closed.",
    run: async () => { const r = await registerPush(); if (!r.ok) throw new Error(r.why ?? "Not available"); return "Ready: this phone can get push"; },
  },
  {
    icon: "place", label: "Place triggers (arrive / leave)", note: "Make a rule in an app's Workflows: When I arrive at or leave a place. This checks that the phone can watch places with Utopia closed.",
    run: async () => {
      if (web) throw new Error("Phones only: browsers and computers can't watch places");
      const Loc = opt(() => require("expo-location") as typeof import("expo-location"));
      if (!Loc) throw new Error("This build has no location");
      const bg = await Loc.getBackgroundPermissionsAsync();
      if (!bg.granted) {
        const asked = (await Loc.requestForegroundPermissionsAsync()).granted && (await Loc.requestBackgroundPermissionsAsync()).granted;
        if (!asked) throw new Error(`Set Location for Utopia to "Allow all the time"${ios ? ' ("Always")' : ""} in the phone's settings`);
      }
      const on = await Loc.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
      return on ? "Ready, and watching your place rules" : "Ready: add a place rule in Workflows to start watching";
    },
  },
  {
    icon: "widgets", label: "Home-screen widget", note: ios ? "Long-press your home screen, tap +, find Utopia and add the widget." : "Long-press your home screen, tap Widgets, find Utopia and drag it out.",
    run: async () => {
      if (web) throw new Error("Phones only: add Utopia to your home screen as an app instead");
      const n = library.pinned().length;
      return n ? `Shows numbers from your ${n} pinned app${n === 1 ? "" : "s"}` : "Pin an app first (long-press it on Home), then add the widget";
    },
  },
  {
    icon: "update", label: "Background runs", note: "Runs apps' schedules and timed workflow rules while Utopia is closed, about every 15 minutes when the phone allows.",
    run: async () => {
      if (web) throw new Error("Phones only: here they catch up each time you open Utopia");
      const BT = opt(() => require("expo-background-task") as typeof import("expo-background-task"));
      const TM = opt(() => require("expo-task-manager") as typeof import("expo-task-manager"));
      if (!BT || !TM) throw new Error("This build has no background runs");
      if ((await BT.getStatusAsync()) !== BT.BackgroundTaskStatus.Available) throw new Error(ios ? "Turn on Background App Refresh for Utopia in the phone's settings" : "The phone restricts Utopia in the background: set its battery use to Unrestricted");
      if (!(await TM.isTaskRegisteredAsync(TASK))) throw new Error("Not set up yet: close and reopen Utopia");
      return (await backgroundRun()) ? "Ready, and one run just went through" : "Set up, but a run failed: see Diagnostics";
    },
  },
];

/** Every phone capability apps can use, grouped, each with a live test. */
const GROUPS: [title: string, rows: Feature[]][] = [
  ["Needs a real phone", PHONE],
  ["Notifications", [
    f("notify", "notifications", "Reminder in 5 s, then daily", () => ({ id: "test", title: "Utopia", body: "Reminders work. Cancel the daily one in Settings.", inSeconds: 5, repeat: "day" })),
    f("notify", "notifications-off", "Cancel the daily reminder", () => ({ cancel: "test" })),
    f("badge", "circle-notifications", "App badge 3", () => 3),
  ]],
  ["Camera & media", [
    f("pickImage", "photo-camera", "Camera & photos", () => ({ camera: true })),
    f("pickVideo", "videocam", "Video", () => ({ camera: true, seconds: 10 })),
    f("scan", "qr-code-scanner", "QR / barcode scan"),
    f("record", "fiber-manual-record", "Voice note (tap again to stop)"),
    f("dictate", "mic", "Dictation (speech → text)"),
    f("speak", "volume-up", "Speak", () => "Hello from Utopia"),
    f("pickFile", "description", "Files"),
    f("print", "print", "Print", () => ({ title: "Utopia", text: "**Printing** works.\n\n- from any app\n- markdown in, paper out" })),
    f("pdf", "picture-as-pdf", "PDF", () => ({ title: "Utopia", text: "A *PDF* made on this device." })),
  ]],
  ["Location & motion", [
    f("location", "location-on", "GPS location"),
    f("address", "home", "Address from GPS"),
    f("heading", "explore", "Compass"),
    f("steps", "directions-walk", "Steps today"),
    f("motion", "screen-rotation", "Shake within 5 s", () => ({ shake: 5 })),
    f("pressure", "terrain", "Pressure & altitude"),
    f("openUrl", "map", "Open maps", () => "https://maps.google.com/?q=47.6062,-122.3321"),
    f("navigate", "directions", "Directions", () => ({ to: "Space Needle, Seattle" })),
  ]],
  ["Calendar, contacts & health", [
    f("addEvent", "event", "Calendar event", () => ({ title: "Utopia test", at: inAnHour(), minutes: 15 })),
    f("events", "calendar-month", "Next 7 days in your calendar", () => ({ days: 7 })),
    f("pickContact", "contacts", "Contacts"),
    f("health", "favorite", "Sleep, last 7 nights", () => ({ type: "sleep", days: 7 })),
  ]],
  ["Calls & messages", [
    f("call", "phone", "Phone call", () => "+15550100"),
    f("sms", "sms", "Text message", () => ({ phone: "+15550100", text: "Hi from Utopia" })),
    f("email", "email", "Email", () => ({ subject: "Utopia", text: "Email works" })),
    f("smsCode", "password", "Code from your next text (Android)"),
    f("share", "ios-share", "Share sheet", () => "Shared from Utopia"),
  ]],
  ["Security & feel", [
    f("unlock", "fingerprint", "Face ID / fingerprint", () => ({ reason: "Test unlock" })),
    f("haptic", "vibration", "Haptics"),
    f("awake", "wb-sunny", "Keep screen on"),
    f("brightness", "brightness-6", "Brightness to 80%", () => 80),
  ]],
  ["This device", [
    f("battery", "battery-full", "Battery"),
    f("device", "smartphone", "This device"),
    f("network", "wifi", "Network"),
    f("locale", "language", "Language & region"),
    f("clipboard", "content-copy", "Copy", () => "Copied by Utopia"),
    f("paste", "content-paste", "Paste"),
    f("settings", "settings", "Open system settings"),
  ]],
];
const show = (v: unknown) => (v === undefined ? "done" : typeof v === "string" ? (v.length > 60 ? `${v.slice(0, 60)}…` : v) : JSON.stringify(v));

/** What apps can use on this device, grouped, each tried for real with Test. */
export function Features() {
  const [results, setResults] = useState<Record<string, string>>({}); // by label: a feature may have two rows
  const test = async (x: Feature) => {
    setResults((r) => ({ ...r, [x.label]: "…" }));
    try {
      const v = x.run ? await x.run() : await native(x.kind!, x.args?.());
      setResults((r) => ({ ...r, [x.label]: v === undefined && /^(pick|scan|addEvent|smsCode)/.test(x.kind ?? "") ? "Cancelled" : `✓ ${show(v)}` }));
      if (x.kind === "record" && typeof v === "string" && v !== "recording") setResults((r) => ({ ...r, play: v }));
    } catch (e) {
      setResults((r) => ({ ...r, [x.label]: `✗ ${(e as Error).message}` }));
    }
  };
  return (
    <View style={{ gap: theme.space(5) }}>
      <Muted>What apps can use on this {web ? "browser" : "phone"}. Tap Test to try each one for real; a ✗ says what to change.</Muted>
      {GROUPS.map(([title, rows]) => (
        <Section key={title} title={title}>
          {rows.map((x) => (
            <Row key={x.label}>
              {glyph(x.icon, 20, c.muted)}
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: t.lg }}>{x.label}</Text>
                {x.note ? <Muted>{x.note}</Muted> : null}
                {results[x.label] ? <Text style={{ color: results[x.label].startsWith("✗") ? c.danger : c.muted, fontSize: t.sm }}>{results[x.label]}</Text> : null}
              </View>
              {x.kind === "record" && results.play ? <Btn icon="play-arrow" a11y="Play the recording" onPress={() => void native("play", results.play)} /> : null}
              <Btn label="Test" testID={`test:${x.label}`} onPress={() => void test(x)} />
            </Row>
          ))}
        </Section>
      ))}
    </View>
  );
}
