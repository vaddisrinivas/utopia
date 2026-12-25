// Recording a route (natives trackStart, trackRoute, trackStop): the calls; the recording itself is packages/runner/track.ts.
import { UserError, nm } from "@utopia/util/say";
import { isLocked } from "@utopia/sync/applock";
import { library } from "@utopia/util/libraryPort";
import { hold } from "@utopia/util/held";
import { isIOS, isWeb } from "@utopia/util/platform";
import { addFixes, follow, pointOf, routeOf, save, trackOf, type Accuracy, type Point } from "@utopia/runner/track";
import type { Call } from "./registry";

/** Metres between two points on the earth (haversine). */
export function metres(a: Pick<Point, "lat" | "lng">, b: Pick<Point, "lat" | "lng">) {
  const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Length, time and mean speed (m/s). A fix that may be over 100 m off doesn't count toward the length. */
export function summary(route: Point[]) {
  const good = route.filter((p) => (p.acc ?? 0) <= 100), meters = Math.round(good.slice(1).reduce((s, p, i) => s + metres(good[i], p), 0));
  const seconds = route.length > 1 ? Math.round((route.at(-1)!.t - route[0].t) / 1000) : 0;
  return { points: route.length, meters, seconds, speed: seconds ? Math.round((meters / seconds) * 10) / 10 : 0 };
}
/** At most `max` points, evenly spread, the first and the last kept. */
export const thin = (route: Point[], max: number) => (route.length <= max || max < 2 ? route : Array.from({ length: max }, (_, i) => route[Math.round((i * (route.length - 1)) / (max - 1))]));
const some = (c: Call) => Math.max(2, Number(c.a.max) || 500);

const watching = new Map<string, () => void>(); // what each app holds while it records
async function end(app: string) {
  watching.get(app)?.();
  watching.delete(app);
  const t = trackOf(app);
  if (t?.on) save(app, { ...t, on: false });
}
/** The web: the browser's own watch. Resolves at the first fix, so a refusal reaches the person instead of an empty route. */
const watch = (app: string) => new Promise<() => void>((done, fail) => {
  const geo = globalThis.navigator?.geolocation;
  if (!geo) return fail(new UserError("This browser can't tell where you are"));
  const id = geo.watchPosition((p) => (addFixes(app, [pointOf(p as never)]), done(() => geo.clearWatch(id))),
    (e) => { if (e.code === 1) { geo.clearWatch(id); fail(new UserError("Location is turned off for this page in your browser")); } }, { enableHighAccuracy: true }); // 1: refused; no fix yet keeps trying
});

export const ops = {
  /** `accuracy`: "auto" (the battery decides), "high", "balanced" or "low". Clears the app's last route. */
  trackStart: async (c: Call) => {
    const { app, web } = c;
    if (isLocked(app)) throw new UserError("{name} is locked: a route is kept outside its lock, so it can't record one", { name: nm(library.get(app)) });
    const on = trackOf(app)?.on; // a page that was loaded again goes on with its route
    if (on && (!web || watching.has(app))) return "recording";
    const L = web ? null : await import("expo-location");
    if (L && !(await L.requestForegroundPermissionsAsync()).granted) throw new UserError("Location is turned off for Utopia in Settings");
    if (L && isIOS() && !(await L.requestBackgroundPermissionsAsync()).granted) throw new UserError("Set Location to Always for Utopia in Settings, so the route goes on with the screen off");
    const ask = ["high", "balanced", "low"].includes(String(c.a.accuracy)) ? (c.a.accuracy as Accuracy) : "auto";
    if (!on) save(app, null);
    if (!on) save(app, { on: true, name: String(c.a.name ?? "Route"), ask, n: 0 });
    try {
      const stop = L ? await follow().then(() => () => undefined) : await watch(app);
      const drop = hold(app, "track", "location", () => end(app).then(() => (L ? follow() : undefined)), true); // it goes on with the app closed, not without the permission
      watching.set(app, () => (stop(), drop()));
    } catch (e) {
      if (!on) save(app, null);
      throw e;
    }
    return trackOf(app)?.on ? "recording" : "stopped"; // an almost empty battery stops it at once
  },
  /** The recording so far; with `route: true` its points too, at most `max` (500). */
  trackRoute: (c: Call) => { const { app, a } = c, r = routeOf(app), t = trackOf(app); return { ...summary(r), recording: !!t?.on && (!c.web || watching.has(app)), ...(t?.note && { note: t.note }), ...(a.route === true && { route: thin(r, some(c)) }) }; },
  /** Stops and gives the route, thinned to `max` points, and all of it as a GPX file; then it is forgotten here. */
  trackStop: async (c: Call) => {
    const { app, web } = c, t = trackOf(app);
    if (!t) throw new UserError("No route is being recorded");
    await end(app);
    if (!web) await follow();
    const r = routeOf(app), { writeFile } = await import("@utopia/runtime/formats/formats");
    const gpx = writeFile("gpx", [{ title: t.name, track: { type: "LineString", coordinates: r.map((p) => [p.lng, p.lat, ...(p.alt === undefined ? [] : [p.alt])]) }, times: r.map((p) => new Date(p.t).toISOString()) }]);
    save(app, null);
    return { ...summary(r), name: t.name, route: thin(r, some(c)), gpx, ...(t.note && { note: t.note }) };
  },
};
export async function forget(app: string) {
  if (!trackOf(app)) return;
  await end(app);
  save(app, null);
  if (!isWeb()) await follow();
}
