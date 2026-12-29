// A held device (ADR 0172): locked as lost, being erased, or erased. The shell starts nothing and draws only its screen (appframe's "held" gate), on
// every platform, and an erase goes on from here. An erased device stays on it until the person starts over.
import "@utopia/native/storage"; // before the layout: the mark is read at the very start
import "@utopia/native/asked"; // and before any app: a restored database opens no workplace app
import { reloadAppAsync } from "expo";
import { setStatusBarStyle } from "expo-status-bar";
import { getNetworkStateAsync, NetworkStateType } from "expo-network";
import { drawn, endedWell, goOn, takeNewest } from "@utopia/native/updates";
import { OWN } from "@utopia/native/newInstall";
import { screenUp } from "@utopia/device/crash";
import { dropSecret, secretStays } from "@utopia/net/secrets";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { heldBy, onRules, rulesChanged } from "@utopia/net/rules";
import { PHONE_FIND } from "@utopia/sync/osSearch";
import { BEFORE, tooNew, unanswered, waiting } from "@utopia/util/floor";
import { ls } from "@utopia/util/store";
import { w } from "./strings/localize";

const ERASED = "utopia:erased";
type Hold = "" | "lock" | "erase" | "erased" | "newer" | "fetch" | "before"; // before: keys of an earlier install wait for an answer (native/newInstall.ts); newer: this code is older than the data; fetch: the first start waits for the signed version (ADR 0174)
const hold = (): Hold => { const h = heldBy(); return h ? (h.erase ? "erase" : "lock") : ls().getItem(ERASED) ? "erased" : tooNew() ? "newer" : waiting() ? "fetch" : unanswered() ? "before" : ""; };
const again = () => (endedWell(), reloadAppAsync("Held").then(() => true, () => false));

/** The hold this start ran nothing for. Its page stays until Utopia has started again: a Home drawn before that runs nothing, holds the restart up for seconds and then goes blank. */
let skipped: Hold = "", tries = 0;
const newerCode = async (asked: boolean) => {
  if (await takeNewest(asked)) return true;
  if (asked && !(await import("expo-updates").then((u) => u.isEnabled, () => false))) void again(); // no updates: opening anew is all there is
  return false;
};
/** What an order or a half-done erase still asks of this device (orderRounds.ts); names what couldn't be erased. */
export const heldStep = () => import("@utopia/device/orderRounds").then(async (m) => { const left = await m.heldNow().catch(() => [] as string[]); m.poll(); return left; });
/** Asked once, at the start: true when the start must run nothing. */
export const heldAtStart = () => (skipped = hold()) !== "";
/** With keys of an earlier install: they are used. The mark stays as "0": a store left empty would be asked about again. */
export const startAnew = () => (ls().removeItem(ERASED), unanswered() && ls().setItem(BEFORE, "0"), rulesChanged());
/** With keys of an earlier install: asks once more, then starts fresh. A key the phone won't let go of leaves the question up. */
export async function eraseAgain() {
  if (tries++ && hold() === "before") {
    await Promise.allSettled(OWN.map(dropSecret));
    if (!(await Promise.all(OWN.map(secretStays))).some(Boolean)) return (ls().removeItem(BEFORE), startAnew());
  }
  rulesChanged();
}

/** The params of the held screen, or null while the device is open. Nothing is done before `ready`: the web and the Mac open their data and keys first. */
export function useHeld(ready: boolean): Record<string, string> | null {
  const now = useSyncExternalStore(onRules, hold, () => "" as Hold), state = now || skipped, tried = useSyncExternalStore(onRules, () => tries, () => 0);
  const [left, setLeft] = useState("");
  const [failed, setFailed] = useState(""), [net, setNet] = useState(""), [tick, setTick] = useState(0);
  const unsure = useSyncExternalStore(onRules, () => ls().getItem(PHONE_FIND) !== null, () => false); // erased, but the system's search hasn't answered
  useEffect(() => {
    if (!ready) return;
    if (skipped && !now) return void again().then((ok) => { if (!ok) { skipped = ""; setTick((n) => n + 1); } }); // opened again: the start it left out runs now
    if (skipped) skipped = now;
    if (!state) (drawn(), screenUp());
    else setStatusBarStyle?.("auto"); // no shell under this screen: without it the clock is white on white
    setLeft("");
    if (state === "erased" && unsure) void import("@utopia/native/erase").then((e) => e.clearSearch()).then(rulesChanged);
    if (state === "newer" || state === "fetch") {
      setFailed("");
      void getNetworkStateAsync().then((n) => setNet(n.isConnected === false ? "none" : n.type === NetworkStateType.CELLULAR ? "mobile" : "")).catch(() => undefined);
      void newerCode(tried > 0).then((going) => { if (going) return; goOn(); if (hold()) setFailed("?"); rulesChanged(); });
    }
    if (state === "erase") void heldStep().then((l) => setLeft(l.join(","))); // nothing left: it starts anew by itself
    // locked: only what reads the order that opens it again, and the outside surfaces emptied
    if (state === "lock") {
      void heldStep();
      void import("@utopia/sync/syncWake").then((m) => m.startSyncWake());
      void import("@utopia/native/widget").then((m) => m.startWidget());
      void import("@utopia/native/erase").then((e) => e.cancelNotices());
    }
  }, [now, state, tried, ready]);
  // something moves while the first start downloads: Expo counts files, not bytes, so its number would stand still on the large one
  useEffect(() => {
    if (state !== "fetch" || failed) return;
    const t = setInterval(() => setTick((n) => n + 1), 200);
    return () => clearInterval(t);
  }, [state, failed]);
  return useMemo(() => (state ? { part: "gate", gate: "held", id: "sys-held", state, left, search: unsure ? "?" : "", failed, net, tick: String(tick), sure: tried ? "1" : "" } : null), [state, left, unsure, failed, net, tick, tried]);
}

const names: Record<string, () => string> = {
  keys: () => w("keys"), "recordings and live status": () => w("recordings and live status"), reminders: () => w("reminders"),
  "push messages": () => w("push messages"), "background work": () => w("background work"), search: () => w("search"), widgets: () => w("widgets"),
  "voice and car": () => w("voice and car"), modes: () => w("modes"), "room maps": () => w("room maps"), watch: () => w("watch"), files: () => w("files"),
  "the picked folder's permission": () => w("the picked folder's permission"), "browser database": () => w("browser database"),
  "saved data": () => w("saved data"), "removed entries": () => w("removed entries"),
};

/** The first start's sentences: why it failed when that is known, that the data is safe, and what mobile data will cost. */
const fetching = (p: Record<string, string>) =>
  [p.failed && p.net === "none" ? w("No internet connection.") : "", p.failed ? w("Couldn't get the newest version. Your data is safe on this device.") : w("Getting the newest version. Your data stays on this device."), p.net === "mobile" ? w("You're on mobile data. The download is about 50 MB.") : ""].filter(Boolean).join(" ");
const spinner = (p: Record<string, string>) => (p.state === "fetch" && !p.failed ? [{ name: `circle-slice-${((Number(p.tick) || 0) % 8) + 1}` }] : []);

/** Keys of an earlier install: the question, then what starting fresh costs. */
const before = (p: Record<string, string>) => (p.sure
  ? [w("Start fresh?"), w("The old sync keys are removed from this iPhone. Unless another of your devices has your data, or you wrote down your sync code and recovery key, what you synced can never be opened again.")]
  : [w("Utopia was on this iPhone before."), w("The keys to the data synced then are still here. Use them to get it back. Start fresh if it isn't yours or you don't want it.")]);
function buttons(p: Record<string, string>, left: boolean) {
  if (p.state === "before") return { anew: [{ label: w("Use what was here before") }], again: [{ label: w("Start fresh") }] };
  return { anew: p.state === "erased" ? [{ label: w("Start over") }] : [], again: left || p.state === "newer" || (p.state === "fetch" && p.failed) ? [{ label: w("Try again") }] : [] };
}

/** What the held screen says, and which button it has. */
export function heldView(p: Record<string, string>) {
  const left = p.left ? p.left.split(",") : [];
  const [title, text] =
    p.state === "erased" ? (p.search ? [w("Your data here is erased."), w("Whether Utopia's search entries are gone isn't confirmed.")] : [w("Erased"), w("Everything Utopia kept on this device is gone.")])
    : p.state === "lock" ? [w("This device is locked"), ""] // the line under it says who and why (appframe)
    : left.length ? [w("Not everything could be erased"), w("Still here: {places}. This device stays locked and tries again at the next start.", { places: left.map((n) => names[n]?.() ?? n).join(", ") })]
    : p.state === "newer" ? [w("Your data here comes from a newer Utopia."), w("It is safe. Update Utopia to open it.")]
    : p.state === "fetch" ? [w("Getting Utopia ready"), fetching(p)]
    : p.state === "before" ? before(p)
    : [w("Erasing this device…"), ""];
  const glyph = p.state === "fetch" || p.state === "newer" ? "download" : "lock-outline";
  return { glyph, busy: spinner(p), title, text, ...buttons(p, left.length > 0) };
}
