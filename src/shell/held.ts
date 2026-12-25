// A held device (ADR 0172): locked as lost, being erased, or erased. The shell starts nothing and draws only its screen (appframe's "held" gate), on
// every platform, and an erase goes on from here. An erased device stays on it until the person starts over.
import "@utopia/native/storage"; // before the layout: the mark is read at the very start
import "@utopia/native/asked"; // and before any app: a restored database opens no workplace app
import { reloadAppAsync } from "expo";
import { setStatusBarStyle } from "expo-status-bar";
import { getNetworkStateAsync, NetworkStateType } from "expo-network";
import { drawn, takeNewest } from "@utopia/native/updates";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { heldBy, onRules, rulesChanged } from "@utopia/net/rules";
import { PHONE_FIND } from "@utopia/sync/osSearch";
import { tooNew, waiting } from "@utopia/util/floor";
import { ls } from "@utopia/util/store";
import { w } from "./strings/localize";

const ERASED = "utopia:erased";
type Hold = "" | "lock" | "erase" | "erased" | "newer" | "fetch"; // newer: this code is older than the data; fetch: the first start waits for the signed version (ADR 0174)
const hold = (): Hold => { const h = heldBy(); return h ? (h.erase ? "erase" : "lock") : ls().getItem(ERASED) ? "erased" : tooNew() ? "newer" : waiting() ? "fetch" : ""; };
const again = () => void reloadAppAsync("Held").catch(() => undefined);

let skipped = false, tries = 0;
const newerCode = async (asked: boolean) => {
  if (await takeNewest(asked)) return true;
  if (asked && !(await import("expo-updates").then((u) => u.isEnabled, () => false))) again(); // no updates: opening anew is all there is
  return false;
};
/** What an order or a half-done erase still asks of this device (orderRounds.ts); names what couldn't be erased. */
export const heldStep = () => import("@utopia/device/orderRounds").then(async (m) => { const left = await m.heldNow().catch(() => [] as string[]); m.poll(); return left; });
/** Asked once, at the start: true when the start must run nothing. */
export const heldAtStart = () => (skipped = hold() !== "");
export const startAnew = () => (ls().removeItem(ERASED), rulesChanged());
export const eraseAgain = () => (tries++, rulesChanged());

/** The params of the held screen, or null while the device is open. Nothing is done before `ready`: the web and the Mac open their data and keys first. */
export function useHeld(ready: boolean): Record<string, string> | null {
  const state = useSyncExternalStore(onRules, hold, () => "" as Hold), tried = useSyncExternalStore(onRules, () => tries, () => 0);
  const [left, setLeft] = useState("");
  const [failed, setFailed] = useState(""), [net, setNet] = useState(""), [tick, setTick] = useState(0);
  const unsure = useSyncExternalStore(onRules, () => ls().getItem(PHONE_FIND) !== null, () => false); // erased, but the system's search hasn't answered
  useEffect(() => {
    if (!ready) return;
    if (skipped && !state) return void ((skipped = false), again()); // opened again: the start it left out runs now
    if (!state) drawn();
    else setStatusBarStyle?.("auto"); // no shell under this screen: without it the clock is white on white
    setLeft("");
    if (state === "erased" && unsure) void import("@utopia/native/erase").then((e) => e.clearSearch()).then(rulesChanged);
    if (state === "newer" || state === "fetch") {
      setFailed("");
      void getNetworkStateAsync().then((n) => setNet(n.isConnected === false ? "none" : n.type === NetworkStateType.CELLULAR ? "mobile" : "")).catch(() => undefined);
      void newerCode(tried > 0).then((going) => setFailed(going ? "" : "?"));
    }
    if (state === "erase") void heldStep().then((l) => setLeft(l.join(","))); // nothing left: it starts anew by itself
    // locked: only what reads the order that opens it again, and the outside surfaces emptied
    if (state === "lock") {
      void heldStep();
      void import("@utopia/sync/syncWake").then((m) => m.startSyncWake());
      void import("@utopia/native/widget").then((m) => m.startWidget());
      void import("@utopia/native/erase").then((e) => e.cancelNotices());
    }
  }, [state, tried, ready]);
  // something moves while the first start downloads: Expo counts files, not bytes, so its number would stand still on the large one
  useEffect(() => {
    if (state !== "fetch" || failed) return;
    const t = setInterval(() => setTick((n) => n + 1), 200);
    return () => clearInterval(t);
  }, [state, failed]);
  return useMemo(() => (state ? { part: "gate", gate: "held", id: "sys-held", state, left, search: unsure ? "?" : "", failed, net, tick: String(tick) } : null), [state, left, unsure, failed, net, tick]);
}

const names: Record<string, () => string> = {
  keys: () => w("keys"), "recordings and live status": () => w("recordings and live status"), reminders: () => w("reminders"),
  "push messages": () => w("push messages"), "background work": () => w("background work"), search: () => w("search"), widgets: () => w("widgets"),
  "voice and car": () => w("voice and car"), modes: () => w("modes"), watch: () => w("watch"), files: () => w("files"),
  "the picked folder's permission": () => w("the picked folder's permission"), "browser database": () => w("browser database"),
  "saved data": () => w("saved data"), "removed entries": () => w("removed entries"),
};

/** The first start's sentences: why it failed when that is known, that the data is safe, and what mobile data will cost. */
const fetching = (p: Record<string, string>) =>
  [p.failed && p.net === "none" ? w("No internet connection.") : "", p.failed ? w("Couldn't get the newest version. Your data is safe on this device.") : w("Getting the newest version. Your data stays on this device."), p.net === "mobile" ? w("You're on mobile data. The download is about 50 MB.") : ""].filter(Boolean).join(" ");
const spinner = (p: Record<string, string>) => (p.state === "fetch" && !p.failed ? [{ name: `circle-slice-${((Number(p.tick) || 0) % 8) + 1}` }] : []);

/** What the held screen says, and which button it has. */
export function heldView(p: Record<string, string>) {
  const left = p.left ? p.left.split(",") : [];
  const [title, text] =
    p.state === "erased" ? (p.search ? [w("Your data here is erased."), w("Whether Utopia's search entries are gone isn't confirmed.")] : [w("Erased"), w("Everything Utopia kept on this device is gone.")])
    : p.state === "lock" ? [w("This device is locked"), ""] // the line under it says who and why (appframe)
    : left.length ? [w("Not everything could be erased"), w("Still here: {places}. This device stays locked and tries again at the next start.", { places: left.map((n) => names[n]?.() ?? n).join(", ") })]
    : p.state === "newer" ? [w("Your data here comes from a newer Utopia."), w("It is safe. Update Utopia to open it.")]
    : p.state === "fetch" ? [w("Getting Utopia ready"), fetching(p)]
    : [w("Erasing this device…"), ""];
  const glyph = p.state === "fetch" || p.state === "newer" ? "download" : "lock-outline";
  return { glyph, busy: spinner(p), title, text, anew: p.state === "erased" ? [{}] : [], again: left.length || p.state === "newer" || (p.state === "fetch" && p.failed) ? [{}] : [] };
}
