// USB / serial devices (natives serialOpen, serialWrite, serialRead, serialClose): Web Serial in Chrome and Edge (web, Windows), the Mac app's own serial ports (desktop/mac/ops/Serial.swift). No phone has a maintained
// Expo-compatible serial library (react-native-usb-serialport: 2024, react-native-serialport: 2022), so phones say so instead of pretending.
import { b64, unb64 } from "@utopia/util/bytes";
import { bytesOf, heard } from "./bytes";
import { hold } from "@utopia/util/held";
import { desktop, onDesktop } from "@utopia/sync/desktop";
import { defineNative, type Call } from "./registry";

type Port = { mac?: boolean; open(o: { baudRate: number }): Promise<void>; close(): Promise<void>; readable: ReadableStream<Uint8Array> | null; writable: WritableStream<Uint8Array> | null };
type Open = { port: Port; buf: Uint8Array[]; stop: (close?: boolean) => Promise<void> };
/** The Mac app's serial ports (a chooser, then termios) shaped like a Web Serial port, so the one code below drives both. */
const shellPort = (): Port => {
  let stopped = false;
  const port: Port = {
    mac: true, // the Mac app holds one port at a time
    open: async ({ baudRate }) => {
      await onDesktop("serialOpen", { baud: baudRate });
      port.readable = new ReadableStream<Uint8Array>({ // made once the port is open: a stream reads as soon as it exists
        pull: async (c) => { while (!stopped) { const d = await onDesktop<string>("serialRead"); if (d) return c.enqueue(unb64(d)); await new Promise((r) => setTimeout(r, 40)); } },
        cancel: () => void (stopped = true),
      });
    },
    close: async () => void ((stopped = true), await onDesktop("serialClose")),
    readable: null,
    writable: new WritableStream<Uint8Array>({ write: async (b) => void (await onDesktop("serialWrite", { data: b64(b) })) }),
  };
  return port;
};
const serial = async () => ((await desktop())?.has("serialOpen") ? { requestPort: async () => shellPort() } : (globalThis.navigator as unknown as { serial?: { requestPort(o?: unknown): Promise<Port> } } | undefined)?.serial);
const open = new Map<string, Open>(); // one open port per app, and one app per port

const unavailable = async () => {
  if (await serial()) return null;
  const os = (await import("react-native")).Platform.OS;
  return os === "ios" ? "USB serial isn't available on iPhone or iPad"
    : os === "android" ? "USB serial isn't available on Android yet: no maintained library works with Utopia's build"
    : "USB serial isn't available here: use Chrome or Edge";
};
const mine = (app: string) => open.get(app) ?? (() => { throw new Error("No port open: use serialOpen first"); })();
const concat = (l: Uint8Array[]) => {
  const all = new Uint8Array(l.reduce((n, x) => n + x.length, 0));
  l.reduce((at, x) => (all.set(x, at), at + x.length), 0);
  return all;
};

/** The browser's chooser, then the port at `baud` (default 9600). Incoming bytes wait for serialRead, or with `event` reach the app as that event ({hex, text}). */
defineNative("serialOpen", { permission: "serial", available: unavailable, run: async ({ a, app }: Call) => {
  await open.get(app)?.stop();
  const port = await (await serial())!.requestPort(), baudRate = Number(a.baud) || 9600;
  for (const o of [...open.values()]) if (o.port === port) await o.stop(); // the browser hands every app the same object for one port
  await port.open({ baudRate });
  for (const o of [...open.values()]) if (port.mac && o.port.mac) await o.stop(false); // the Mac app has replaced that port already: closing would close this one
  const buf: Uint8Array[] = [], reader = port.readable!.getReader(), event = a.event ? String(a.event) : "";
  const pump = (async () => {
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      if (!event) buf.push(r.value);
      else void import("@utopia/sync/channel").then((m) => m.open(app).publish(event, heard(r.value)));
    }
  })().catch(() => void stop()); // unplugged: the next read says there is no port, not that nothing arrived
  let drop = () => {};
  const stop = async (close = true) => { open.delete(app); drop(); await reader.cancel().catch(() => undefined); await pump; if (close) await Promise.resolve(port.close()).catch(() => undefined); };
  open.set(app, { port, buf, stop });
  drop = hold(app, "serial", "serial", () => stop());
  return { baud: baudRate };
} });

defineNative("serialWrite", { permission: "serial", available: unavailable, run: async ({ a, app }: Call) => {
  const w = mine(app).port.writable!.getWriter();
  try { await w.write(bytesOf(a)); } finally { w.releaseLock(); }
  return true;
} });

/** What arrived since the last read: {hex, text}. */
defineNative("serialRead", { permission: "serial", available: unavailable, run: async ({ app }: Call) => {
  const o = mine(app), all = concat(o.buf);
  o.buf.length = 0;
  return heard(all);
} });

defineNative("serialClose", { permission: "serial", available: unavailable, run: async ({ app }: Call) => {
  const o = open.get(app);
  await o?.stop();
  return !!o;
} });
