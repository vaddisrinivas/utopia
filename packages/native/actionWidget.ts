// The Actions widget's app side, shared by widget.ios.tsx and widget.android.tsx: it hands the widget the quick actions (packages/device/quick.ts)
// and runs the buttons tapped there. A tap is written into the widget's own props by its layout ({k, at} in `tapped`), so one tapped
// while Utopia slept runs when Utopia next wakes; the tap event (Utopia awake) runs it at once. The answer shows on the widget.
import { router } from "expo-router";
import { AppState } from "react-native";
import { addUserInteractionListener } from "expo-widgets";
import { log } from "@utopia/net/log";
import { onRules } from "@utopia/net/rules";
import { mayShow } from "@utopia/runtime/shut";
import { w } from "@utopia/util/say";
import { onQuick, quickFor, runTapped, withApps } from "@utopia/device/quick";
import { tell } from "./reminders";

export type Tap = { k: string; at: number };
export type ActionProps = { items: { key: string; label: string }[]; tapped: Tap[]; said: string };
const SAME = 5000; // a tap is written, then told: on a slow phone some time apart
export const NAME = "UtopiaActions"; export const quickKey = (_: string, b: Parameters<typeof quickFor>[0]) => quickFor(b)?.key; // the Quick actions key a saved widget button was added under (joinQuick), so a tap uses the one tap path

/** `draw` writes props (plus the platform's look); `read` gets the taps the widget kept. Returns what stops it. */
export function startActions(draw: (p: ActionProps) => void, read: () => Promise<Tap[]>, source = NAME) {
  let said = "", busy = Promise.resolve();
  const items = () => withApps().map((q) => ({ key: q.key, label: q.label }));
  // a redraw keeps the taps the widget holds (run ones are skipped by their time), so it can't drop one not run yet
  // the content is built first and the taps read last: a tap landing between the read and the write is overwritten there, and `drain` takes it from its event
  const push = () => { const list = items(); void read().then((tapped) => draw({ items: list, tapped, said }), (e) => log("", "workflow", `couldn't redraw the widget: ${String(e)}`)); };
  const met = new Set<number>(); // kept taps an event has spoken for
  /** The kept taps, and the one `e` tells of when a redraw overwrote it. Its button names its key as the event's target (one that asks "Tap again" does not: whether it was armed is not known). */
  const taps = (kept: Tap[], e?: { target: string; timestamp: number }) => {
    if (!e || !items().some((q) => q.key === e.target)) return kept;
    const own = kept.find((t) => t.k === e.target && !met.has(t.at) && Math.abs(t.at - e.timestamp) < SAME);
    met.add(own?.at ?? e.timestamp);
    return own ? kept : [...kept, { k: e.target, at: e.timestamp }];
  };
  const drain = (e?: { target: string; timestamp: number }) => (busy = busy.then(async () => {
    let ran = false;
    await runTapped(taps(await read().catch(() => []), e), (d, q) => {
      ran = true;
      said = `${q.label}: ${mayShow(q.ask.app ?? "", "kept") ? d.text : w("Open it to see")}`.slice(0, 80);
      if (d.open == null) return;
      if (AppState.currentState === "active") router.push(`/${d.open}` as never); // a confirm screen, or a screen it opens
      else tell(w("{name}: tap to finish in Utopia", { name: q.label }), d.open);
    }, source);
    if (ran) push();
  }).catch((e: unknown) => log("", "workflow", `widget tap not run: ${String(e)}`)));
  const offQuick = onQuick(push), offRules = onRules(() => ((said = ""), push())); // the last answer may be of an app that is managed now
  const tap = addUserInteractionListener((e) => void (e.source === source && drain(e)));
  const awake = AppState.addEventListener("change", (s) => void (s === "active" ? drain() : s === "background" && push())); // leaving: an app installed or allowed since adds shortcuts
  push();
  void drain();
  return () => (offQuick(), offRules(), tap.remove(), awake.remove());
}
