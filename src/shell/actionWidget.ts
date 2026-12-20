// The Actions widget's app side, shared by widget.ios.tsx and widget.android.tsx: it hands the widget the quick actions (packages/device/quick.ts)
// and runs the buttons tapped there. A tap is written into the widget's own props by its layout ({k, at} in `tapped`), so one tapped
// while Utopia slept runs when Utopia next wakes; the tap event (Utopia awake) runs it at once. The answer shows on the widget.
import { router } from "expo-router";
import { AppState } from "react-native";
import { addUserInteractionListener } from "expo-widgets";
import { onQuick, quick, runTapped, withApps } from "../../packages/device/quick";
import { tell } from "../../packages/native/reminders";

export type Tap = { k: string; at: number };
export type ActionProps = { items: { key: string; label: string }[]; tapped: Tap[]; said: string };
export const NAME = "UtopiaActions"; export const quickKey = (label: string) => quick().find((q) => q.label === label)?.key; // the Quick actions key a saved widget button was added under (joinQuick), so a tap uses the one tap path

/** `draw` writes props (plus the platform's look); `read` gets the taps the widget kept. Returns what stops it. */
export function startActions(draw: (p: ActionProps) => void, read: () => Promise<Tap[]>, source = NAME) {
  let said = "", busy = Promise.resolve();
  const items = () => withApps().map((q) => ({ key: q.key, label: q.label }));
  const push = () => draw({ items: items(), tapped: [], said });
  const drain = () => (busy = busy.then(async () => {
    let ran = false;
    await runTapped(await read().catch(() => []), (d, q) => {
      ran = true;
      said = `${q.label}: ${d.text}`.slice(0, 80);
      if (d.open == null) return;
      if (AppState.currentState === "active") router.push(`/${d.open}` as never); // a confirm screen, or a screen it opens
      else tell(`${q.label}: tap to finish in Utopia`, d.open);
    });
    if (ran) push();
  }).catch(() => undefined));
  const offQuick = onQuick(push);
  const tap = addUserInteractionListener((e) => void (e.source === source && drain()));
  const awake = AppState.addEventListener("change", (s) => void (s === "active" && drain()));
  push();
  void drain();
  return () => (offQuick(), tap.remove(), awake.remove());
}
