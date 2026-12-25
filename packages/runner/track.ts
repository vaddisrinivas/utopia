// Recording a route with the screen off (natives trackStart, trackRoute, trackStop; packages/native/trackOps.ts): expo-location's background updates (a foreground service with its notification on Android,
// the blue indicator on iPhone), kept on this device only, one route per app. The accuracy follows the battery, and a nearly empty phone stops and keeps what it has. geofence.ts defines the task the
// system wakes (`wake`). The web records while the page is open.
import { unasked } from "@utopia/net/rules";
import { library } from "@utopia/util/libraryPort";
import { ls, readJson } from "@utopia/util/store";
import { w } from "@utopia/util/say";
import { perms } from "@utopia/runtime/perms";
import type * as Location from "expo-location";

export const TRACK_TASK = "utopia-track";
/** One fix: degrees, ms since 1970, metres above sea level, and how far off it may be in metres. */
export type Point = { lat: number; lng: number; t: number; alt?: number; acc?: number };
export type Accuracy = "high" | "balanced" | "low";
export type Track = { on: boolean; name: string; ask: Accuracy | "auto"; n: number; note?: string };
const LIST = "utopia:tracks", KEY = (app: string) => `utopia:track:${app}`, PART = 500; // a route is kept in parts, so a fix rewrites one small part
const read = <T>(k: string, none: T): T => readJson(k, none) ?? none;
const write = (k: string, v: unknown) => ls().setItem(k, JSON.stringify(v));

export const trackOf = (app: string) => read<Track | null>(KEY(app), null);
export const routeOf = (app: string): Point[] => Array.from({ length: Math.ceil((trackOf(app)?.n ?? 0) / PART) }, (_, i) => read<Point[]>(`${KEY(app)}:${i}`, [])).flat();
/** The apps recording now. */
export const tracking = () => read<string[]>(LIST, []).filter((app) => trackOf(app)?.on);
export function save(app: string, t: Track | null) {
  if (t) write(KEY(app), t);
  else {
    for (let i = 0, n = trackOf(app)?.n ?? 0; i * PART < n; i++) ls().removeItem(`${KEY(app)}:${i}`);
    ls().removeItem(KEY(app));
  }
  write(LIST, [...read<string[]>(LIST, []).filter((x) => x !== app), ...(t?.on ? [app] : [])]);
}
export function addFixes(app: string, pts: Point[]) {
  const t = trackOf(app);
  if (!t?.on) return;
  for (const p of pts) {
    const k = `${KEY(app)}:${Math.floor(t.n / PART)}`;
    write(k, t.n % PART ? [...read<Point[]>(k, []), p] : [p]);
    t.n++;
  }
  write(KEY(app), t);
}

export type Battery = { level: number; charging: boolean; saver?: boolean };
export type Plan = { accuracy: Accuracy; meters: number; ms: number; stop: boolean };
const PLANS: Omit<Plan, "stop">[] = [{ accuracy: "high", meters: 10, ms: 5000 }, { accuracy: "balanced", meters: 25, ms: 15000 }, { accuracy: "low", meters: 100, ms: 60000 }];
/** How closely to follow: the closest any recording app asked for ("auto": the battery decides), a step less under 15%, and not at all under 5%. */
export function trackPlan(b: Battery, asks: Track["ask"][] = ["auto"]): Plan {
  const auto = b.charging || (b.level > 0.5 && !b.saver) ? 0 : b.level > 0.2 ? 1 : 2, step = Math.min(...asks.map((a) => (a === "auto" ? auto : PLANS.findIndex((p) => p.accuracy === a))));
  return { ...PLANS[!b.charging && b.level <= 0.15 ? Math.min(2, step + 1) : step], stop: !b.charging && b.level <= 0.05 };
}
async function battery(): Promise<Battery> {
  const B = await import("expo-battery"), [level, st, saver] = await Promise.all([B.getBatteryLevelAsync(), B.getBatteryStateAsync(), B.isLowPowerModeEnabledAsync()]);
  return { level: level < 0 ? 1 : level, charging: st === B.BatteryState.CHARGING || st === B.BatteryState.FULL, saver }; // -1: the phone can't say
}

let now: string | null = null; // the plan the system runs, since this start of Utopia
/** Starts, changes or stops the system's updates to fit who is recording. Phones only. */
export async function follow(): Promise<void> {
  const L = await import("expo-location"), apps = tracking(), plan = apps.length ? trackPlan(await battery(), apps.map((a) => trackOf(a)!.ask)) : null, on = await L.hasStartedLocationUpdatesAsync(TRACK_TASK);
  if (plan?.stop) for (const app of apps) save(app, { ...trackOf(app)!, on: false, note: w("Stopped to save the battery") });
  if (!plan || plan.stop) {
    now = null;
    if (on) await L.stopLocationUpdatesAsync(TRACK_TASK);
  } else if (!on || now !== plan.accuracy) {
    await L.startLocationUpdatesAsync(TRACK_TASK, options(L, plan)); // starting again replaces the running one
    now = plan.accuracy;
  }
}
const options = (L: typeof Location, p: Plan): Location.LocationTaskOptions => ({
  accuracy: { high: L.Accuracy.High, balanced: L.Accuracy.Balanced, low: L.Accuracy.Low }[p.accuracy], distanceInterval: p.meters, timeInterval: p.ms,
  activityType: L.ActivityType.Fitness, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true, // a paused iPhone would not start again by itself
  foregroundService: { notificationTitle: w("Recording your route"), notificationBody: w("Open Utopia to stop it."), killServiceOnDestroy: false },
});

type Fix = { coords: { latitude: number; longitude: number; altitude: number | null; accuracy: number | null }; timestamp: number };
export const pointOf = (f: Fix): Point => ({ lat: Math.round(f.coords.latitude * 1e6) / 1e6, lng: Math.round(f.coords.longitude * 1e6) / 1e6, t: Math.round(f.timestamp), ...(f.coords.altitude != null && { alt: Math.round(f.coords.altitude) }), ...(f.coords.accuracy != null && { acc: Math.round(f.coords.accuracy) }) });
/** The system woke Utopia with new fixes (storage is open): each recording app gets them, unless it was removed or its location switched off. */
export async function wake(fixes: Fix[]): Promise<void> {
  for (const app of tracking()) {
    if (!library.get(app)) save(app, null);
    else if (perms.isDenied(app, "location")) save(app, { ...trackOf(app)!, on: false });
    else if (!unasked(app)) addFixes(app, fixes.map(pointOf)); // a workplace app on a phone put back from a backup: nothing is written until its group has answered
  }
  await follow();
}
