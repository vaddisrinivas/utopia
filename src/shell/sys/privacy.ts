import * as Clipboard from "expo-clipboard";
import { toast } from "../../renderer/ui";
import { allowApp, appPrivacy, appsFor, connCalls, connCsv, forgetCalls } from "../../utopia/connectors";
import { library } from "../../utopia/device";
import { relockMin, setRelockMin } from "../../utopia/applock";
import type { Permission } from "../../utopia/package";
import { FLOWS } from "../../utopia/leaves";
import { managed } from "../../utopia/policy";
import { auditCsv, nameOf, perms, switchable, usedThisWeek } from "../../utopia/perms";
import { t } from "../strings";
import app from "../../../apps/system/privacy.utopia.json";
import type { Sys } from "./kit";

import { w, nm } from "../strings/localize";
import { why } from "../../utopia/why";
import { locale } from "../strings";
const host = (relay: string) => { try { return new URL(relay).host; } catch { return relay; } };
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
const MIN = [1, 5, 15, 60];
/** One switch per permission the app's device calls need (off: those calls are refused), and what it used this week. */
const permsOf = (id: string, name: string, list: string[] = []) => ({
  perms: switchable(list).map((p) => ({ id, p, on: !perms.isDenied(id, p), what: nameOf(p), label: w("{name} can use {p2}", { name, p2: nameOf(p) }) })),
  used: one(usedThisWeek(id), { text: usedThisWeek(id) }),
  opens: ((o) => one(o.opens, { text: o.opens === 1 ? w("Opened once this week") : w("Opened {n} times this week, on {d} days", { n: o.opens, d: o.days }) }))(library.opensIn(id, 7)),
});
let asking = ""; // the app whose stop-sharing or leave waits on yes

/** Settings › Privacy: how soon locked apps lock again; then per app, what it may use (revoke, or one switch per permission), what it read, the outside services it called, and who it shared with — each with a way to revoke. */
export const privacy: Sys = {
  app,
  reset: () => void (asking = ""),
  state: () => {
    const log = connCalls();
    return {
      relock: w("{n} min", { n: relockMin() }),
      managed: one(managed(), {}),
      leaves: FLOWS.map((f) => ({ title: `${w(f.feature)}: ${w(f.leaves)}`, sub: `${w(f.to)} · ${w(f.when)}` })),
      empty: one(!library.all().length, {}),
      any: one(log.length, {}),
      list: library.all().map((a) => {
        const id = a.utopia.id, name = nm(a), share = library.shareOf(id);
        const p = appPrivacy(id, perms.week(id), log, share ? { role: share.role, relay: share.relay, members: Object.keys(library.sharedBase(id).members ?? {}).length } : null);
        const s = p.share, owner = s?.role === "owner", calls = p.calls.slice(0, 8);
        return {
          id, name, icon: a.utopia.icon ?? "", color: a.utopia.color ?? "", sub: `${(a.utopia.permissions ?? []).map((p) => w(p)).join(" · ") || w("no permissions")} · ${library.granted(id) ? w("allowed") : w("not allowed")}`, revoke: one(library.granted(id) && a.utopia.permissions?.length, { id, label: w("Revoke {name}'s permissions", { name }) }), ...permsOf(id, name, a.utopia.permissions),
          called: one(calls.length, { text: w("Called {accounts}", { accounts: p.accounts.join(", ") }) }), none: one(!calls.length, {}),
          calls: calls.map((c) => ({ title: `${c.account} · ${c.op}`, sub: `${c.ok ? "ok" : "failed"} · ${new Date(c.at).toLocaleString(locale())}` })),
          stops: calls.length ? p.accounts.filter((key) => appsFor(key).includes(id)).map((key) => ({ id, key, label: w("Stop {name} using {key}", { name, key }) })) : [],
          share: s ? [{ id, title: w(s.members === 1 ? "Shared with 1 person" : "Shared with {n} people", { n: s.members }), sub: w("you are {role} · via {p2}", { role: w(s.role), p2: host(s.relay) }), label: owner ? w("Stop sharing") : w("Leave") }] : [],
          ask: one(s && asking === id, { title: owner ? w("Stop sharing {name}?", { name }) : w("Leave {name}'s share?", { name }), note: w("Its data stays on this device."), yes: owner ? w("Stop sharing") : w("Leave"), cancel: t("common.cancel") }),
        };
      }),
    };
  },
  ops: {
    relock: () => setRelockMin(MIN[(MIN.indexOf(relockMin()) + 1) % MIN.length]),
    allow: (a) => perms.allow(String(a.id), String(a.p), !!a.on),
    revoke: (a) => library.revoke(String(a.id)),
    stop: (a) => (allowApp(String(a.key), String(a.id), false), toast(w("{name} can't use {p2}", { name: nm(library.get(String(a.id))), p2: String(a.key) }))),
    ask: (a) => void (asking = String(a.id)),
    cancel: () => void (asking = ""),
    leave: () => {
      const id = asking, name = nm(library.get(id));
      asking = "";
      return library.leave(id).then(() => toast(w("{name} isn't shared now", { name })));
    },
    forget: (a) => (forgetCalls(String(a.id)), toast(w("Call log cleared"))),
    copyEgress: () => Clipboard.setStringAsync(connCsv()).then(() => toast(w("Copied"))),
    copyAudit: () => Clipboard.setStringAsync(auditCsv()).then(() => toast(w("Copied"))),
    forgetAll: () => (forgetCalls(), toast(w("Call logs cleared"))),
  },
};
