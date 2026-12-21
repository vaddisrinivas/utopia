import { Platform } from "react-native";
import { log } from "@utopia/net/log";
import type { Flow } from "@utopia/runner/flows";

/**
 * Place triggers (`when: "place"`, flows.ts): a rule with `lat`, `lng`, `radius` (metres, 100 or more) fires on `arrive` or `leave`.
 * expo-location watches the regions in the background through a top-level TaskManager task, defined here before the system calls it.
 * iOS watches at most 20 places at once; a 21st rule is left unwatched and said so in the inbox. Web, Mac and Windows can't watch
 * places (geofencing is phones only), so a place rule fires nothing there — on iPhone, Shortcuts' Arrive / Leave can open an action
 * link instead (README). Background location is asked for only here, the first time a place rule is saved.
 */
export const GEOFENCE_TASK = "utopia-geofence";
const MIN_RADIUS = 100, IOS_MAX = 20;
const QUEUE = "utopia:geoCrossings"; // crossings waiting for the engine (localStorage: the background task leaves them for the next check too)

/** A region crossing the task heard: which rule's place (`id`), and which way. */
export type Crossing = { id: string; type: "arrive" | "leave"; at: number };
/** A region expo-location watches, one per place rule (its id). */
export type Region = { identifier: string; latitude: number; longitude: number; radius: number; notifyOnEnter: boolean; notifyOnExit: boolean };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** A place rule's region, or null when it has no usable place. `arrive` watches entry, `leave` watches exit. */
const regionOf = (f: Flow): Region | null => {
  const lat = num(f.lat), lng = num(f.lng);
  if (lat === undefined || lng === undefined) return null;
  return { identifier: f.id, latitude: lat, longitude: lng, radius: Math.max(MIN_RADIUS, num(f.radius) ?? MIN_RADIUS), notifyOnEnter: f.on !== "leave", notifyOnExit: f.on === "leave" };
};
/**
 * The regions to watch for a set of rules, and the place rules left over the cap. Pure, so it's the testable core: iOS watches
 * at most 20, so the 21st place rule onward is refused; other platforms watch them all.
 */
export function placeRegions(rules: Flow[]): { regions: Region[]; refused: Flow[] } {
  const place = rules.filter((f) => f.when === "place"), cap = Platform.OS === "ios" ? IOS_MAX : Infinity;
  const regions: Region[] = [], refused: Flow[] = [];
  for (const f of place) {
    const r = regionOf(f);
    if (!r) continue;
    if (regions.length < cap) regions.push(r);
    else refused.push(f);
  }
  return { regions, refused };
}

const ls = () => globalThis.localStorage;
const readQueue = (): Crossing[] => {
  try {
    return (JSON.parse(ls().getItem(QUEUE) ?? "[]") as Crossing[]).filter((c) => c && typeof c === "object");
  } catch {
    return [];
  }
};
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
    requestForegroundPermissionsAsync: () => Promise<{ granted: boolean }>;
    requestBackgroundPermissionsAsync: () => Promise<{ granted: boolean }>;
  };
};
const native = (): Native | null => {
  if (Platform.OS === "web") return null;
  try {
    return { TM: require("expo-task-manager"), Loc: require("expo-location") };
  } catch {
    return null;
  }
};
const n = native();
if (n) {
  // Each crossing: note it, then run one check (loads saved data first, like the background task) so the rule fires even while Utopia is closed.
  n.TM.defineTask(GEOFENCE_TASK, async ({ data, error }) => {
    if (error || !data?.region?.identifier) return;
    try {
      const { openStorage } = await import("@utopia/sync/storage");
      await openStorage();
      enqueue({ id: data.region.identifier, type: data.eventType === n.Loc.GeofencingEventType.Enter ? "arrive" : "leave", at: Date.now() });
      const { checkWhens } = await import("@utopia/runner/flows");
      await checkWhens();
    } catch (e) {
      log("", "workflow", `a place check failed: ${String(e)}`);
    }
  });
}

let asked = false; // background location is asked for once, the first time there's a place to watch
/**
 * Starts, refreshes or stops watching the place rules' regions. Phones only. The first time there's a region to watch it asks for
 * location in the background (in plain words, through the system); with no regions it stops. A rule left over the iOS cap is said so once.
 */
export async function syncPlaces(rules: Flow[], note?: (title: string, body: string) => void): Promise<void> {
  if (!n) return;
  try {
    const { regions, refused } = placeRegions(rules);
    const running = await n.Loc.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
    if (!regions.length) {
      if (running) await n.Loc.stopGeofencingAsync(GEOFENCE_TASK);
      asked = false;
      return;
    }
    if (!asked) {
      asked = true;
      if (!(await n.Loc.requestForegroundPermissionsAsync()).granted || !(await n.Loc.requestBackgroundPermissionsAsync()).granted) {
        note?.("Place rules need background location", "Turn on Location for Utopia, set to Always, so a place rule can run while Utopia is closed.");
        asked = false;
        return;
      }
    }
    await n.Loc.startGeofencingAsync(GEOFENCE_TASK, regions); // starting again replaces the watched set
    refused.forEach((f) => note?.("Too many places to watch", `This iPhone watches ${IOS_MAX} places at once, so "${f.name || f.id}" isn't watched. Turn off another place rule first.`));
  } catch (e) {
    log("workflows", "workflow", `couldn't watch places: ${String(e)}`);
  }
}
