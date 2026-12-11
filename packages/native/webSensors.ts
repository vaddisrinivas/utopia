// Browser motion and compass: iOS Safari asks first, desktops send no events at all, so give up after a moment.
type Asks = { requestPermission?: () => Promise<string> };
const win = () => globalThis as unknown as Window & { DeviceMotionEvent?: Asks; DeviceOrientationEvent?: Asks };
const WAIT = 3000;
const G = 9.80665;

/** iOS Safari only (needs a tap); resolves quietly where there is nothing to ask. */
async function allow(Ev: Asks | undefined, what: string) {
  if (typeof Ev?.requestPermission !== "function") return;
  if ((await Ev.requestPermission().catch(() => "denied")) !== "granted") throw new Error(`${what} is turned off for Utopia in this browser`);
}

/** Calls `on` with each event's reading until it returns true (resolves) or `ms` passes without a usable reading (rejects with `none`). */
function watch<T>(types: string[], read: (e: any) => T | undefined, on: (v: T) => boolean, none: string, ms = WAIT) {
  return new Promise<void>((done, fail) => {
    const w = win();
    let t: ReturnType<typeof setTimeout> | undefined;
    const end = () => (types.forEach((ty) => w.removeEventListener(ty, h)), clearTimeout(t));
    const h = (e: Event) => { const v = read(e); if (v === undefined) return; clearTimeout(t); if (on(v)) { end(); done(); } };
    t = setTimeout(() => (end(), fail(new Error(none))), ms);
    types.forEach((ty) => w.addEventListener(ty, h));
  });
}

const gs = (e: DeviceMotionEvent) => { const a = e.accelerationIncludingGravity; return a && a.x != null && a.y != null && a.z != null ? { x: a.x / G, y: a.y / G, z: a.z / G } : undefined; };

/** Tilt in g right now, or (shake > 0) true once shaken, false if not within `shake` seconds. */
export async function webMotion(shake: number): Promise<unknown> {
  await allow(win().DeviceMotionEvent, "Motion");
  const none = "There's no motion sensor here";
  if (!shake) {
    let tilt = { x: 0, y: 0, z: 0 };
    await watch(["devicemotion"], gs, (v) => ((tilt = { x: +v.x.toFixed(2), y: +v.y.toFixed(2), z: +v.z.toFixed(2) }), true), none);
    return tilt;
  }
  return new Promise<boolean>((done, fail) => {
    const w = win();
    let seen = false;
    const end = () => (w.removeEventListener("devicemotion", h), clearTimeout(none3), clearTimeout(out));
    const h = (e: Event) => { const v = gs(e as DeviceMotionEvent); if (!v) return; seen = true; if (Math.hypot(v.x, v.y, v.z) > 2.2) { end(); done(true); } };
    const none3 = setTimeout(() => !seen && (end(), fail(new Error(none))), WAIT); // no reading at all: no sensor
    const out = setTimeout(() => (end(), seen ? done(false) : fail(new Error(none))), shake * 1000);
    w.addEventListener("devicemotion", h);
  });
}

/** Compass degrees: webkitCompassHeading (iOS Safari) or deviceorientationabsolute (Android Chrome). */
export async function webHeading(): Promise<number> {
  await allow(win().DeviceOrientationEvent, "Compass");
  let deg = 0;
  await watch(
    ["deviceorientationabsolute", "deviceorientation"],
    (e: DeviceOrientationEvent & { webkitCompassHeading?: number }) =>
      typeof e.webkitCompassHeading === "number" ? e.webkitCompassHeading : (e.absolute || e.type === "deviceorientationabsolute") && typeof e.alpha === "number" ? (360 - e.alpha) % 360 : undefined,
    (v) => ((deg = v), true),
    "There's no compass here",
  );
  return Math.round(deg) % 360;
}
