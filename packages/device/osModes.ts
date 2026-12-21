// The OS's own state as Workflows triggers (flows.ts addWhen), so a rule (and so a mode, modes.ts) can follow it:
//  wifi      `is`: the network's name; fires on joining it (`on: "leave"`: on leaving it). Netinfo reads the name; phones only, with location allowed.
//  bluetooth `is`: part of a device's name (the car, headphones); fires when it connects (or `leave`: disconnects).
//  focus     `is`: "dnd" / "priority" / "alarms" / "none" (Android's Do Not Disturb filter), or "on" for any; iPhone: a Focus with Utopia's filter.
// Each reads null where it can't tell (web, a build without modules/utopia-modes), and a null read changes nothing.
// The native module also tells JS at once when one changes while Utopia runs; closed, the background run checks them (background.ts).
import { PermissionsAndroid, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
/** The part of a Workflows rule these triggers read (runner/flows.ts `Flow` has more). */
type Flow = { on?: string; is?: string; [k: string]: unknown };

/** What modules/utopia-modes reads: Android's interruption filter, or the mode an iPhone Focus picked ("" when its Focus is off); connected Bluetooth names. */
export type OsState = { focus: string; mode?: string; at?: number; bluetooth: string[] };
type Native = { state(): Promise<OsState>; setModes?(json: string): void; addListener(e: "change", f: () => void): { remove(): void } };
const mod = () => (Platform.OS === "web" ? null : requireOptionalNativeModule<Native>("UtopiaModes"));
export const osState = async (): Promise<OsState | null> => (await mod()?.state().catch(() => null)) ?? null;
/** The modes iOS lists for a Focus filter (id, name, icon). */
export const tellModes = (list: { id: string; name: string; icon?: string }[]) => mod()?.setModes?.(JSON.stringify(list.map(({ id, name, icon }) => ({ id, name, icon: icon ?? "" }))));
const onOs = (f: () => void) => { const s = mod()?.addListener("change", f); return () => s?.remove(); };

let asked = false;
/** The Wi-Fi network's name now; "" when not on Wi-Fi, null when this device can't tell. */
async function ssid(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    const n = (await import("@react-native-community/netinfo")).default;
    // iOS reads the name only when asked (and with the Wi-Fi entitlement, plugins/modes.js)
    if (!asked) {
      asked = true;
      n.configure({ shouldFetchWiFiSSID: true });
    }
    const s = await n.fetch("wifi");
    return s.type !== "wifi" ? "" : (s.details as { ssid?: string | null } | null)?.ssid ?? null; // null: no location permission, so no name
  } catch {
    return null;
  }
}
const onWifi = (f: () => void) => {
  let off: (() => void) | undefined, stopped = false;
  if (Platform.OS !== "web") void import("@react-native-community/netinfo").then((n) => { if (!stopped) off = n.default.addEventListener(f); }, () => undefined);
  return () => void ((stopped = true), off?.());
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Fires on crossing into what the rule names (or out of it, with `on: "leave"`); notes whether it held. Pure: the tests' core. */
export const edge = (f: Flow, holds: boolean, was: boolean | undefined) => ({ note: holds, fire: was !== undefined && holds !== was && holds === (f.on !== "leave") ? {} : undefined });
export const focusHolds = (f: Flow, s: OsState) => {
  const want = (f.is ?? "on").toLowerCase(), on = !!s.focus && s.focus !== "off";
  return want === "on" ? on : want === "off" ? !on : same(s.focus, want) || (!!s.mode && same(s.mode, want));
};
export const btHolds = (f: Flow, s: OsState) => !!f.is && s.bluetooth.some((n) => n.toLowerCase().includes(f.is!.toLowerCase()));

/** The OS triggers flows.ts registers with `addWhen` (the runner sits above this file, so it does the registering). */
export const OS_WHENS = {
  wifi: { read: () => ssid(), test: (f: Flow, name: string, was: boolean | undefined) => edge(f, !!f.is && same(name, f.is), was), listen: onWifi },
  bluetooth: { read: () => osState(), test: (f: Flow, s: OsState, was: boolean | undefined) => edge(f, btHolds(f, s), was), listen: onOs },
  focus: { read: () => osState(), test: (f: Flow, s: OsState, was: boolean | undefined) => edge(f, focusHolds(f, s), was), listen: onOs },
};

/** While Utopia runs: an iPhone Focus that picked a mode (or ended) switches it (modes.ts fromFocus), on start and on each change. */
export function startOsModes(follow: (s: OsState) => void) {
  const check = () => void osState().then((s) => s && follow(s));
  check();
  return onOs(check);
}

/** What a rule on this kind needs the person to allow: Wi-Fi's name needs location; Android's Bluetooth names need Nearby devices. */
export async function askFor(kind: string): Promise<void> {
  if (Platform.OS === "web") return;
  if (kind === "wifi") await (await import("expo-location")).requestForegroundPermissionsAsync().catch(() => undefined);
  if (kind === "bluetooth" && Platform.OS === "android" && Number(Platform.Version) >= 31) await PermissionsAndroid.request("android.permission.BLUETOOTH_CONNECT").catch(() => undefined);
}
