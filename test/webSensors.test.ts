// Browser motion and compass: permission first on iOS Safari, real events, and no events at all.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webHeading, webMotion } from "../packages/native/webSensors";

const bus = new EventTarget();
const fire = (type: string, props: object) => bus.dispatchEvent(Object.assign(new Event(type), props));
const G = 9.80665;
const accel = (x: number, y: number, z: number) => ({ accelerationIncludingGravity: { x: x * G, y: y * G, z: z * G } });
const g = globalThis as Record<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers();
  g.addEventListener = bus.addEventListener.bind(bus);
  g.removeEventListener = bus.removeEventListener.bind(bus);
});
afterEach(() => {
  vi.useRealTimers();
  delete g.DeviceMotionEvent;
  delete g.DeviceOrientationEvent;
});

describe("motion", () => {
  it("reads tilt in g from devicemotion", async () => {
    const p = webMotion(0);
    await vi.advanceTimersByTimeAsync(0);
    fire("devicemotion", accel(0.123, -0.5, 0.98));
    expect(await p).toEqual({ x: 0.12, y: -0.5, z: 0.98 });
  });
  it("asks iOS Safari for motion access first, and says so when refused", async () => {
    const ask = vi.fn(async () => "granted");
    g.DeviceMotionEvent = { requestPermission: ask };
    const p = webMotion(0);
    await vi.advanceTimersByTimeAsync(0);
    fire("devicemotion", accel(0, 0, 1));
    expect(await p).toMatchObject({ z: 1 });
    expect(ask).toHaveBeenCalledTimes(1);
    g.DeviceMotionEvent = { requestPermission: async () => "denied" };
    await expect(webMotion(0)).rejects.toThrow("Motion is turned off for Utopia in this browser");
  });
  it("gives up after 3 s with no events (a desktop)", async () => {
    const out = expect(webMotion(0)).rejects.toThrow("There's no motion sensor here");
    await vi.advanceTimersByTimeAsync(2999);
    await vi.advanceTimersByTimeAsync(1);
    await out;
  });
  it("treats empty readings (desktop Chrome sends nulls) as no sensor", async () => {
    const out = expect(webMotion(0)).rejects.toThrow("no motion sensor here");
    await vi.advanceTimersByTimeAsync(0);
    fire("devicemotion", { accelerationIncludingGravity: { x: null, y: null, z: null } });
    await vi.advanceTimersByTimeAsync(3000);
    await out;
  });
  it("shake: true when shaken, false when time runs out, no-sensor error without events", async () => {
    let p = webMotion(5);
    await vi.advanceTimersByTimeAsync(0);
    fire("devicemotion", accel(0, 0, 1));
    fire("devicemotion", accel(2, 2, 1));
    expect(await p).toBe(true);
    p = webMotion(5);
    await vi.advanceTimersByTimeAsync(0);
    fire("devicemotion", accel(0, 0, 1));
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toBe(false);
    const none = expect(webMotion(10)).rejects.toThrow("no motion sensor here");
    await vi.advanceTimersByTimeAsync(3000);
    await none;
  });
});

describe("compass", () => {
  it("Android Chrome: deviceorientationabsolute alpha, counter-clockwise, to a heading", async () => {
    const p = webHeading();
    await vi.advanceTimersByTimeAsync(0);
    fire("deviceorientationabsolute", { alpha: 270, absolute: true });
    expect(await p).toBe(90);
  });
  it("iOS Safari: webkitCompassHeading, after asking", async () => {
    const ask = vi.fn(async () => "granted");
    g.DeviceOrientationEvent = { requestPermission: ask };
    const p = webHeading();
    await vi.advanceTimersByTimeAsync(0);
    fire("deviceorientation", { alpha: 12, absolute: false, webkitCompassHeading: 183.6 });
    expect(await p).toBe(184);
    expect(ask).toHaveBeenCalled();
    g.DeviceOrientationEvent = { requestPermission: async () => "denied" };
    await expect(webHeading()).rejects.toThrow("Compass is turned off for Utopia in this browser");
  });
  it("ignores relative orientation (it points nowhere in particular)", async () => {
    const out = expect(webHeading()).rejects.toThrow("There's no compass here");
    await vi.advanceTimersByTimeAsync(0);
    fire("deviceorientation", { alpha: 40, absolute: false });
    await vi.advanceTimersByTimeAsync(3000);
    await out;
  });
  it("north reads 0, not 360", async () => {
    const p = webHeading();
    await vi.advanceTimersByTimeAsync(0);
    fire("deviceorientationabsolute", { alpha: 0 });
    expect(await p).toBe(0);
  });
  it("gives up after 3 s with no events", async () => {
    const out = expect(webHeading()).rejects.toThrow("There's no compass here");
    await vi.advanceTimersByTimeAsync(3000);
    await out;
  });
});
