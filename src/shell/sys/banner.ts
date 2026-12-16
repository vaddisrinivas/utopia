// What floats over every screen (ADR 0076): a save that failed says so instead of vanishing (tap to dismiss), and a small Offline chip (ADR 0063: never a page; everything keeps
// working from this device, changes wait here and go when the network is back). The words and look are apps/system/banner.utopia.json; the frame that floats it is renderer/shellHost.
import app from "../../../apps/system/banner.utopia.json";
import { onSaveFailed } from "../../../packages/sync/storage";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { one } from "./kit";

const full = (e: unknown) => /quota|full|space/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);
let why = "", off = globalThis.navigator?.onLine === false;
const heard = new Set<() => void>(), tell = () => heard.forEach((f) => f());
/** Redraw the floating banners when the failure or the network changes. */
export const onBanner = (f: () => void) => (heard.add(f), () => void heard.delete(f));
onSaveFailed((e) => ((why = full(e) ? w("storage is full") : String((e as Error)?.message || e)), tell()));
globalThis.addEventListener?.("online", () => ((off = false), tell()));
globalThis.addEventListener?.("offline", () => ((off = true), tell()));

provide("banner", "A failed save (its words) and whether the device is offline, for the floating banners", () => ({
  fail: one(why, { text: w("Couldn't save: {why}", { why }), a11y: w("Couldn't save: {why}. Dismiss", { why }) }),
  offline: one(off),
}));
ops("banner", { dismiss: ["Dismiss the failed-save banner", "", () => void (why = "")] });
export const banner = system("banner", app);
