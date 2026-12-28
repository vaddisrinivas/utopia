// What floats over every screen (ADR 0076): a save that failed says so instead of vanishing (tap to dismiss), and a small Offline chip (ADR 0063: never a page; everything keeps
// working from this device, changes wait here and go when the network is back). The words and look are apps/system/banner.utopia.json; the frame that floats it is renderer/shellHost.
import { onSaveFailed } from "@utopia/sync/storage";
import { relayClock } from "@utopia/net/fetch";
import { library } from "@utopia/util/libraryPort";
import { readJson, writeJson } from "@utopia/util/store";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { one, lazyApp } from "./kit";
const app = lazyApp("banner");

const full = (e: unknown) => /quota|full|space/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);
let why = "", off = globalThis.navigator?.onLine === false;
const heard = new Set<() => void>(), tell = () => heard.forEach((f) => f());
/** Redraw the floating banners when the failure or the network changes. */
export const onBanner = (f: () => void) => (heard.add(f), () => void heard.delete(f));
onSaveFailed((e) => ((why = full(e) ? w("storage is full") : String((e as Error)?.message || e)), tell()));
globalThis.addEventListener?.("online", () => ((off = false), tell()));
globalThis.addEventListener?.("offline", () => ((off = true), tell()));
const SAID = "utopia:clockSaid";
/** This device's own clock is off, by the relay's: said once a day, before a count or an edit goes wrong by it. From five minutes, as sync itself counts (crdt.ts SKEW). */
relayClock.heard = (ms) => {
  const title = w("The date or time on this device is wrong"), n = Math.round(Math.abs(ms) / 6e4);
  if (n <= 5 || Math.abs(Date.now() - readJson<number>(SAID, 0)) < 864e5) return; // kept outside the inbox, which a person clears
  writeJson(SAID, Date.now());
  library.note({ app: "utopia", title, body: w(ms > 0 ? "It is about {n} min behind. Set date and time to automatic: until then a change can be lost, and a count of stock, pills or money can come out wrong." : "It is about {n} min ahead. Set date and time to automatic: until then a change can be lost, and a count of stock, pills or money can come out wrong.", { n }) });
};

provide("banner", "A failed save (its words) and whether the device is offline, for the floating banners", () => ({
  fail: one(why, { text: w("Couldn't save: {why}", { why }), a11y: w("Couldn't save: {why}. Dismiss", { why }) }),
  offline: one(off),
}));
ops("banner", { dismiss: ["Dismiss the failed-save banner", "", () => void (why = "")] });
export const banner = system("banner", app);
