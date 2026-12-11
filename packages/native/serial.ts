// USB / serial devices (natives serialOpen, serialWrite, serialRead, serialClose): Web Serial in Chrome and Edge (web, Windows, Mac). No phone has a maintained
// Expo-compatible serial library (react-native-usb-serialport: 2024, react-native-serialport: 2022), so phones say so instead of pretending.
import { bytesOf, heard } from "./bytes";
import { defineNative, type Call } from "./registry";

type Port = { open(o: { baudRate: number }): Promise<void>; close(): Promise<void>; readable: ReadableStream<Uint8Array> | null; writable: WritableStream<Uint8Array> | null };
type Open = { port: Port; buf: Uint8Array[]; stop: () => Promise<void> };
const serial = () => (globalThis.navigator as unknown as { serial?: { requestPort(o?: unknown): Promise<Port> } } | undefined)?.serial;
const open = new Map<string, Open>(); // one open port per app

const unavailable = async () => {
  if (serial()) return null;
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
  const port = await serial()!.requestPort(), baudRate = Number(a.baud) || 9600;
  await port.open({ baudRate });
  const buf: Uint8Array[] = [], reader = port.readable!.getReader(), event = a.event ? String(a.event) : "";
  const pump = (async () => {
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      if (!event) buf.push(r.value);
      else void import("../../src/utopia/channel").then((m) => m.open(app).publish(event, heard(r.value)));
    }
  })().catch(() => undefined);
  open.set(app, { port, buf, stop: async () => { open.delete(app); await reader.cancel().catch(() => undefined); await pump; await Promise.resolve(port.close()).catch(() => undefined); } });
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
