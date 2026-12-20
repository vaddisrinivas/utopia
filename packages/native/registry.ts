/**
 * Every native op (`{"native": "<kind>"}`) in one table: the permission it needs, what it does, and when it can't run here.
 * Feature modules register themselves with `defineNative`; package.ts derives NATIVE (op → permission) from it and device.ts's `native()` dispatches through it.
 * A second call for the same kind adds to the first (catalog.ts gives the permission, device.ts the run), so this file imports nothing.
 */
export type Call = { kind: string; args: unknown; a: Record<string, unknown>; text: string; web: boolean; app: string };
export type NativeDef = {
  /** the permission an app declares to use it (null: none) */
  permission: string | null;
  run: (c: Call) => unknown;
  /** why it can't run on this device ("Bluetooth isn't available here"), or null when it can */
  available?: () => string | null | Promise<string | null>;
};
export const natives = new Map<string, Partial<NativeDef>>();
/** NATIVE: op → permission, in registration order. */
export const NATIVE: Record<string, string | null> = {};
export function defineNative(kind: string, def: Partial<NativeDef>) {
  natives.set(kind, { ...natives.get(kind), ...def });
  if (def.permission !== undefined) NATIVE[kind] = def.permission;
}

/**
 * Device access for presenters (ADR 0070): the renderer never imports `expo-audio`, `expo-sensors`, `expo-image-picker`, `expo-file-system` or `expo-asset`; it asks here.
 * Each op loads its module on first use, so a screen that never plays a sound or reads a sensor never pays for them.
 */
export type SoundPlayer = { seekTo: (s: number) => unknown; play: () => void; remove: () => void };
export const device = {
  /** a player for one sound (a game's effect) */
  player: async (uri: string): Promise<SoundPlayer> => (await import("expo-audio")).createAudioPlayer({ uri }),
  /** the phone's motion: `accelerometer` gives x/y (gravity), `rotation` gives beta/gamma; resolves to a stop function, or undefined when the device has none */
  accelerometer: async (every: number, on: (v: { x: number; y: number }) => void): Promise<() => void> => {
    const { Accelerometer } = await import("expo-sensors");
    Accelerometer.setUpdateInterval(every);
    const sub = Accelerometer.addListener(({ x, y }) => on({ x, y }));
    return () => sub.remove();
  },
  rotation: async (every: number, on: (r: { beta: number; gamma: number }) => void): Promise<(() => void) | undefined> => {
    const { DeviceMotion } = await import("expo-sensors");
    if (!(await DeviceMotion.isAvailableAsync())) return undefined;
    DeviceMotion.setUpdateInterval(every);
    const sub = DeviceMotion.addListener(({ rotation: r }) => { if (r) on(r); });
    return () => sub.remove();
  },
  cameraAllowed: async (): Promise<boolean> => (await (await import("expo-image-picker")).requestCameraPermissionsAsync()).granted,
  /** bytes written to the cache folder; resolves to the file's uri */
  saveCache: async (name: string, bytes: Uint8Array): Promise<string> => {
    const { File, Paths } = await import("expo-file-system");
    const f = new File(Paths.cache, name); f.create({ overwrite: true }); f.write(bytes);
    return f.uri;
  },
  /** where the bundled font sits on the device */
  fontUri: async (): Promise<string> => {
    const { Asset } = await import("expo-asset");
    const a = await Asset.fromModule(require("../../assets/fonts/LiberationSans-Regular.ttf")).downloadAsync();
    return a.localUri ?? a.uri;
  },
};

/** Typed answer of an op this device can't run (web, or before its feature lane lands). */
export type Unsupported = { error: "unsupported"; op: string };
export const unsupported = (op: string): Unsupported => ({ error: "unsupported", op });
/** The 2.8 ops (ADR 0083/0084): op → permission. Argument shapes: contracts `action.native-args`. Feature lanes add the real `run` with `defineNative`. */
export const OPS_2_8: Record<string, string | null> = {
  "webrtc.call": null, "media.render": null, "media.trim": null, "audio.spatial": null, "video.seek": null,
};
/** Call once after the older ops registered (device.ts); keeps NATIVE's order and the permission list stable. A later lane's own `defineNative` runs after this and wins. */
export function registerOps2_8() {
  for (const [kind, permission] of Object.entries(OPS_2_8)) if (!natives.get(kind)?.run) defineNative(kind, { permission, run: () => unsupported(kind) });
}
