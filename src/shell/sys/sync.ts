import "./nav";
import { copyText } from "@utopia/native/copyText";
import { BRAND } from "@utopia/util/brand";
import { library } from "@utopia/device/device";
import { byRecord } from "@utopia/sync/conflicts";
import { installed } from "@utopia/device/home";
import { report, diag, waiting, type SyncState, type Why } from "@utopia/sync/syncStatus";
import { ops, provide, system } from "../capabilities";
import { moment } from "@utopia/util/say";
import { nm, w } from "../strings/localize";
import { lastText, leftOut } from "./backup";
import { fail, one, lazyApp } from "./kit";
const app = lazyApp("sync");

const when = (t?: number) => (t ? moment(t) : w("never"));
/** The four states in words, here and on the indicators (SyncDot). */
const STATE: Record<SyncState, { icon: string; label: () => string }> = {
  device: { icon: "content-save-outline", label: () => w("Saved on this device") },
  uploaded: { icon: "cloud-check-outline", label: () => w("Uploaded") },
  waiting: { icon: "clock-outline", label: () => w("Waiting to sync") },
  conflicted: { icon: "alert-outline", label: () => w("Conflicted") },
};
export const folderBusy = "A file in your folder keeps changing. Nothing is lost, and sync tries again by itself.";
/** No route did a round and none failed: what to do about it. */
export const notSynced = () => (library.folderBusy ? folderBusy : library.syncConfig()?.relay === "google" ? "Not synced: sign in to Google again" : "Not synced: none of your devices or relays could be reached");
const HELD = "An edit from another device is held back because its clock is ahead of this one. Check the date and time on your devices.";
const said = (why: Why | undefined, msg?: string) => (why === "held" ? w(HELD) : msg ? w(msg) : "");

export const shown = (s: { state: SyncState; why?: Why }) => (s.why && !/^(offline|pause|held)$/.test(s.why) ? { icon: STATE.conflicted.icon, label: () => w("Sync has stopped") } : STATE[s.state]); // a failure that doesn't pass by itself has stopped sync: it isn't waiting
/** A state in words with how many: the questions to answer when conflicted (not the cells they hold), else the changes not yet sent. */
export function stateLabel(s: { state: SyncState; why?: Why; pending: number }, app?: string) {
  const n = s.state === "conflicted" ? byRecord(library.conflicts().filter((c) => !c.done && (!app || c.app === app))).length : s.pending;
  return `${shown(s).label()}${n ? ` · ${n}` : ""}`;
}
/**
 * Settings › Sync: where your data is (saved here, uploaded, waiting, conflicted) overall and per app, and what to do when sync stops:
 * last success, last error in plain words, whether the relay can be reached, how many changes are waiting. "Copy diagnostics" shares
 * only states and counts (syncStatus.ts report): no code, address, app name or data.
 */
provide("sync", "Where the data is overall and per app, last success and error, relay reachability and pending changes", () => {
  const { all, apps } = library.dataStates(), d = diag(), c = library.syncConfig(), on = !!c || !!library.folderAt();
  const about = !on ? w("Sync is off. Everything stays on this device.")
    : all.state === "waiting" ? said(all.why, d.err?.msg) || w("Waiting to sync")
    : all.state === "conflicted" ? w("{n} changes were made on two devices at once. Both versions are kept: you choose.", { n: byRecord(library.conflicts().filter((c) => !c.done)).length })
    : all.state === "uploaded" ? w("Everything here has been uploaded.") : w("Your changes are saved here and go at the next sync.");
  return {
    icon: shown(all).icon, headline: shown(all).label(), about,
    conflicts: one(all.conflicts > 0),
    lines: [
      { text: w("Last success: {when}", { when: when(d.ok) }) },
      { text: d.err ? w("Last error: {msg}", { msg: said(d.err.why, d.err.msg) }) : w("Last error: none") },
      { text: w("Pending changes: {n}", { n: waiting(on, all.pending) }) },
      { text: d.probe ? (d.probe.up ? w("Relay: reachable ({ms} ms)", { ms: d.probe.ms }) : w("Relay: can't be reached")) : w("Relay: not checked") },
      ...one(library.syncedVia(), { text: w("Route: {via}", { via: library.syncedVia() }) }),
    ],
    backup: [lastText(), leftOut()].filter((x, i, [last]) => x && (!i || !last!.includes(x))).map((text) => ({ text })),
    apps: installed().map((p) => { const s = apps[p.utopia.id]; return { id: p.utopia.id, name: nm(p), sub: `${shown(s).label()}${waiting(on, s.pending) ? ` · ${w("{n} waiting", { n: waiting(on, s.pending) })}` : ""}` }; }),
  };
});
ops("sync", {
  now: ["Sync now; says whether it worked", "", async () => { if (!library.syncConfig() && !library.folderAt()) return w("Sync is off"); try { return (await library.sync(true)) ? w("✓ Synced") : w(notSynced()); } catch (e) { return fail(e); } }, "string"],
  check: ["Check whether the relay can be reached", "", async () => { const r = await library.probe(); return r ? (r.up ? w("Relay: reachable ({ms} ms)", { ms: r.ms }) : w("Relay: can't be reached")) : w("Relay: not checked"); }, "string"],
  copy: ["Copy sync diagnostics: states and counts only, no code, address, app name or data", "", async () => {
    const { all } = library.dataStates();
    await copyText(report({ state: all.state, why: all.why, on: !!library.syncConfig() || !!library.folderAt(), route: library.syncedVia(), pending: all.pending, conflicts: all.conflicts, apps: library.ids().length, diag: diag(), build: BRAND.name }));
    return w("Diagnostics copied. They hold no data and no codes.");
  }, "string"],
});
export const sync = system("sync", app);
