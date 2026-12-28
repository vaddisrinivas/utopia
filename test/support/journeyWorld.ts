// A person's devices over the real library with storage in memory, for whole journeys in random order (test/journey-*.test.ts). Import it before the library.
// `Ledger` knows what was typed and what became of it: a text nobody replaced or removed while seeing it has to be in place, or in an open question, in the end.
import { vi } from "vitest";
import { quickPrimitives } from "../helpers/quickPrimitives";

export type Disk = { name: string; store: Map<string, string>; keys: Map<string, string>; fail?: { at: number; mode: "quota" | "dead" }; writes: number; dead: boolean };
let cur: Disk;
const dies = () => { if (cur.dead) throw new Error("power lost"); };
/** One write: the disk is full or the power goes at the one asked for. Taking something away needs no room, so only the power stops that. */
const hit = () => {
  dies(); cur.writes++;
  if (cur.fail?.at !== cur.writes) return;
  if (cur.fail.mode === "dead") { cur.dead = true; dies(); }
  throw Object.assign(new Error("The quota has been exceeded"), { name: "QuotaExceededError" });
};
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => (hit(), void (v ? cur.keys.set(n, v) : cur.keys.delete(n))), secretsReady: async () => undefined }));
export const cloud = { files: new Map<string, string>(), on: true };
const at = <T,>(f: () => T) => { dies(); if (!cloud.on) throw new Error("offline"); return f(); };
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => ({
  name: "mem", list: async () => at(() => [...cloud.files.keys()]), read: async (n: string) => at(() => cloud.files.get(n) ?? null), write: async (n: string, t: string) => at(() => void cloud.files.set(n, t)),
  readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => at(() => void cloud.files.delete(n)), url: async () => "",
}) }));
quickPrimitives();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k: string) => (dies(), cur.store.get(k) ?? null), setItem: (k: string, v: string) => { hit(); cur.store.set(k, String(v)); }, removeItem: (k: string) => { if (cur.fail?.mode === "dead") hit(); else dies(); cur.store.delete(k); },
  key: (i: number) => [...cur.store.keys()][i] ?? null, get length() { return cur.store.size; },
} });

/** One started app: its own copy of every module, as each device has. */
async function start() {
  vi.resetModules();
  const lib = await import("@utopia/device/device"), backup = await import("@utopia/device/backup"), undo = await import("@utopia/device/undo"), ws = await import("@utopia/device/workspace");
  lib.library.syncSoon = (() => undefined) as never;
  return { ...lib, backup, undo, ws, lock: await import("@utopia/sync/applock") };
}
export type App = Awaited<ReturnType<typeof start>>;
export type Dev = { disk: Disk; app: App };
const started = new Map<string, App>();
export const clock = { now: 1_700_000_000_000 };
export const pass = (ms: number) => void vi.setSystemTime((clock.now += ms));
export async function device(name: string, code: string): Promise<Dev> {
  const app = started.get(name) ?? started.set(name, await start()).get(name)!, d: Dev = { disk: { name, store: new Map(), keys: new Map(), writes: 0, dead: false }, app };
  on(d).setSync({ relay: "folder-only", code });
  return d;
}
/** The app started anew over the same disk: nothing it had in memory is left. */
export async function restart(d: Dev) { cur = d.disk; d.app = await start(); }
/** That device comes to the front. */
export const on = (d: Dev) => { cur = d.disk; return d.app.library; };
export const sync = async (d: Dev) => { pass(1000); await on(d).syncFolder(); pass(1000); };
/** The same; a folder another device was cut off in says so, and waits for that device. */
export const syncOrWait = (d: Dev) => sync(d).catch((e: Error) => { if (!/still uploading/.test(e.message)) throw e; });
/** `f`, with the disk full or the power cut at its write number `n`; the device then starts again. */
export async function cut(d: Dev, mode: "quota" | "dead", n: number, f: () => unknown) {
  on(d); Object.assign(d.disk, { writes: 0, fail: { at: n, mode } });
  let error: unknown;
  try { await f(); } catch (e) { error = e; } finally { cur = d.disk; Object.assign(d.disk, { fail: undefined, dead: false }); }
  return { error, hit: d.disk.writes >= n };
}
export const image = (d: Dev) => ({ store: new Map(d.disk.store), keys: new Map(d.disk.keys) });
export const putImage = (d: Dev, i: ReturnType<typeof image>) => Object.assign(d.disk, { store: new Map(i.store), keys: new Map(i.keys) });
export const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };

export type Row = { id: string; text: string };
export const rows = (d: Dev, app: string) => ((on(d).data(app) as { items?: Row[] } | undefined)?.items ?? []) as Row[];
type Fate = "live" | "dead" | "free";
export class Ledger {
  fate = new Map<string, { app: string; is: Fate }>();
  n = 0;
  set(app: string, texts: string[], is: Fate) { for (const t of texts) this.fate.set(t, { app, is }); }
  fresh(app: string) { const t = `v${++this.n}`; this.set(app, [t], "live"); return t; }
  /** What is wrong in the end, by device. `apps`: only those are looked at. */
  wrong(devs: Dev[], app: string): string[] {
    const out: string[] = [], seen = devs.map((d) => rows(d, app));
    if (new Set(seen.map((r) => JSON.stringify(r.map((x) => `${x.id}=${x.text}`).sort()))).size > 1) out.push(`${app}: apart ${seen.map((r, i) => `${devs[i]!.disk.name}[${r.map((x) => `${x.id}=${x.text}`)}]`).join(" ")}`);
    devs.forEach((d, i) => {
      const texts = seen[i]!.map((r) => r.text), ids = seen[i]!.map((r) => r.id), asked = JSON.stringify(on(d).allConflicts()), kept = JSON.stringify([on(d).trash(), ...on(d).ids().map((x) => on(d).history(x))]);
      if (new Set(ids).size < ids.length) out.push(`${d.disk.name}/${app}: an id twice`);
      const twice = texts.filter((t, j) => texts.indexOf(t) !== j); if (twice.length) out.push(`${d.disk.name}/${app}: twice ${twice}`);
      for (const [t, f] of this.fate) if (f.app === app) {
        const there = texts.includes(t);
        if (f.is === "dead" && there && !asked.includes(`"${t}"`) && !asked.includes(`\\"${t}\\"`)) out.push(`${d.disk.name}/${app}: ${t} is back`);
        if (f.is === "live" && !there && !asked.includes(`"${t}"`) && !asked.includes(`\\"${t}\\"`)) out.push(`${d.disk.name}/${app}: ${t} is lost${kept.includes(`"${t}"`) ? " (kept in History)" : ""}`);
      }
    });
    return out;
  }
}
/** Two devices on one Wi-Fi: each gets what the other has, no storage and no sealing in between (quicker than a folder round). */
export function near(x: Dev, y: Dev) {
  for (const [from, to] of [[x, y], [y, x]] as const) { pass(1000); const w = JSON.parse(JSON.stringify(on(from).nearWire())) as unknown; pass(1000); on(to).nearTake(w, true); }
}
/** The device parts a released build asks for (support/released.ts). Call it before the build is made. */
export function deviceParts() {
  vi.doMock("react-native", async (orig) => ({ ...(await orig<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "web", select: (o: { ios?: unknown; default?: unknown }) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
  vi.doMock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
  for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
  vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
  vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
  vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));
}
