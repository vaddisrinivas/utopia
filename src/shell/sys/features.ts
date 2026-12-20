import { Platform } from "react-native";
import { TASK, backgroundRun } from "../../../packages/runner/background";
import { GEOFENCE_TASK } from "../../../packages/native/geofence";
import { library, native, registerPush } from "../../../packages/device/device";
import { link } from "../../brand";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
import { lazyApp } from "./kit";
const app = lazyApp("features");
const web = Platform.OS === "web", ios = Platform.OS === "ios";
/** A row (the package's own table): its label is the device scripts' test id, so keep it; `kind` is tried through native(), else RUN has its check. */
type Feature = { label: string; icon: string; kind?: string; args?: unknown; note?: string; noteIos?: string };
const groups = () => (app.get() as unknown as { messages: { createSurface: { dataModel: { groups: unknown } } }[] }).messages[0].createSurface.dataModel.groups as { title: string; rows: Feature[] }[]; // after the app is loaded
const res: Record<string, string> = {}; // by label: a feature may have two rows
let play = ""; // the last voice note, for its Play

/** Optional native modules, absent on web and in older builds. */
const opt = <T>(name: () => T): T | null => {
  if (web) return null;
  try { return name(); } catch { return null; }
};

/** Things that only show their worth on a real phone, each with a check that says plainly whether it's ready and what to do next. */
const RUN: Record<string, () => Promise<string>> = {
  "Write a test NFC tag": async () => ((await native("nfc", { write: link("settings/features") })) === undefined ? w("Written") : w("Written: tap the tag to try it")),
  "Push from outside": async () => { const r = await registerPush(); if (!r.ok) throw new Error(r.why ?? w("Not available")); return w("Ready: this phone can get push"); },
  "Place triggers (arrive / leave)": async () => {
    if (web) throw new Error(w("Phones only: browsers and computers can't watch places"));
    const Loc = opt(() => require("expo-location") as typeof import("expo-location"));
    if (!Loc) throw new Error(w("This build has no location"));
    const bg = await Loc.getBackgroundPermissionsAsync();
    if (!bg.granted) {
      const asked = (await Loc.requestForegroundPermissionsAsync()).granted && (await Loc.requestBackgroundPermissionsAsync()).granted;
      if (!asked) throw new Error(w(ios ? 'Set Location for Utopia to "Allow all the time" ("Always") in the phone\'s settings' : 'Set Location for Utopia to "Allow all the time" in the phone\'s settings'));
    }
    const on = await Loc.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
    return on ? w("Ready, and watching your place rules") : w("Ready: add a place rule in Workflows to start watching");
  },
  "Home-screen widget": async () => {
    if (web) throw new Error(w("Phones only: add Utopia to your home screen as an app instead"));
    const n = library.pinned().length;
    return n ? w(n === 1 ? "Shows numbers from your 1 pinned app" : "Shows numbers from your {n} pinned apps", { n }) : w("Pin an app first (long-press it on Home), then add the widget");
  },
  "Background runs": async () => {
    if (web) throw new Error(w("Phones only: here they catch up each time you open Utopia"));
    const BT = opt(() => require("expo-background-task") as typeof import("expo-background-task"));
    const TM = opt(() => require("expo-task-manager") as typeof import("expo-task-manager"));
    if (!BT || !TM) throw new Error(w("This build has no background runs"));
    if ((await BT.getStatusAsync()) !== BT.BackgroundTaskStatus.Available) throw new Error(ios ? w("Turn on Background App Refresh for Utopia in the phone's settings") : w("The phone restricts Utopia in the background: set its battery use to Unrestricted"));
    if (!(await TM.isTaskRegisteredAsync(TASK))) throw new Error(w("Not set up yet: close and reopen Utopia"));
    return (await backgroundRun()) ? w("Ready, and one run just went through") : w("Set up, but a run failed: see Diagnostics");
  },
};
const show = (v: unknown) => (v === undefined ? "done" : typeof v === "string" ? (v.length > 60 ? `${v.slice(0, 60)}…` : v) : JSON.stringify(v));
const english = (shown: unknown) => groups().flatMap((g) => g.rows).find((r) => w(r.label) === shown)?.label ?? String(shown); // a row is tried by its English label whatever language it shows
const one = (text?: string) => (text ? [{ text, tone: text.startsWith("✗") ? "bad" : "" }] : []); // a failure reads red, as before

/** Settings › Phone features: every phone capability apps can use, grouped, each tried for real with Test; a ✗ says what to change. */
provide("features", "Phone capabilities grouped, each with its note and the result of its last test", () => ({
  groups: groups().map((g) => ({
    title: w(g.title),
    rows: g.rows.map((x) => ({ label: w(x.label), icon: x.icon, note: one(((ios && x.noteIos) || x.note) && w((ios && x.noteIos) || x.note || "")), result: one(res[x.label]), play: x.kind === "record" && play ? [{}] : [] })),
  })),
}), { warm: () => void (Object.keys(res).forEach((k) => delete res[k]), (play = "")) });
ops("features", {
  busy: ["Mark a row as running", "label:string", (a) => void (res[english(a.label)] = "…")],
  test: ["Try one phone feature for real; the result shows on its row", "label:string", async (a) => {
    const x = groups().flatMap((g) => g.rows).find((r) => r.label === english(a.label));
    if (!x) return;
    try {
      const v = RUN[x.label] ? await RUN[x.label]() : await native(x.kind!, x.kind === "addEvent" ? { ...(x.args as object), at: new Date(Date.now() + 36e5).toISOString() } : x.args);
      res[x.label] = v === undefined && /^(pick|scan|addEvent|smsCode)/.test(x.kind ?? "") ? "Cancelled" : `✓ ${show(v)}`;
      if (x.kind === "record" && typeof v === "string" && v !== "recording") play = v;
    } catch (e) {
      res[x.label] = `✗ ${(e as Error).message}`;
    }
  }],
  play: ["Play the last recorded voice note", "", () => native("play", play)],
});
export const features = system("features", app);
