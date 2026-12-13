import "./nav";
import * as Clipboard from "expo-clipboard";
import { toast } from "../../renderer/ui";
import { appPrivacy, connCalls, connCsv, forgetCalls } from "../../utopia/connectors";
import { library } from "../../utopia/device";
import { isGameApp } from "../../games/entry";
import { relockMin, setRelockMin } from "../../utopia/applock";
import { FLOWS } from "../../utopia/leaves";
import { managed } from "../../utopia/policy";
import { auditCsv, perms, usedThisWeek } from "../../utopia/perms";
import app from "../../../apps/system/privacy.utopia.json";
import { ops, provide, system } from "../capabilities";

import { w, nm } from "../strings/localize";
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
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
      empty: one(!library.all().length, {}),
      any: one(log.length, {}),
      list: library.all().filter((a) => !isGameApp(a.utopia.id)).map((a) => {
        const id = a.utopia.id, name = nm(a), share = library.shareOf(id), o = library.opensIn(id, 7);
        const p = appPrivacy(id, perms.week(id), log, null), calls = p.calls.slice(0, 8), n = Object.keys(library.sharedBase(id).members ?? {}).length;
        return {
          id, name, icon: a.utopia.icon ?? "", color: a.utopia.color ?? "", openA11y: w("{name} settings", { name }),
          sub: `${(a.utopia.permissions ?? []).map((x) => w(x)).join(" · ") || w("no permissions")} · ${library.granted(id) ? w("allowed") : w("not allowed")}`,
          used: one(usedThisWeek(id), { text: usedThisWeek(id) }),
          opens: one(o.opens, { text: o.opens === 1 ? w("Opened once this week") : w("Opened {n} times this week, on {d} days", { n: o.opens, d: o.days }) }),
          called: one(calls.length, { text: w("Called {accounts}", { accounts: p.accounts.join(", ") }) }), none: one(!calls.length, {}),
          share: one(share, { text: w(n === 1 ? "Shared with 1 person" : "Shared with {n} people", { n }) }),
        };
      }),
    };
});
ops("privacy", {
  relock: ["Step how soon locked apps lock again: 1, 5, 15 or 60 minutes", "", () => setRelockMin(MIN[(MIN.indexOf(relockMin()) + 1) % MIN.length])],
  copyEgress: ["Copy the log of calls to outside accounts as CSV", "", () => Clipboard.setStringAsync(connCsv()).then(() => toast(w("Copied")))],
  copyAudit: ["Copy the permission audit as CSV", "", () => Clipboard.setStringAsync(auditCsv()).then(() => toast(w("Copied")))],
  forgetAll: ["Clear every app's call log", "", () => (forgetCalls(), toast(w("Call logs cleared")))],
});
export const privacy = system("privacy", app);
