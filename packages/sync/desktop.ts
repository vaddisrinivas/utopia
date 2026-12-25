// The desktop apps give their own pages one door to the system: desktop/mac (Swift, window.utopiaMac) and desktop/tauri (Rust, window.utopiaDesktop, Windows and Linux).
// Both answer the same ops with the same shapes; browsers and phones have neither. One door: call(op, args) → Promise.
// The shell lists what it has in ping, so a new web build asks before it calls, and an older shell keeps working.
// Adding a feature is a handler in desktop/mac/ops (Swift) and desktop/tauri/src/ops (Rust); nothing here changes unless the page needs the op's own wiring.
import { unb64 } from "@utopia/util/bytes";
import { phoneFind, registerOSIndexer, SWEPT } from "./osSearch";
import { readJson, writeJson } from "@utopia/util/store";

/** Ops the page may name. Which of them a given shell has is in ping's list: `has`. Anything else the shell offers is reachable with call too. */
export type DesktopOp = "ping" | "notify" | "print" | "nearby" | "signIn" | "pickFolder" | "folderList" | "folderRead" | "folderWrite" | "folderRemove" | "unlock" | "ocr" | "ble" | "spotlight" | "loginItem" | "secretGet" | "secretSet" | "secretDel" | (string & {});
export type Desktop = {
  /** which shell answered: the Mac app, or the Windows and Linux app (ping's `os`, "windows" or "linux") */
  os: "mac" | "windows" | "linux";
  version: string;
  /** the shell's bridge version (0: a shell from before there was one) */
  bridge: number;
  ops: string[];
  /** ops that answer the phones' `{"native": …}` calls: native() in device.ts sends those here */
  native: string[];
  has(op: DesktopOp): boolean;
  call<T = unknown>(op: DesktopOp, args?: object): Promise<T>;
};
type Shim = { call(op: string, args?: object): Promise<unknown> };
/** The page's global for each shell: the one place the shells differ on this side. */
const doors = [{ global: "utopiaMac", os: "mac" }, { global: "utopiaDesktop", os: undefined }] as const;

let found: Promise<Desktop | null> | undefined;
/** The desktop app's bridge, or null. One ping per launch; a refused ping (not the app's own page) counts as none. */
export const desktop = () =>
  (found ??= (async () => {
    const g = globalThis as unknown as Record<string, Shim | undefined>, door = doors.find((d) => g[d.global]), b = door && g[door.global];
    const p = (await b?.call("ping").catch(() => ((found = undefined), null)) /* a failed ping is asked again */) as { version: string; bridge?: number; os?: Desktop["os"]; ops: string[]; native?: string[] } | null | undefined;
    if (!b || !Array.isArray(p?.ops)) return null;
    if (p.ops.includes("spotlight")) { // Spotlight takes what the switches allow (ADR 0169), as on iOS
      registerOSIndexer({ set: (items) => b.call("spotlight", { items }) });
      // once, at the first start of 2.8.8 (voice.ts asks for the bridge then): earlier builds put every allowed app's rows there unasked
      const held = phoneFind().on.length || phoneFind().held; // a switch on: its own pass replaces the whole set
      if (!readJson(SWEPT, false)) void (held ? Promise.resolve() : b.call("spotlight", {})).then(() => writeJson(SWEPT, true), () => undefined);
    }
    return { ...p, os: door.os ?? p.os ?? "windows", bridge: p.bridge ?? 0, native: p.native ?? [], has: (op: DesktopOp) => p.ops.includes(op), call: <T>(op: DesktopOp, args?: object) => b.call(op, args) as Promise<T> };
  })());

/** What the desktop app answers for `op`, or undefined when this page isn't in it or its shell lacks the op: the caller then uses the browser's way. */
export const onDesktop = async <T>(op: string, args?: object): Promise<T | undefined> => {
  const m = await desktop();
  return m?.has(op) ? m.call<T>(op, args) : undefined;
};
/** A file the desktop app answered ({ data: base64, mime }) as a blob URL the page can read. */
export const fileUrl = (f: { data: string; mime: string }) => URL.createObjectURL(new Blob([unb64(f.data) as BlobPart], { type: f.mime }));
/** onDesktop for an op that picks a file: its blob URL, null when the person cancelled, undefined when there is no desktop app to ask. */
export const desktopFile = async (op: string, args?: object) => {
  const f = await onDesktop<{ data: string; mime: string } | null>(op, args);
  return f === undefined ? undefined : f && fileUrl(f);
};

/** Bluetooth LE through the desktop app, shaped like the slice of react-native-ble-plx that ble.ts uses (ids and uuids as the page writes them; values base64). */
export function desktopBle(m: Desktop) {
  const ble = <T>(args: object) => m.call<T>("ble", args);
  const on = (f: (e: { do: string; id: string; s?: string; c?: string; name?: string | null; rssi?: number; data?: string }) => void) => {
    const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.op === "ble") f(d); };
    addEventListener("utopia-mac", h);
    return () => removeEventListener("utopia-mac", h);
  };
  let off: (() => void) | undefined;
  const dev = (id: string, name: string) => {
    const d = {
      id, name,
      isConnected: async () => true,
      cancelConnection: async () => void (await ble({ do: "close", id })),
      onDisconnected: (f: () => void) => { const stop = on((e) => e.do === "lost" && e.id === id && (stop(), f())); },
      discoverAllServicesAndCharacteristics: async () => d,
      readCharacteristicForService: async (s: string, c: string) => ({ value: await ble<string>({ do: "read", id, s, c }) }),
      writeCharacteristicWithResponseForService: (s: string, c: string, v: string) => ble({ do: "write", id, s, c, data: v, reply: true }),
      writeCharacteristicWithoutResponseForService: (s: string, c: string, v: string) => ble({ do: "write", id, s, c, data: v, reply: false }),
      monitorCharacteristicForService: (s: string, c: string, f: (e: Error | null, ch: { value: string | null } | null) => void) => {
        const stop = on((e) => e.do === "value" && e.id === id && e.s === s && e.c === c && f(null, { value: e.data ?? null }));
        ble({ do: "watch", id, s, c, on: true }).catch((e: Error) => f(e, null));
        return { remove: () => (stop(), void ble({ do: "watch", id, s, c, on: false }).catch(() => undefined)) };
      },
    };
    return d;
  };
  return {
    state: () => ble<string>({ do: "state" }),
    startDeviceScan: (services: string[] | null, _o: null, f: (e: Error | null, d: ReturnType<typeof dev> & { rssi: number | null } | null) => void) => {
      off?.();
      off = on((e) => e.do === "found" && f(null, { ...dev(e.id, e.name ?? ""), name: e.name ?? null, rssi: e.rssi ?? null } as never));
      ble({ do: "scan", services }).catch((e: Error) => f(e, null));
    },
    stopDeviceScan: () => (off?.(), (off = undefined), void ble({ do: "stop" }).catch(() => undefined)),
    cancelDeviceConnection: async (id: string) => void (await ble({ do: "close", id })),
    connectToDevice: async (id: string) => dev(id, (await ble<{ name: string }>({ do: "connect", id })).name),
  };
}
