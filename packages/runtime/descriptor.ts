import { Dimensions } from "react-native";
import type { z } from "zod";
import type { deviceDescriptor } from "../../contracts/schemas";
import { PERMISSIONS } from "@utopia/spec/src/format";
import { isWeb, osName } from "@utopia/util/platform";
import { isTV, isTVOS } from "@utopia/util/tv";
import { myName } from "@utopia/util/profile";

/** device.descriptor (ADR 0042, contracts/schemas.ts): what this device is, from facts the shell already knows. Battery level and online are presence, never here. */
export type DeviceDescriptor = z.infer<typeof deviceDescriptor>;
/** What the hardware says (name, model, memory in bytes): set once by the app's native layer (packages/native/device.ts), the runner sets its own. The runtime stays free of native modules, so Node scripts and the runner can load it. */
type Hardware = { name?: string | null; model?: string | null; memory?: number | null };
let hw: Hardware = {};
export const setHardware = (h: Hardware) => void (hw = h);
export const deviceName = () => hw.name || hw.model || (isWeb() ? "Web" : "A device");
/** What other people see: the name given in Settings › You, else the kind of device; never the device's own name, which often holds a person's. */
export const nameForOthers = () => myName() || hw.model || (isWeb() ? "Web" : "A device");

/** The sensors a device may have: the permissions that read the world. A browser has one when its API is there; a phone or tablet app has them all. */
const SENSE = new Set(["camera", "microphone", "location", "motion", "biometrics"]);
const WEB: Record<string, string> = { camera: "mediaDevices", microphone: "mediaDevices", location: "geolocation" };
const sensors = () => PERMISSIONS.filter((p) => SENSE.has(p) && (!isWeb() || (p === "motion" ? "DeviceMotionEvent" in globalThis : !!WEB[p] && WEB[p] in (globalThis.navigator ?? {}))));

/**
 * This device's descriptor, unsigned (devicekeys.ts `publish` signs it with the device's own key and `id`). `platform` is what targets.ts tells a browser or the Mac and Windows shells from a phone or tablet by; screen sides are longest first, so turning the device changes nothing.
 */
export function thisDevice(id = "local"): DeviceDescriptor {
  const { width, height, scale } = Dimensions.get("window"), nav = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined, web = isWeb(), s = sensors();
  const memory = hw.memory ? hw.memory / 1048576 : nav?.deviceMemory ? nav.deviceMemory * 1024 : undefined;
  return {
    id, name: deviceName(), roles: ["screen", "controller", ...(s.length ? ["sensor" as const] : [])], surfaces: ["screen"],
    compute: { ...(nav?.hardwareConcurrency && { cores: nav.hardwareConcurrency }), ...(memory && { memoryMb: Math.round(memory) }) },
    screen: { w: Math.round(Math.max(width, height)), h: Math.round(Math.min(width, height)), ratio: scale, touch: !web || (nav?.maxTouchPoints ?? 0) > 0 },
    input: web ? ["pointer", "keyboard", ...((nav?.maxTouchPoints ?? 0) > 0 ? ["touch"] : [])] : ["touch"], platform: isTV() ? (isTVOS() ? "tvos" : "androidtv") : (osName() as DeviceDescriptor["platform"]),
    sensors: s, ...(web ? {} : { power: "battery" as const }), via: "self",
  };
}
