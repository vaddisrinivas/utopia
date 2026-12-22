// An app's settings page, /app/<id>/settings (ADR 0029): everything about one app in one place, for the route's app (`?id`). The screen is apps/system/appsettings.utopia.json;
// this is what it reads (its options, permissions, background runs, data, about) and the few ops it runs. It never changes a shell setting.
import { runHeadless } from "@utopia/runner/headless";
import { scheduleText, whileOpen } from "@utopia/runner/schedule";
import { sendFile } from "@utopia/sync/files";
import { toast } from "@utopia/core/ui";
import { isShut, unlock } from "@utopia/sync/applock";
import { hidden } from "@utopia/device/bundle";
import { optionValue, setOption, choices } from "@utopia/runtime/appsettings";
import { allowApp, appPrivacy, appsFor, connCalls, forgetCalls, myRelay } from "@utopia/runtime/connectors";
import { csvLists, csvName, exportCsv } from "@utopia/import/csvApp";
import { library } from "@utopia/device/device";
import { acceptAssistant, assistantAccepted, ownLayer, setOwnLayer } from "@utopia/ai/layers";
import { failuresOf, unhealthy } from "@utopia/net/log";
import { health } from "@utopia/device/health";
import { callable, linksOn, setLinks } from "@utopia/runtime/runlink";
import { links, nameOf, perms, switchable, usedThisWeek } from "@utopia/runtime/perms";
import { optionsOf, schedules } from "@utopia/runtime/package";
import { asked, publisher } from "../Consent";
import { ops, provide, system } from "../capabilities";
import { lang, t } from "../strings";
import { forget, localize, nm, translateApp, translations, w } from "../strings/localize";
import { tell } from "@utopia/util/changes";
import { one, tile, lazyApp } from "./kit";
import { STATE } from "./sync";
import "./collection";
import "./ways";
import { enabled, setEnabled, type Signal } from "@utopia/device/obs";
import "./people";
import "./shared";
const app = lazyApp("appsettings");

const OBS = { logs: "Keep logs for this app", crashes: "Keep crash reports for this app", traces: "Keep timings for this app" };
const time = (at: number) => new Date(at).toLocaleString();
const sw = (what: string, key: string, title: string, on: boolean, sub?: string) => ({ what, key, title, sub: sub ?? "", on });

provide("appsettings", "The route's app (`?id`) as one settings page: its own options, permissions and who may use it, background runs, data, about", (p = {}) => {
  const id = p.id ?? "", pkg = library.get(id);
  if (!pkg) return { missing: [{}], locked: [], page: [] };
  if (isShut(id)) return { missing: [], locked: [{ name: nm(pkg), ...tile(pkg) }], page: [] };
  const name = nm(pkg), mine = localize(pkg), u = pkg.utopia, ask = asked(pkg), granted = library.granted(id), week = perms.week(id);
  const calls = appPrivacy(id, week, connCalls(), null).calls.slice(0, 8), accounts = [...new Set(calls.map((x) => x.account))], used = usedThisWeek(id), opens = library.opensIn(id, 7);
  const fields = optionsOf(mine).map((f) => {
    const now = optionValue(mine, id, f), hint = [f.hint, f.type === "number" && f.min !== undefined && f.max !== undefined ? `${f.min}–${f.max}${f.unit ? ` ${f.unit}` : ""}` : f.unit].filter(Boolean).join(" · ");
    return { path: f.path, label: f.label, sub: hint, type: f.type === "switch" || f.type === "choice" ? f.type : "text", on: now === true, value: String(now ?? ""), choices: choices(f).map((o) => ({ ...o, path: f.path, variant: now === o.value ? "primary" : "default" })) };
  });
  const timed = schedules(pkg), st = library.dataState(id), open = library.conflicts().filter((x) => !x.done && x.app === id).length, by = publisher(pkg);
  const readers = library.all().filter((a) => a.utopia.id !== id && (u.shares ?? []).some((k) => (a.utopia.uses ?? []).includes(`${id}/${k}`)));
  return {
    missing: [], locked: [],
    page: [{
      id, name, description: pkg.description ? w(pkg.description) : "", ...tile(pkg),
      options: one(fields.length, { switchOpts: fields.filter((f) => f.type === "switch"), choiceOpts: fields.filter((f) => f.type === "choice"), textOpts: fields.filter((f) => f.type === "text") }), // the lists sit inside the one section's item: its children read them relative to it
      switches: [
        ...one(ask.length, sw("grant", "", granted ? w("Allowed to use everything it asks for") : w("Allow everything it asks for"), granted, ask.map((l) => `• ${l}`).join("\n") + (granted ? "" : `\n${w("It asks when you open it.")}`))),
        ...switchable(u.permissions ?? []).map((p) => sw("perm", p, w("{name} can use {p2}", { name, p2: nameOf(p) }), granted && !perms.isDenied(id, p), week[p] ? w("Used {n} times this week", { n: week[p] }) : "")),
        ...(u.uses ?? []).map((x) => { const [src, key] = x.split("/"); return sw("read", x, w("Reads {app} › {key}", { app: nm(library.get(src), src), key }), !links.isOff(id, x), w("another app's data")); }),
        ...one(u.assistant ? 1 : 0, sw("notes", "", w("{name} can add its own AI notes and skills", { name }), assistantAccepted(id), w("Fenced as data; it cannot change permissions or skip a tap"))),
        sw("flows", "", w("Workflows can use {name}", { name }), library.flows(id), w("Rules in Workflows may read its new items and add items to it")),
        ...one(callable([pkg]).length, sw("links", "", w("Links can run {name}'s actions", { name }), linksOn(id), w("A link may run its actions without opening it"))),
        ...(["logs", "crashes", "traces"] as const).map((k) => sw("obs", k, w(OBS[k]), enabled(id).includes(k), w("Kept on this device only; one tap shares a stripped report"))),
        ...accounts.map((key) => sw("acct", key, w("{name} can use {key}", { name, key }), appsFor(key).includes(id), w("An outside account it called this week"))),
      ],
      assistant: [{ prompt: ownLayer(id).prompt ?? "", skills: (ownLayer(id).skills ?? []).map((k) => ({ text: `${k.name}: ${k.description}`, name: k.name })) }],
      readers: readers.map((a) => ({ to: `/app/${a.utopia.id}/settings`, title: w("{name} may read this app's data", { name: nm(a) }), sub: w("Change it in {name}'s settings", { name: nm(a) }) })),
      calls: calls.map((x) => ({ title: `${x.account} · ${x.op}`, sub: `${x.ok ? "ok" : "failed"} · ${time(x.at)}` })),
      clearCalls: one(calls.length, {}),
      week: one(used || opens.opens, { title: w("This week"), sub: [used, opens.opens ? w("Opened {n} times on {d} days", { n: opens.opens, d: opens.days }) : ""].filter(Boolean).join(" · ") }),
      bg: one(timed.length || (u.permissions ?? []).includes("notify"), { runs: [...timed.map((s) => ({ text: scheduleText(s) })), ...one(timed.length, { text: whileOpen() })], reminders: one((u.permissions ?? []).includes("notify"), {}) }),
      sync: `${STATE[st.state].label()}${st.pending ? ` · ${st.pending}` : ""}${st.state === "device" ? ` · ${w("Sync is a setting for your whole library: Settings → Sync")}` : ""}`,
      conflicts: one(open, { title: w("Conflicts ({n})", { n: open }), to: `/conflicts?app=${id}` }),
      exports: csvLists(pkg, library.data(id)).map((l) => ({ list: l, label: `${w("Export a list as CSV")}: ${l}`, importLabel: `${w("Import CSV")}: ${l}` })),
      publisher: by.text, verified: by.ok ? "verified-user" : "gpp-maybe",
      translate: one(lang() !== "en", {}), original: one(Object.keys(translations(id)).length, {}),
      remix: one(!hidden("create"), { to: `/create?base=${id}` }),
      repair: one(unhealthy(id), { to: `/create?base=${id}&fix=${encodeURIComponent([...new Set(failuresOf(id).map((e) => e.msg))].join("\n"))}` }),
      health: (h => h.n ? [{ text: w("{n} failures in the last day", { n: h.n }) }, ...h.causes.map((text) => ({ text }))] : [])(health(id)),
      about: [["Why: {text}", u.about?.purpose], ["Done when: {text}", u.about?.doneWhen], ["Not for: {text}", u.about?.nonGoals?.join("; ")], ["It assumes: {text}", u.about?.assumptions?.join("; ")]].flatMap(([s, text]) => (text ? [{ text: w(s as string, { text }) }] : [])),
    }],
  };
});
const idOf = (p?: Record<string, string>) => p?.id ?? "";
ops("appsettings", {
  toggle: ["Switch one thing for the route's app: what is grant, perm, read, flows, links or acct (an outside account), `key` says which", "what:string key?:string on:boolean", (a, p) => {
    const id = idOf(p), key = String(a.key ?? ""), on = !!a.on;
    ({ grant: () => (on ? library.grant(id) : library.revoke(id)), perm: () => perms.allow(id, key, on), read: () => links.set(id, key, on), flows: () => library.setFlows(id, on), notes: () => acceptAssistant(id, on), links: () => setLinks(id, on), acct: () => allowApp(key, id, on), obs: () => setEnabled(id, key as Signal, on) } as Record<string, () => unknown>)[String(a.what)]?.();
  }],
  option: ["Set one of the app's own options (a switch, a choice or a typed value)", "path:string v:any", (a, p) => {
    const id = idOf(p), mine = localize(library.get(id)!), f = optionsOf(mine).find((x) => x.path === a.path);
    if (!f) return;
    if (!setOption(mine, id, f, a.v)) throw new Error(w("That isn't a value this option takes."));
    tell();
    if (f.run) void runHeadless(id, f.run).then((r) => r.ok || toast(r.text));
  }],
  notes: ["Save the route's app's own notes for the assistant (its utopia.assistant prompt, up to 4000 characters; empty removes it)", "prompt?:string", (a, p) => { const id = idOf(p); setOwnLayer(id, { ...ownLayer(id), prompt: String(a.prompt ?? "") }); tell(); }],
  skillAdd: ["Add or replace one skill in the route's app's own AI notes: a kebab-case name, a one-line description and the guide text", "name:string description?:string body:string", (a, p) => {
    const id = idOf(p), name = String(a.name ?? "").trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(w("A skill name is lower-case words joined by dashes."));
    setOwnLayer(id, { ...ownLayer(id), skills: [...(ownLayer(id).skills ?? []).filter((k) => k.name !== name), { name, description: String(a.description ?? ""), body: String(a.body ?? "") }] });
    tell();
  }],
  skillDrop: ["Remove one skill from the route's app's own AI notes by name", "name:string", (a, p) => { const id = idOf(p); setOwnLayer(id, { ...ownLayer(id), skills: (ownLayer(id).skills ?? []).filter((k) => k.name !== a.name) }); tell(); }],
  clearCalls: ["Clear the route's app's call log", "", (_a, p) => (forgetCalls(idOf(p)), tell())],
  unlock: ["Unlock the route's app, which is locked", "", async (_a, p) => { if (!(await unlock(idOf(p), library.get(idOf(p))?.name ?? ""))) throw new Error(w("It didn't open: try again.")); }],
  translate: ["Translate the route's app into Utopia's language with your AI", "", async (_a, p) => {
    const pkg = library.get(idOf(p))!, ai = library.ai(), name = nm(pkg);
    if (!ai) return toast(t("translate.noAI"));
    toast(t("translate.busy", { app: name }));
    try { toast(t("translate.done", { app: name, n: await translateApp(ai, pkg) })); tell(); } catch (e) { toast(t("translate.failed", { app: name, msg: (e as Error).message })); }
  }],
  original: ["Show the route's app in its original language again", "", (_a, p) => (forget(idOf(p)), tell())],
});
ops("library", {
  export: ["Export one of an app's lists as a CSV file", "id:string list:string", async (a) => {
    const pkg = library.get(String(a.id))!;
    await sendFile(csvName(pkg, String(a.list)), exportCsv(pkg, library.data(pkg.utopia.id), String(a.list)), "text/csv");
    toast(w("Exported {l}", { l: String(a.list) }));
  }],
});
export const appsettings = system("appsettings", app, () => ({ relay: myRelay() })); // the relay field starts on yours
