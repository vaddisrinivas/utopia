// ADR 0077 §5: "Show me" for any app. The app's own demo track (apps/demos/<id>.demo.json) or one made from the app plays over its real screens on a throwaway copy;
// at the end (or Skip) the person is asked to keep the sample data or start fresh. Sample rows are tagged demo (packages/runtime/demoData.ts): start fresh deletes only those.
import type { DemoTrack } from "./demoTrack";
import { toast } from "@utopia/core/ui";
import { library } from "@utopia/device/device";
import { autoTrack, demoCount, withoutDemo, withSample } from "@utopia/runtime/demoData";
import { w } from "./strings/localize";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("shell"); // demo tracks come from this build's own catalog
import { tell } from "@utopia/util/changes";

declare const require: { context?: (d: string, deep: boolean, re: RegExp) => { keys(): string[]; (k: string): unknown } };
const ctx = (() => { try { return require.context?.("../../apps/demos", false, /\.demo\.json$/); } catch { return undefined; } })(); // Metro bundles them; a test run has no context
const fetched = new Map<string, DemoTrack | null>(); // web: the build has no require.context; the track is fetched from the catalog (public/catalog/demos) when the demo starts
/** The app's own demo track, or one made from the app. */
export const trackFor = (id: string): DemoTrack | null => {
  const own = ctx?.keys().includes(`./${id}.demo.json`) ? (ctx(`./${id}.demo.json`) as DemoTrack) : fetched.get(id) ?? null;
  const pkg = library.get(id);
  return own ?? (pkg ? (autoTrack(pkg) as unknown as DemoTrack) : null);
};

type State = { playing: string; asking: string; n: number };
let state: State = { playing: "", asking: "", n: 0 };
const subs = new Set<() => void>();
const set = (s: Partial<State>) => ((state = { ...state, ...s, n: state.n + 1 }), subs.forEach((f) => f()));
export const demoState = () => state;
export const onDemo = (f: () => void) => (subs.add(f), () => void subs.delete(f));

export const startDemo = (id: string): void | Promise<void> => {
  if (ctx || fetched.has(id) || typeof fetch === "undefined") return set({ playing: id, asking: "" });
  return fetch(`${process.env.EXPO_BASE_URL ?? ""}/catalog/demos/${encodeURIComponent(id)}.demo.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((t) => { fetched.set(id, t && Array.isArray(t.steps) ? (t as DemoTrack) : null); set({ playing: id, asking: "" }); });
};
/** The demo is over or skipped: ask what to do with the sample data. */
export const endDemo = () => set({ playing: "", asking: state.playing || state.asking });
export const dismissAsk = () => set({ asking: "" });

/** Adds the sample rows (tagged) to the app's real data. */
export function loadSample(id: string) {
  const pkg = library.get(id);
  if (!pkg) return;
  library.keep(id, "Before sample data");
  library.save(id, withSample(pkg, library.data(id)));
  tell(); // the open app starts again from its data
  set({ asking: "", playing: "" }); // a replay still mounted would draw its Skip bar over the freshly loaded rows
}
/** Start fresh: only demo rows go; what the person added stays. The toast offers Undo. */
export function startFresh(id: string) {
  const before = library.data(id);
  set({ asking: "", playing: "" });
  if (!before || !demoCount(before)) return;
  library.save(id, withoutDemo(before));
  tell();
  toast(w("Sample data removed"), () => { library.save(id, before); tell(); });
}
export { Replay } from "../shellui/Replay"; // the ghost-pointer player lives with the demo state (ADR 0110)
