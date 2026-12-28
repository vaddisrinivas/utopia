import { log } from "@utopia/net/log";
import type { Flow } from "@utopia/runner/flows";
import { ls, readList } from "@utopia/util/store";
import { isIOS, isWeb } from "@utopia/util/platform";
import { w } from "@utopia/util/say";

/**
 * Place triggers (`when: "place"`, flows.ts): a rule with `lat`, `lng`, `radius` (metres, 100 or more) fires on `arrive` or `leave`.
 * expo-location watches the regions in the background through a top-level TaskManager task, defined here before the system calls it.
 * iOS watches at most 20 places at once and Android 100; the nearest are watched and the rest are said so in the inbox. Web, Mac and Windows can't watch
 * places (geofencing is phones only), so a place rule fires nothing there — on iPhone, Shortcuts' Arrive / Leave can open an action
 * link instead (README). Background location is asked for only here, the first time a place rule is saved.
 */
export const GEOFENCE_TASK = "utopia-geofence";
const MIN_RADIUS = 100, IOS_MAX = 20, ANDROID_MAX = 100;
const QUEUE = "utopia:geoCrossings"; // crossings waiting for the engine (localStorage: the background task leaves them for the next check too)

/** A region crossing the task heard: which rule's place (`id`), and which way. */
export type Crossing = { id: string; type: "arrive" | "leave"; at: number };
/** A region expo-location watches, one per place rule (its id). */
export type Region = { identifier: string; latitude: number; longitude: number; radius: number; notifyOnEnter: boolean; notifyOnExit: boolean };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** A place rule's region, or null when it has no usable place. */
const regionOf = (f: Flow): Region | null => {
  const lat = num(f.lat), lng = num(f.lng);
  if (lat === undefined || lng === undefined) return null;
  return { identifier: f.id, latitude: lat, longitude: lng, radius: Math.max(MIN_RADIUS, num(f.radius) ?? MIN_RADIUS), notifyOnEnter: true, notifyOnExit: true }; // both ways: placeFire has to know you left
};
/**
 * The regions to watch for a set of rules, and the place rules left over the cap (iOS 20, Android 100). With `near`, where the phone is, the
 * closest places are the ones watched. Pure, so it's the testable core.
 */
export function placeRegions(rules: Flow[], near?: { latitude: number; longitude: number }): { regions: Region[]; refused: Flow[] } {
  const max = isIOS() ? IOS_MAX : ANDROID_MAX;
  const all = rules.filter((f) => f.when === "place").flatMap((f) => { const r = regionOf(f); return r ? [{ f, r }] : []; });
  // flat-earth distance to the region's edge: only the order matters
  const far = (r: Region) => Math.hypot(r.latitude - near!.latitude, (r.longitude - near!.longitude) * Math.cos((near!.latitude * Math.PI) / 180)) * 111_320 - r.radius;
  if (near && all.length > max) all.sort((a, b) => far(a.r) - far(b.r));
  return { regions: all.slice(0, max).map((x) => x.r), refused: all.slice(max).map((x) => x.f) };
}

/** Which crossings fire a rule: only a change from what it last heard, so "you are here" said again (at app start) fires nothing until you have left. */
export function placeFire(f: Flow, crossings: { id: string; type: string }[], was: unknown): { note: unknown; fire: Record<string, never>[] } {
  const want = f.on === "leave" ? "leave" : "arrive", fire: Record<string, never>[] = [];
  let at = was;
  for (const c of crossings) {
    if (c.id !== f.id) continue;
    if (c.type === want && at !== c.type) fire.push({});
    at = c.type;
  }
  return { note: at ?? 0, fire };
}

const readQueue = (): Crossing[] => readList<Crossing>(QUEUE).filter((c) => c && typeof c === "object");
const enqueue = (c: Crossing) => {
  try {
    ls().setItem(QUEUE, JSON.stringify([...readQueue(), c].slice(-100)));
  } catch {
    // no storage here (a background wake before it loaded): the next check reads nothing, so the crossing is simply missed
  }
};
/** Takes the crossings heard since the last check and clears them (a queue: each fires once). */
export const drainCrossings = (): Crossing[] => {
  const all = readQueue();
  if (all.length) ls().removeItem(QUEUE);
  return all;
};

// the native modules, phones only; absent on web and in an older build without them (catch)
type Native = {
  TM: { defineTask: (name: string, run: (body: { data?: { eventType: number; region?: { identifier?: string } }; error: unknown }) => Promise<void>) => void };
  Loc: {
    GeofencingEventType: { Enter: number };
    startGeofencingAsync: (name: string, regions: Region[]) => Promise<void>;
    stopGeofencingAsync: (name: string) => Promise<void>;
    hasStartedGeofencingAsync: (name: string) => Promise<boolean>;
    getLastKnownPositionAsync: () => Promise<{ coords: { latitude: number; longitude: number } } | null>;
    requestForegroundPermissionsAsync: () => Promise<{ granted: boolean }>;
    requestBackgroundPermissionsAsync: () => Promise<{ granted: boolean }>;
  };
};
const native = (): Native | null => {
  if (isWeb()) return null;
  try {
    return { TM: require("expo-task-manager"), Loc: require("expo-location") };
  } catch {
    return null;
  }
};
const n = native();
if (n) {
  // Each crossing: note it, then run one check (loads saved data first, like the background task) so on Android the rule fires even while Utopia is closed (on iOS the crossing waits until a person opens it, or is lost).
  n.TM.defineTask(GEOFENCE_TASK, async ({ data, error }) => {
    if (error || !data?.region?.identifier) return;
    try {
      const { openStorage } = await import("@utopia/sync/storage");
      await openStorage();
      const { shut, unanswered } = await import("@utopia/util/floor");
      if ((await import("@utopia/net/rules")).heldBy() || shut() || unanswered()) return;
      enqueue({ id: data.region.identifier, type: data.eventType === n.Loc.GeofencingEventType.Enter ? "arrive" : "leave", at: Date.now() });
      const { checkToEnd } = await import("@utopia/runner/flows");
      await checkToEnd();
    } catch (e) {
      log("", "workflow", `a place check failed: ${String(e)}`);
    }
  });
  // A route being recorded (track.ts): the system hands over new fixes, also when it had to start Utopia again for them.
  n.TM.defineTask("utopia-track", async ({ data, error }) => {
    const fixes = (data as { locations?: Parameters<typeof import("./track").wake>[0] } | undefined)?.locations;
    if (error || !fixes?.length) return;
    try {
      await (await import("@utopia/sync/storage")).openStorage();
      await (await import("./track")).wake(fixes);
    } catch (e) {
      log("", "workflow", `recording a route failed: ${String(e)}`);
    }
  });
}

let asked = false; // background location is asked for once, the first time there's a place to watch
/**
 * Starts, refreshes or stops (with no regions) watching the place rules' regions. Phones only. The first time it asks for location in the background. A rule left over the cap is said so.
 */
export async function syncPlaces(rules: Flow[], note?: (title: string, body: string) => void): Promise<void> {
  if (!n) return;
  try {
    let { regions, refused } = placeRegions(rules);
    const running = await n.Loc.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
    if (!regions.length) {
      if (running) await n.Loc.stopGeofencingAsync(GEOFENCE_TASK);
      asked = false;
      return;
    }
    if (!asked) {
      asked = true;
      if (!(await n.Loc.requestForegroundPermissionsAsync()).granted || !(await n.Loc.requestBackgroundPermissionsAsync()).granted) {
        note?.(w("Place rules need background location"), w(isIOS() ? "Set Location for Utopia to Always in Settings. With While Using the App, no place rule runs, not even while Utopia is open." : "Turn on Location for Utopia, set to Always, so a place rule can run while Utopia is closed."));
        asked = false;
        return;
      }
    }
    if (refused.length) ({ regions, refused } = placeRegions(rules, (await n.Loc.getLastKnownPositionAsync().catch(() => null))?.coords)); // over the cap: the nearest
    await n.Loc.startGeofencingAsync(GEOFENCE_TASK, regions); // starting again replaces the watched set
    if (isIOS() && !running) note?.(w("A place rule can be missed here"), w("On iPhone and iPad, place rules run only while Utopia is open or left open in the background. Once you or the system closed it, they come late or not at all. For a reminder that must come, use Apple's Reminders or an automation in Shortcuts.")); // iOS wakes a closed Utopia for a crossing, but starts no code: said once, with the first place
    refused.forEach((f) => note?.("Too many places to watch", `This phone watches ${regions.length} places at once, the nearest first, so "${f.name || f.id}" isn't watched. Turn off another place rule first.`));
  } catch (e) {
    log("workflows", "workflow", `couldn't watch places: ${String(e)}`);
  }
}
