import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { BRAND } from "../../brand";
import { library } from "../../utopia/device";
import { report, diag, type SyncState, type Why } from "../../utopia/syncStatus";
import { locale } from "../strings";
import { nm, w } from "../strings/localize";
import app from "../../../apps/system/sync.utopia.json";
import type { Sys } from "./kit";

const one = (on: unknown, x: object = {}) => (on ? [x] : []);
const when = (t?: number) => (t ? new Date(t).toLocaleString(locale()) : w("never"));
/** The four states in words, here and on the indicators (SyncDot). */
export const STATE: Record<SyncState, { icon: string; label: () => string }> = {
  device: { icon: "save", label: () => w("Saved on this device") },
  uploaded: { icon: "cloud-done", label: () => w("Uploaded") },
  waiting: { icon: "schedule", label: () => w("Waiting to sync") },
  conflicted: { icon: "warning", label: () => w("Conflicted") },
};
const HELD = "An edit from another device is held back because its clock is ahead of this one. Check the date and time on your devices.";
const said = (why: Why | undefined, msg?: string) => (why === "held" ? w(HELD) : msg ? w(msg) : "");

/**
 * Settings › Sync: where your data is (saved here, uploaded, waiting, conflicted) overall and per app, and what to do when sync stops:
 * last success, last error in plain words, whether the relay can be reached, how many changes are waiting. "Copy diagnostics" shares
 * only states and counts (syncStatus.ts report): no code, address, app name or data.
 */
export const sync: Sys = {
  app,
  state: () => {
    const { all, apps } = library.dataStates(), d = diag(), c = library.syncConfig(), on = !!c || !!library.folderAt();
    const about = !on ? w("Sync is off. Everything stays on this device.")
      : all.state === "waiting" ? said(all.why, d.err?.msg) || w("Waiting to sync")
      : all.state === "conflicted" ? w("{n} changes were made on two devices at once. Both versions are kept: you choose.", { n: all.conflicts })
      : all.state === "uploaded" ? w("Everything here has been uploaded.") : w("Your changes are saved here and go at the next sync.");
    return {
      icon: STATE[all.state].icon, headline: STATE[all.state].label(), about,
      conflicts: one(all.conflicts > 0),
      lines: [
        { text: w("Last success: {when}", { when: when(d.ok) }) },
        { text: d.err ? w("Last error: {msg}", { msg: said(d.err.why, d.err.msg) }) : w("Last error: none") },
        { text: w("Pending changes: {n}", { n: all.pending }) },
        { text: d.probe ? (d.probe.up ? w("Relay: reachable ({ms} ms)", { ms: d.probe.ms }) : w("Relay: can't be reached")) : w("Relay: not checked") },
        ...one(library.syncedVia(), { text: w("Route: {via}", { via: library.syncedVia() }) }),
      ],
      apps: library.all().map((p) => { const s = apps[p.utopia.id]; return { id: p.utopia.id, name: nm(p), sub: `${STATE[s.state].label()}${s.pending ? ` · ${w("{n} waiting", { n: s.pending })}` : ""}` }; }),
    };
  },
  ops: {
    now: async () => { try { await library.sync(true); return w("✓ Synced"); } catch (e) { return `✗ ${(e as Error).message}`; } },
    check: async () => { const r = await library.probe(); return r ? (r.up ? w("Relay: reachable ({ms} ms)", { ms: r.ms }) : w("Relay: can't be reached")) : w("Relay: not checked"); },
    copy: async () => {
      const { all } = library.dataStates();
      await Clipboard.setStringAsync(report({ state: all.state, why: all.why, on: !!library.syncConfig() || !!library.folderAt(), route: library.syncedVia(), pending: all.pending, conflicts: all.conflicts, apps: library.ids().length, diag: diag(), build: BRAND.name }));
      return w("Diagnostics copied. They hold no data and no codes.");
    },
    conflicts: () => router.push("/conflicts" as never),
  },
};
