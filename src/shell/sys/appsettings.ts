// An app's settings page, /app/<id>/settings (ADR 0029): everything about one app in one place, for the route's app (`?id`). The screen is apps/system/appsettings.utopia.json;
// this is what it reads (its options, permissions, background runs, data, about) and the few ops it runs. It never changes a shell setting.
import { stayedBehind } from "@utopia/device/shipped";
import { real } from "@utopia/runtime/demoData";
import { isIOS } from "@utopia/util/platform";
import type { JsonObject } from "@utopia/a2ui";
import { byRecord } from "@utopia/sync/conflicts";
import { runHeadless } from "@utopia/runner/headless";
import { scheduleText, whileOpen } from "@utopia/runner/schedule";
import { sendFile } from "@utopia/sync/files";
import { kept } from "@utopia/device/mediaStore";
import { toast } from "@utopia/core/ui";
import { hasLocked, showData } from "@utopia/runtime/shut";
import { shownFor } from "@utopia/native/deviceModule";
import { isLocked, isShut, unlock } from "@utopia/sync/applock";
import { osSearchAvailable, phoneFind } from "@utopia/sync/osSearch";
import { isGameApp } from "@utopia/spec/gameEntry";
import { hidden } from "@utopia/device/bundle";
import { optionValue, choices } from "@utopia/runtime/appsettings";
import { setOptionAsked, unlockFirst } from "@utopia/device/ownLock";
import { allowApp, appPrivacy, appsFor, connCalls, forgetCalls, myRelay } from "@utopia/runtime/connectors";
import { csvLists, csvName, exportCsv, exportLoss } from "@utopia/import/csvApp";
import { library } from "@utopia/device/device";
import { addSkill, acceptAssistant, assistantAccepted, ownLayer, setOwnLayer } from "@utopia/ai/layers";
import { failuresOf, unhealthy } from "@utopia/net/log";
import { health } from "@utopia/device/health";
import { callable, linksOn, setLinks } from "@utopia/runtime/runlink";
import { links, nameOf, perms, switchable, usedThisWeek } from "@utopia/runtime/perms";
import { permsAsked, optionsOf, schedules, type UtopiaPackage } from "@utopia/runtime/package";
import { asked, publisher } from "../Consent";
import { ops, provide, system } from "../capabilities";
import { lang, locale, t } from "../strings";
import { forget, localize, nm, translateApp, translations, w } from "../strings/localize";
import { tell } from "@utopia/util/changes";
import { one, tile, lazyApp } from "./kit";
import { stateLabel } from "./sync";
import "./collection";
import "./ways";
import { enabled, report, setEnabled, type Signal } from "@utopia/device/obs";
import "./people";
import "./shared";
const app = lazyApp("appsettings");

const OBS = { logs: "Keep logs for this app", crashes: "Keep crash reports for this app", traces: "Keep timings for this app" };
const time = (at: number) => new Date(at).toLocaleString(locale());
const sw = (what: string, key: string, title: string, on: boolean, sub?: string) => ({ what, key, title, sub: sub ?? "", on });

/** Under "Update": a copy the person changed is left as it is, and says so. */
const updateNote = (id: string) => (stayedBehind(id) ? w("A newer version is available. Your copy differs from the one Utopia shipped, so it was not updated. Updating in Discover keeps your data, and your copy stays in History.") : w("New versions arrive from Discover; one that asks for more waits for you"));
provide("appsettings", "The route's app (`?id`) as one settings page: its own options, permissions and who may use it, background runs, data, about", (p = {}) => {
  const id = p.id ?? "", pkg = library.get(id);
  if (!pkg) return { missing: [{}], locked: [], page: [] };
  if (isShut(id)) return { missing: [], locked: [{ name: nm(pkg), ...tile(pkg) }], page: [] };
  const name = nm(pkg), mine = localize(pkg), u = pkg.utopia, ask = asked(pkg), granted = library.granted(id), open_ = library.openAsks(id), all = library.allowedWhole(id), week = perms.week(id);
  const calls = appPrivacy(id, week, connCalls(), null).calls.slice(0, 8), accounts = [...new Set(calls.map((x) => x.account))], used = usedThisWeek(id), opens = library.opensIn(id, 7);
  const fields = optionsOf(mine).map((f) => {
    const now = optionValue(mine, id, f), hint = [f.hint, f.type === "number" && f.min !== undefined && f.max !== undefined ? `${f.min}–${f.max}${f.unit ? ` ${f.unit}` : ""}` : f.unit].filter(Boolean).join(" · ");
    return { path: f.path, label: f.label, sub: hint, type: f.type === "switch" || f.type === "choice" ? f.type : "text", on: now === true, value: String(now ?? ""), choices: choices(f).map((o) => ({ ...o, path: f.path, variant: now === o.value ? "primary" : "default" })) };
  });
  const timed = schedules(pkg), st = library.dataState(id), open = byRecord(library.conflicts().filter((x) => !x.done && x.app === id)).length, by = publisher(pkg);
  const readers = library.all().filter((a) => a.utopia.id !== id && (u.shares ?? []).some((k) => (a.utopia.uses ?? []).includes(`${id}/${k}`)));
  return {
    missing: [], locked: [],
    page: [{
      id, name, description: pkg.description ? w(pkg.description) : "", ...tile(pkg),
      options: one(fields.length, { switchOpts: fields.filter((f) => f.type === "switch"), choiceOpts: fields.filter((f) => f.type === "choice"), textOpts: fields.filter((f) => f.type === "text") }), // the lists sit inside the one section's item: its children read them relative to it
      switches: [
        ...one(ask.length, sw("grant", "", all ? w("Allowed to use everything it asks for") : w("Allow everything it asks for"), all, ask.map((l) => `• ${l}`).join("\n") + (granted ? "" : `\n${w("It asks when you open it.")}`))),
        ...switchable(permsAsked(u)).map((p) => sw("perm", p, w("{name} can use {p2}", { name, p2: nameOf(p) }), granted && !open_.includes(`permissions:${p}`) && !perms.isDenied(id, p), week[p] ? w("Used {n} times this week", { n: week[p] }) : "")),
        ...(u.uses ?? []).map((x) => { const [src, key] = x.split("/"); return sw("read", x, key ? w("Reads {app} › {key}", { app: nm(library.get(src), src), key }) : w("{name} can use {p2}", { name, p2: x }), !open_.includes(`uses:${x}`) && !links.isOff(id, x), key ? w("another app's data") : ""); }), // no key: an offline tool, not an app
        ...open_.filter((x) => !hasSwitch(x)).map((x) => sw("open", x, asked(pkg, library.addedAsks(id, [x])).join(" · "), false)), // new with an update, off until switched on here or asked at its first use
        ...one(u.assistant ? 1 : 0, sw("notes", "", w("{name} can add its own AI notes and skills", { name }), assistantAccepted(id), w("Fenced as data; it cannot change permissions or skip a tap"))),
        sw("flows", "", w("Workflows can use {name}", { name }), library.flows(id), w("Rules in Workflows may read its new items and add items to it")),
        ...one((isIOS() || osSearchAvailable()) && !shownFor(id) && !isGameApp(id), sw("find", "", w("Find {name}'s items in this device's search"), phoneFind().on.includes(id), w("Titles become visible in the system's search to anyone using the unlocked device, with one detail each. Turning this off takes them out."))),
        ...one(callable([pkg]).length, sw("links", "", w("Links can run {name}'s actions", { name }), linksOn(id), w("A link may run its actions without opening it"))),
        ...(["logs", "crashes", "traces"] as const).map((k) => sw("obs", k, w(OBS[k]), enabled(id).includes(k), w("Kept on this device only; one tap shares a stripped report"))),
        ...accounts.map((key) => sw("acct", key, w("{name} can use {key}", { name, key }), appsFor(key).includes(id), w("An outside account it called this week"))),
      ],
      assistant: [{ prompt: ownLayer(id).prompt ?? "", skills: (ownLayer(id).skills ?? []).map((k) => ({ text: `${k.name}: ${k.description}`, name: k.name })) }],
      readers: readers.map((a) => ({ to: `/app/${a.utopia.id}/settings`, title: w("{name} may read this app's data", { name: nm(a) }), sub: w("Change it in {name}'s settings", { name: nm(a) }) })),
      calls: calls.map((x) => ({ title: `${x.account} · ${x.op}`, sub: `${x.ok ? "ok" : "failed"} · ${time(x.at)}` })),
      clearCalls: one(calls.length, {}),
      week: one(used || opens.opens, { title: w("This week"), sub: [used, opens.opens ? w(["Opened {n} times on {d} days", "Opened {n} times on 1 day"][Number(opens.days === 1)], { n: opens.opens, d: opens.days }) : ""].filter(Boolean).join(" · ") }),
      bg: one(timed.length || (u.permissions ?? []).includes("notify"), { runs: [...timed.map((s) => ({ text: runText(s, open_) })), ...one(timed.length, { text: whileOpen() })], reminders: one((u.permissions ?? []).includes("notify"), {}) }),
      sync: `${stateLabel(st, id)}${st.state === "device" ? ` · ${w("Sync is a setting for your whole library: Settings → Sync")}` : ""}`,
      conflicts: one(open, { title: w("Conflicts ({n})", { n: open }), to: `/conflicts?app=${id}` }),
      report: one(enabled(id).length, {}),
      zip: one(csvLists(pkg, library.data(id)).length),
      exports: csvLists(pkg, library.data(id)).map((l) => ({ list: l, label: `${w("Export a list as CSV")}: ${l}`, importLabel: `${w("Import CSV")}: ${l}` })),
      update: updateNote(id),
      publisher: by.text, verified: by.ok ? "verified-user" : "gpp-maybe",
      translate: one(lang() !== "en", {}), original: one(Object.keys(translations(id)).length, {}),
      remix: one(!hidden("create"), { to: `/create?base=${id}` }),
      repair: one(unhealthy(id), { to: `/create?base=${id}&fix=${encodeURIComponent([...new Set(failuresOf(id).map((e) => e.msg))].join("\n"))}` }),
      health: (h => h.n ? [{ text: w("{n} failures in the last day", { n: h.n }) }, ...h.causes.map((text) => ({ text }))] : [])(health(id)),
      about: [["Why: {text}", u.about?.purpose], ["Done when: {text}", u.about?.doneWhen], ["Not for: {text}", u.about?.nonGoals?.join("; ")], ["It assumes: {text}", u.about?.assumptions?.join("; ")]].flatMap(([s, text]) => (text ? [{ text: w(s as string, { text }) }] : [])),
    }],
  };
});
/** A run on its own, and that it waits for the yes. */
const runText = (s: Parameters<typeof scheduleText>[0], open: string[]) => scheduleText(s) + (open.includes(`schedule:${JSON.stringify(s)}`) ? ` · ${w("Waiting for your OK")}` : "");
/** Open things that already have a row of their own above. */
const hasSwitch = (t: string) => t.startsWith("uses:") || (t.startsWith("permissions:") && switchable([t.slice(12)]).length > 0);
const idOf = (p?: Record<string, string>) => p?.id ?? "";
ops("appsettings", {
  toggle: ["Switch one thing for the route's app: what is grant, perm, read, open (new with an update), flows, find (the system search), links or acct (an outside account), `key` says which", "what:string key?:string on:boolean", (a, p) => {
    const id = idOf(p), key = String(a.key ?? ""), on = !!a.on;
    ({ grant: () => (on ? library.grant(id) : library.revoke(id)), perm: () => (perms.allow(id, key, on), on && library.allowOne(id, `permissions:${key}`)), read: () => (links.set(id, key, on), on && library.allowOne(id, `uses:${key}`)), open: () => on && library.allowOne(id, key), flows: () => library.setFlows(id, on), find: () => import("@utopia/native/phoneSearch").then((m) => m.setPhoneFind(id, on)).then(tell), notes: () => acceptAssistant(id, on), links: () => setLinks(id, on), acct: () => allowApp(key, id, on), obs: () => setEnabled(id, key as Signal, on) } as Record<string, () => unknown>)[String(a.what)]?.();
  }],
  option: ["Set one of the app's own options (a switch, a choice or a typed value)", "path:string v:any", async (a, p) => {
    const id = idOf(p), mine = localize(library.get(id)!), f = optionsOf(mine).find((x) => x.path === a.path);
    if (!f) return;
    if (!(await setOptionAsked(mine, id, f, a.v))) throw new Error(w("That isn't a value this option takes."));
    tell();
    if (f.run) void runHeadless(id, f.run).then((r) => r.ok || toast(r.text));
  }],
  notes: ["Save the route's app's own notes for the assistant (its utopia.assistant prompt, up to 4000 characters; empty removes it)", "prompt?:string", (a, p) => { const id = idOf(p); setOwnLayer(id, { ...ownLayer(id), prompt: String(a.prompt ?? "") }); tell(); }],
  skillAdd: ["Add or replace one skill in the route's app's own AI notes: a kebab-case name, a one-line description and the guide text", "name:string description?:string body:string", (a, p) => {
    const id = idOf(p), name = String(a.name ?? "").trim();
    setOwnLayer(id, { ...ownLayer(id), skills: addSkill(ownLayer(id).skills, { name, description: String(a.description ?? ""), body: String(a.body ?? "") }) });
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
  report: ["Share the route's app's report: its kept logs, crashes and traces, stripped of values", "", async (_a, p) => { const id = idOf(p); await sendFile(`${id}-report.txt`, report(id), "text/plain"); }],
});
/** Said when entries locked one by one stay here. */
const heldBack = (id: string, all: JsonObject | undefined) => (hasLocked(id, all) ? [w("locked entries")] : []);
/** One sentence naming what the exported list's file does not hold; nothing when it holds it all. */
const notInFile = (pkg: UtopiaPackage, all: JsonObject | undefined, data: JsonObject | undefined, list: string) => {
  const l = exportLoss(pkg, data, list), title = (k: string) => k.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  const what = [...heldBack(pkg.utopia.id, { [list]: all?.[list] ?? null }), ...(l.pictures ? [w("pictures")] : []), ...(l.files ? [w("files")] : []), ...l.lists.map((k) => w("the list {name}", { name: title(k) })), ...l.fields.map((name) => w("the field {name}", { name }))];
  return what.length ? `. ${w("Not in this file: {what}.", { what: what.join(", ") })}` : "";
};
ops("library", {
  exportZip: ["Export everything an app keeps as one ZIP: pages as Markdown, lists as CSV, with their pictures and files", "id:string", async (a) => {
    const pkg = library.get(String(a.id))!, id = pkg.utopia.id;
    const { bytes, left, held } = await unlockFirst(id, async () => { const all = real(pkg, library.data(id)), d = showData(id, "sent", all) ?? {}; return { ...(await (await import("./zipOut")).zipOut(pkg, d, (n) => kept.get(n))), held: heldBack(id, all) }; });
    const pics = left.filter((n) => /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(n)), what = [...held, ...(pics.length ? [w("pictures")] : []), ...(left.some((n) => n.includes(".") && !pics.includes(n)) ? [w("files")] : []), ...(left.includes("sketch") ? [w("drawings")] : [])];
    if (await sendFile(`${id}.zip`, bytes, "application/zip")) toast(w("Exported {l}", { l: nm(pkg) }) + (what.length ? `. ${w("Not in this file: {what}.", { what: what.join(", ") })}` : ""));
  }],
  export: ["Export one of an app's lists as a CSV file", "id:string list:string", async (a) => {
    const pkg = library.get(String(a.id))!, list = String(a.list);
    let left = "";
    const text = await unlockFirst(pkg.utopia.id, () => { const all = real(pkg, library.data(pkg.utopia.id)), d = showData(pkg.utopia.id, "sent", all); left = notInFile(pkg, all, d, list); return exportCsv(pkg, d, list); });
    if (await sendFile(csvName(pkg, list), text, "text/csv")) toast(w("Exported {l}", { l: list }) + left);
  }],
});
export const appsettings = system("appsettings", app, () => ({ relay: myRelay() })); // the relay field starts on yours
