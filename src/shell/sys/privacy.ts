import { toast } from "../../renderer/ui";
import { allowApp, appPrivacy, appsFor, connCalls, forgetCalls } from "../../utopia/connectors";
import { library } from "../../utopia/device";
import { relockMin, setRelockMin } from "../../utopia/applock";
import type { Permission } from "../../utopia/package";
import { NAME, perms, switchable, usedThisWeek } from "../../utopia/perms";
import { t } from "../strings";
import app from "../../../apps/system/privacy.utopia.json";
import type { Sys } from "./kit";

const host = (relay: string) => { try { return new URL(relay).host; } catch { return relay; } };
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
const MIN = [1, 5, 15, 60];
/** One switch per permission the app's device calls need (off: those calls are refused), and what it used this week. */
const permsOf = (id: string, name: string, list: string[] = []) => ({
  perms: switchable(list).map((p) => ({ id, p, on: !perms.isDenied(id, p), what: NAME[p as Permission] ?? p, label: `${name} can use ${NAME[p as Permission] ?? p}` })),
  used: one(usedThisWeek(id), { text: usedThisWeek(id) }),
});
let asking = ""; // the app whose stop-sharing or leave waits on yes

/** Settings › Privacy: how soon locked apps lock again; then per app, what it may use (revoke, or one switch per permission), what it read, the outside services it called, and who it shared with — each with a way to revoke. */
export const privacy: Sys = {
  app,
  reset: () => void (asking = ""),
  state: () => {
    const log = connCalls();
    return {
      relock: `${relockMin()} min`,
      empty: one(!library.all().length, {}),
      any: one(log.length, {}),
      list: library.all().map((a) => {
        const id = a.utopia.id, name = a.name, share = library.shareOf(id);
        const p = appPrivacy(id, perms.week(id), log, share ? { role: share.role, relay: share.relay, members: Object.keys(library.sharedBase(id).members ?? {}).length } : null);
        const s = p.share, owner = s?.role === "owner", calls = p.calls.slice(0, 8);
        return {
          id, name, icon: a.utopia.icon ?? "", color: a.utopia.color ?? "", sub: `${(a.utopia.permissions ?? []).join(" · ") || "no permissions"} · ${library.granted(id) ? "allowed" : "not allowed"}`, revoke: one(library.granted(id) && a.utopia.permissions?.length, { id, label: `Revoke ${name}'s permissions` }), ...permsOf(id, name, a.utopia.permissions),
          called: one(calls.length, { text: `Called ${p.accounts.join(", ")}` }), none: one(!calls.length, {}),
          calls: calls.map((c) => ({ title: `${c.account} · ${c.op}`, sub: `${c.ok ? "ok" : "failed"} · ${new Date(c.at).toLocaleString()}` })),
          stops: calls.length ? p.accounts.filter((key) => appsFor(key).includes(id)).map((key) => ({ id, key, label: `Stop ${name} using ${key}` })) : [],
          share: s ? [{ id, title: `Shared with ${s.members} ${s.members === 1 ? "person" : "people"}`, sub: `you are ${s.role} · via ${host(s.relay)}`, label: owner ? "Stop sharing" : "Leave" }] : [],
          ask: one(s && asking === id, { title: owner ? `Stop sharing ${name}?` : `Leave ${name}'s share?`, note: "Its data stays on this device.", yes: owner ? "Stop sharing" : "Leave", cancel: t("common.cancel") }),
        };
      }),
    };
  },
  ops: {
    relock: () => setRelockMin(MIN[(MIN.indexOf(relockMin()) + 1) % MIN.length]),
    allow: (a) => perms.allow(String(a.id), String(a.p), !!a.on),
    revoke: (a) => library.revoke(String(a.id)),
    stop: (a) => (allowApp(String(a.key), String(a.id), false), toast(`${library.get(String(a.id))?.name} can't use ${String(a.key)}`)),
    ask: (a) => void (asking = String(a.id)),
    cancel: () => void (asking = ""),
    leave: () => {
      const id = asking, name = library.get(id)?.name;
      asking = "";
      return library.leave(id).then(() => toast(`${name} isn't shared now`));
    },
    forget: (a) => (forgetCalls(String(a.id)), toast("Call log cleared")),
    forgetAll: () => (forgetCalls(), toast("Call logs cleared")),
  },
};
