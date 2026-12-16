import "./nav";
import * as Clipboard from "expo-clipboard";
import { toast } from "../../renderer/ui";
import { appPrivacy, connCalls, connCsv, forgetCalls } from "../../../packages/runtime/connectors";
import { library } from "../../../packages/device/device";
import { isGameApp } from "../../games/entry";
import { relockMin, setRelockMin } from "../../../packages/device/applock";
import { FLOWS } from "../../../packages/runtime/leaves";
import { clearEgress, egressByDay } from "../../../packages/net/fetch";
import { managed } from "../../../packages/runtime/policy";
import { auditCsv, perms, usedThisWeek } from "../../../packages/runtime/perms";
import app from "../../../apps/system/privacy.utopia.json";
import { exportBackup } from "../../../packages/sync/backup";
import { removeMany, tell } from "../undo";
import { ops, provide, system } from "../capabilities";

import { w, nm } from "../strings/localize";
import { one } from "./kit";
const MIN = [1, 5, 15, 60];

/**
 * Settings › Privacy: how soon locked apps lock again, then a read-only summary per app (what it may use, what it used, who it called,
 * who it shares with); each row opens that app's settings page, where every one of those is changed (ADR 0029).
 */
provide("privacy", "How soon locked apps lock again, what leaves the device, and a summary per app: permissions, use, calls, sharing", () => {
    const log = connCalls();
    return {
      relock: w("{n} min", { n: relockMin() }),
      managed: one(managed(), {}),
      leaves: FLOWS.map((f) => ({ title: `${w(f.feature)}: ${w(f.leaves)}`, sub: `${w(f.to)} · ${w(f.when)}` })),
      days: egressByDay().slice(0, 7).map((d) => ({ day: d.day, hosts: d.hosts.slice(0, 12).map((h) => ({ text: `${h.host} · ${h.n}${h.blocked ? ` · ${w("{n} blocked", { n: h.blocked })}` : ""}` })) })),
      noHosts: one(!egressByDay().length, {}), anyHosts: one(egressByDay().length, {}),
      empty: one(!library.all().length, {}),
      any: one(log.length, {}),
      list: library.all().filter((a) => !isGameApp(a.utopia.id)).map((a) => {
        const id = a.utopia.id, name = nm(a), share = library.shareOf(id);
        const p = appPrivacy(id, perms.week(id), log, null), calls = p.calls.slice(0, 8), n = Object.keys(library.sharedBase(id).members ?? {}).length;
        const detail = [usedThisWeek(id), calls.length ? w("Called {accounts}", { accounts: p.accounts.join(", ") }) : "", share ? w(n === 1 ? "Shared with 1 person" : "Shared with {n} people", { n }) : ""].filter(Boolean).join(" · ");
        return {
          id, name, icon: a.utopia.icon ?? "", color: a.utopia.color ?? "", openA11y: w("{name} settings", { name }),
          sub: [(a.utopia.permissions ?? []).map((x) => w(x)).join(" · ") || w("No special access"), !library.granted(id) && w("Waiting for your OK")].filter(Boolean).join(" · "), // plain words: an app you have not opened yet waits for your OK
          detail: one(detail, { text: detail }),
        };
      }),
    };
});
/** Sharing audit: one row per app shared live: who owns it, your role and how many people are in it. */
export const sharesCsv = () => ["app,role,people", ...Object.entries(library.shares()).map(([id, c]) => [id, c.role, Object.keys(library.sharedBase(id).members ?? {}).length].join(","))].join("\n");
ops("privacy", {
  copyShares: ["Copy the list of apps shared with other people as CSV", "", () => Clipboard.setStringAsync(sharesCsv()).then(() => toast(w("Copied")))],
  exportMine: ["Save everything on this device to a backup file", "", () => exportBackup()],
  deleteMine: ["Save a backup file first, then remove every app: they go to Removed apps for 30 days and Undo puts them back", "", async () => {
    await exportBackup(); // archive before anything goes
    const undo = removeMany(library.ids());
    toast(w("Everything removed. It is kept 30 days in Removed apps."), undo);
  }],
  relock: ["Step how soon locked apps lock again: 1, 5, 15 or 60 minutes", "", () => setRelockMin(MIN[(MIN.indexOf(relockMin()) + 1) % MIN.length])],
  copyEgress: ["Copy the log of calls to outside accounts as CSV", "", () => Clipboard.setStringAsync(connCsv()).then(() => toast(w("Copied")))],
  copyAudit: ["Copy the permission audit as CSV", "", () => Clipboard.setStringAsync(auditCsv()).then(() => toast(w("Copied")))],
  forgetAll: ["Clear every app's call log", "", () => (forgetCalls(), clearEgress(), toast(w("Call logs cleared")))],
});
export const privacy = system("privacy", app);
