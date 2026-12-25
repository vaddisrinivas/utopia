// Which AI answers a request. This device's own model comes first (Apple Foundation Models, Android's Gemini Nano, Chrome's built-in
// model on the web: ai.ts' device AI) for picking actions, filling their params, short answers and summaries. Your cloud key or server
// answers only when there's no device model, the request is too big for one, or you asked: this once (the chat's Cloud switch) or
// always (Settings → AI). Nothing goes to a cloud without a key or server you set. The chat and Siri say which brain answered.
import { Platform } from "react-native";
import { client, deviceAI, DEVICE, onDevice, type AI } from "./ai";
import { library } from "@utopia/util/libraryPort";
import { aiOff } from "@utopia/net/egress";

export type Where = "device" | "cloud";
/** About what a device model takes in one go: Apple's holds 4,096 tokens in all (prompt, tools and reply), ~3.5 characters a token. */
export const DEVICE_CHARS = 8000;
const KEY = "utopia:ai-cloud";
/** Settings → AI: always use the cloud key (true) or this device first (false, the default). */
export const cloudAlways = () => globalThis.localStorage?.getItem(KEY) === "always";
export const setCloud = (on: boolean) => (on ? globalThis.localStorage.setItem(KEY, "always") : globalThis.localStorage.removeItem(KEY));

/** What a request has to go on: a device model, a cloud key, the Settings choice, this request's own opt-in, its size, and whether it's a big job (making an app). */
export type Ask = { device: boolean; cloud: boolean; always?: boolean; now?: boolean; size?: number; big?: boolean };
/** Where one request goes, or null when there's no AI at all. */
export function route(a: Ask): Where | null {
  if (a.cloud && (a.now || a.always)) return "cloud";
  if (a.device && !a.big && (a.size ?? 0) <= DEVICE_CHARS) return "device";
  return a.cloud ? "cloud" : a.device ? "device" : null;
}

let ready: boolean | undefined; // the device model, probed once (startVoice and the chat ask)
export const probeDevice = async () => (ready = /available|download/.test(await onDevice().catch(() => "")));
/** Tests. */
export const setDeviceReady = (on: boolean | undefined) => void (ready = on);
const hasDevice = () => !aiOff() && (!!ready || library.aiUrl() === DEVICE);
/** This device's model by name, said under its answers. */
const deviceName = () => (Platform.OS === "ios" || Platform.OS === "macos" ? "Apple Intelligence" : Platform.OS === "android" ? "Gemini Nano" : "this browser's AI");
/** A cloud key or server you set yourself (the device setting is not one). */
export const cloudSet = () => library.aiUrl() !== DEVICE && !!(library.key() || library.aiUrl());

export type Brain = { where: Where; ai: AI; label: string };
/** The AI for one request (see route), with the words that say which one answered. */
export function brain(o: Pick<Ask, "now" | "size" | "big"> = {}): Brain | null {
  const where = route({ device: hasDevice(), cloud: cloudSet(), always: cloudAlways(), ...o });
  if (where === "device") return { where, ai: deviceAI(), label: `On this device · ${deviceName()}` };
  const ai = where && client(library.key(), library.model(), library.aiUrl());
  return ai ? { where: "cloud", ai, label: ai.name } : null;
}
/** The apps' `ask` op and other short answers: the device first. */
export const smallAI = (size = 0) => brain({ size })?.ai ?? null;
