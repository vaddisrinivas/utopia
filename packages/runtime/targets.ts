// Where an app works best (`utopia.targets`; docs/decisions/0025-capability-manifests.md). Not set, it is worked out from the building blocks the app uses
// (each block's `targets` in packages/capabilities/<name>/manifest.ts); what the app sets wins, field by field. Only ever a note: nothing here blocks install or open.
import type { Device, Input, Targets, UtopiaPackage } from "@utopia/spec/src/format";
import { capOf, specOf } from "@utopia/capabilities";
import { thisDevice, type DeviceDescriptor } from "@utopia/runtime/descriptor";
import { w } from "@utopia/util/say";

export type Fit = Required<Omit<Targets, "surfaces" | "transport" | "notOn">> & Pick<Targets, "surfaces" | "transport" | "notOn">;
/** The devices "everywhere" means (a headset is named, never assumed). */
const EVERYWHERE: readonly Device[] = ["phone", "tablet", "desktop", "web"];
/** Input that is best on some devices: tilt wants a phone or tablet, a gamepad wants a computer. Touch and keyboard work nearly anywhere, so they prefer nothing. */
const PREFERS: Partial<Record<Input, Device[]>> = { tilt: ["phone", "tablet"], gamepad: ["desktop", "web"] };
const both = <T,>(a: readonly T[], b: readonly T[]) => a.filter((x) => b.includes(x));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What each building block in the app says (devices, input), once per component it uses. */
const uses = (p: UtopiaPackage) => (p.messages ?? []).flatMap((m) => ("createSurface" in m ? Object.values(m.createSurface.components ?? {}) : [])).flatMap((def) => {
  const cap = isObj(def) ? capOf(String(def.component)) : undefined;
  return cap && isObj(def) ? [{ cap, t: typeof cap.targets === "function" ? cap.targets(def) : cap.targets }] : [];
});

/** Worked out from the blocks the app uses alone. */
export function derive(p: Pick<UtopiaPackage, "messages">): Fit {
  const found = uses(p as UtopiaPackage);
  // a headset joins the list only when a block names it (VR) and every block that limits devices names it too
  const devices = found.reduce<Device[]>((d, { t }) => (t.devices ? both(d, t.devices) : d), [...EVERYWHERE, ...(found.some(({ t }) => t.devices?.includes("headset")) ? (["headset"] as const) : [])]);
  const input = [...new Set(found.flatMap(({ t }) => t.input ?? []))];
  const wants = input.flatMap((i) => (PREFERS[i] ? [PREFERS[i]!] : []));
  const best = wants.length ? both(wants.reduce<Device[]>((d, x) => both(d, x), [...EVERYWHERE]), devices) : [];
  return { devices, input: input.length ? input : ["touch"], orientation: "any", bestOn: best.length ? best : devices.length < EVERYWHERE.length ? devices : [] };
}
/** The app's targets: what it sets, else what its blocks imply. An empty `bestOn` means no preference. */
export const targetsOf = (p: UtopiaPackage): Fit => ({ ...derive(p), ...Object.fromEntries(Object.entries(p.utopia.targets ?? {}).filter(([, v]) => v !== undefined)) });

const list = (ds: readonly string[]) => (ds.length > 1 ? `${ds.slice(0, -1).join(", ")} ${w("and")} ${ds[ds.length - 1]}` : ds[0] ?? "");
/** "Works everywhere", "Best on phone and tablet", "Works on phone and tablet". */
export function label(t: Fit): string {
  if (t.devices.length < EVERYWHERE.length && !EVERYWHERE.every((d) => t.devices.includes(d))) return w("Works on {devices}", { devices: list(t.devices.map((d) => w(d))) });
  return t.bestOn.length && t.bestOn.length < EVERYWHERE.length ? w("Best on {devices}", { devices: list(t.bestOn.map((d) => w(d))) }) : w("Works everywhere");
}

/** This device as targets name devices, read from its descriptor (descriptor.ts, ADR 0042): a web build (`platform`: a browser or the Mac and Windows shells) counts as web and desktop; else a tablet by its shorter side, else a phone. */
export const hereDevices = (d: DeviceDescriptor = thisDevice()): Device[] => (["web", "macos", "windows", "linux"].includes(d.platform ?? "") ? ["web", "desktop"] : (d.screen?.h ?? 0) >= 600 ? ["tablet"] : ["phone"]);
/** Whether this device is one the app is for. */
export const fits = (t: Fit, here: readonly Device[]) => t.devices.some((d) => here.includes(d));
/** What won't work on this device, in plain lines (none when it is a target and nothing needs more). */
export function wontWork(p: UtopiaPackage, here: readonly Device[]): string[] {
  const t = targetsOf(p), out = new Set<string>();
  for (const { cap, t: ct } of uses(p)) if (ct.devices && !ct.devices.some((d) => here.includes(d))) out.add(w(cap.fallback));
  if (!fits(t, here) && !out.size) out.add(w("Made for {devices}; parts of it may not work or fit here", { devices: list(t.devices.map((d) => w(d))) }));
  if (t.input.includes("tilt") && !here.some((d) => d === "phone" || d === "tablet")) out.add(w("Tilt controls need a phone or tablet"));
  return [...out];
}

/** "Not available on watch and car" when the family build said so (`targets.notOn`); empty otherwise. */
export const notOnLine = (t: Pick<Fit, "notOn">): string => { const d = Object.keys(t.notOn ?? {}); return d.length ? w("Not available on {devices}", { devices: list(d.map((x) => w(x))) }) : ""; };

/** The app without `targets` fields that say what its blocks already imply: the assistant fills in only where it differs (ADR 0025). */
export function trimTargets<T extends Pick<UtopiaPackage, "messages" | "utopia">>(p: T): T {
  const t = p.utopia.targets;
  if (!t) return p;
  const d = derive(p), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), sorted = (x: unknown) => (Array.isArray(x) ? [...x].sort() : x);
  const keep = Object.fromEntries(Object.entries(t).filter(([k, v]) => v !== undefined && !same(sorted(v), sorted(d[k as keyof Fit]))));
  const { targets: _, ...rest } = p.utopia;
  return { ...p, utopia: Object.keys(keep).length ? { ...rest, targets: keep } : rest } as T;
}
