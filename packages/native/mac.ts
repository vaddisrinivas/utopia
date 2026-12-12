// The Mac app (desktop/mac) gives its own pages window.utopiaMac (shim.js → bridge.swift); browsers and phones have none.
// One door: call(op, args) → Promise. The app lists what it has in ping, so a new web build asks before it calls, and an older shell keeps working.
// Adding a Mac feature is a handler file in desktop/mac/ops (op names there); nothing here changes unless the page needs the op's own wiring.
import { registerOSIndexer } from "./osSearch";

/** Ops the page may name. Which of them a given shell has is in ping's list: `has`. Anything else the shell offers is reachable with call too. */
export type MacOp = "ping" | "notify" | "print" | "nearby" | "signIn" | "pickFolder" | "folderList" | "folderRead" | "folderWrite" | "folderRemove" | "unlock" | "ocr" | "ble" | "spotlight" | "loginItem" | "secretGet" | "secretSet" | "secretDel" | (string & {});
export type Mac = {
  version: string;
  /** the shell's bridge version (0: a shell from before there was one) */
  bridge: number;
  ops: string[];
  /** ops that answer the phones' `{"native": …}` calls: native() in device.ts sends those here */
  native: string[];
  has(op: MacOp): boolean;
  call<T = unknown>(op: MacOp, args?: object): Promise<T>;
};
type Shim = { call(op: string, args?: object): Promise<unknown> };

let found: Promise<Mac | null> | undefined;
/** The Mac app's bridge, or null. One ping per launch; a refused ping (not the app's own page) counts as none. */
export const mac = () =>
  (found ??= (async () => {
    const b = (globalThis as { utopiaMac?: Shim }).utopiaMac;
    const p = (await b?.call("ping").catch(() => null)) as { version: string; bridge?: number; ops: string[]; native?: string[] } | null | undefined;
    if (!b || !Array.isArray(p?.ops)) return null;
    // Spotlight takes the search index (osSearch.ts), as Core Spotlight does on iOS
    if (p.ops.includes("spotlight")) registerOSIndexer({ set: (items) => void b.call("spotlight", { items }), clear: () => void b.call("spotlight", {}) });
    return { ...p, bridge: p.bridge ?? 0, native: p.native ?? [], has: (op: MacOp) => p.ops.includes(op), call: <T>(op: MacOp, args?: object) => b.call(op, args) as Promise<T> };
  })());

/** Bluetooth LE through the Mac app, shaped like the slice of react-native-ble-plx that ble.ts uses (ids and uuids as the page writes them; values base64). */
export function macBle(m: Mac) {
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
    connectToDevice: async (id: string) => dev(id, (await ble<{ name: string }>({ do: "connect", id })).name),
  };
}
