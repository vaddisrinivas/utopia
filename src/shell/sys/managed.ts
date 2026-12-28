import providers from "@utopia/ai/providers.json";
import { library } from "@utopia/device/device";
import { installed } from "@utopia/device/home";
import "@utopia/device/deskHere";
import { noHeir } from "@utopia/device/managedRounds";
import { desk, type Desk, type Managed, type Ordered } from "@utopia/device/deviceDesk";
import { deviceLog, type LogEntry } from "@utopia/device/deviceLog";
import { ownHistory } from "@utopia/device/orderRounds";
import { isMe, NOT_HERE, prove } from "@utopia/device/proof";
import ruleSets from "@utopia/device/ruleSets.json";
import * as shared from "@utopia/device/workspaceShare";
import { goOn, managers, mayGoOn } from "@utopia/net/manage";
import { appsOf, limitsProblem, type Limits } from "@utopia/net/rules";
import { nameOf } from "@utopia/runtime/perms";
import { info } from "@utopia/sync/devicesync";
import { UserError } from "@utopia/util/say";
import { isOn, need } from "@utopia/util/switches";
import { ops, provide } from "../capabilities";
import { ago, locale } from "../strings";
import { nm, w } from "../strings/localize";
import { apart, fail, one } from "./kit";

/** Settings › Devices, the managed half (ADR 0172): who manages this device and what they limit; for an owner the devices, groups, orders and history. The orders go through the desk (deviceDesk.ts). */
const s = (v: unknown) => String(v ?? "").trim(), OFF = ["camera", "microphone", "contacts", "location", "calendar", "files"];
type Draft = { ws: string; id: string; name: string; limits: Limits };
/** What this visit has open: a device, the order being asked about and how far (1: what it does, 2: really), a group being edited. */
type Asked = "lock" | "erase" | "remove";
let at: { ws: string; id: string } | null = null, ask: { what: Asked; step: 1 | 2 } | null = null, draft: Draft | null = null, qr = "", stuck = "", turned = false;
const d = (): Desk => { const x = desk(); if (!x) throw new UserError("This device doesn't manage any others."); return x; };
const appName = (id: string) => { const a = library.get(id); return a ? nm(a) : id; };

const FLAGS = { publish: () => w("Lists may be put on public pages."), look: () => w("The look is fixed."), quiet: () => w("Notifications are quiet."), plain: () => w("Home shows only the apps.") };
/** Limits as sentences, for the person they apply to. */
export const limitWords = (l: Limits): string[] => [
  l.scope === "all" ? w("They apply to the whole of Utopia on this device, your Personal apps too.") : w("They apply only to this workspace's apps, never to your Personal ones."),
  l.one ? w("Only {app} opens.", { app: appName(l.one) }) : "",
  l.apps ? w("Only these apps open: {apps}", { apps: l.apps.map(appName).join(", ") || w("none yet") }) : "",
  ...(l.deny ?? []).map((p) => w("Off: {name}", { name: nameOf(p) })),
  l.ai ? (l.ai.length ? w("AI only from: {list}", { list: l.ai.join(", ") }) : w("Off: {name}", { name: nameOf("ai") })) : "",
  l.hosts ? (l.hosts.length ? w("Web addresses only: {list}", { list: l.hosts.join(", ") }) : w("Off: {name}", { name: nameOf("web") })) : "",
  l.sources ? (l.sources.length ? w("New apps only from: {list}", { list: l.sources.join(", ") }) : w("Off: {name}", { name: w("new apps") })) : "",
  ...(Object.keys(FLAGS) as (keyof typeof FLAGS)[]).map((k) => (l[k] ? FLAGS[k]() : "")),
].filter(Boolean);
const rows = (l: Limits) => limitWords(l).map((text) => ({ text }));

const PROBLEM = { sync: () => w("Problem: sync doesn't work"), backup: () => w("Problem: no good backup lately"), rules: () => w("Problem: its rules are damaged") };
const UPDATE = () => w("Update Utopia on this device first.");
const list = (l: string[] = []) => l.map((x) => w(x)).join(", ");
const onDay = (days = 0) => new Date(Date.now() + days * 864e5).toLocaleDateString(locale(), { day: "numeric", month: "long" });
/** What the device itself said about its order; "" until it did. Never more than it said: "Erased" only after it read every place back. */
const SAYS: Record<string, (o: Ordered) => string> = {
  "": () => w("Waiting for the device"), locked: () => w("Locked"), opened: () => "", erased: (o) => (o.searchUnconfirmed ? w("Its data is erased. Whether Utopia's search entries are gone isn't confirmed.") : w("Erased on this device")), erasing: () => w("Erasing"), kept: () => w("Not erased: someone there said no."),
  waits: (o) => w("Locked. Will be erased from {day} on.", { day: onDay(o.days) }), confirm: () => w("Locked, waiting for your confirmation: it knows an order you hadn't seen. Erase it again to confirm."),
  stays: (o) => (o.why === "only" ? w("Locked, not erased: it may hold the only complete copy.") : w("Locked, not erased: it has no screen lock, so nobody there could say no.")),
  left: (o) => w("Not erased completely. Still there: {list}", { list: list(o.left) }),
};
const state = (m: Managed) => {
  if (m.old) return UPDATE();
  if (m.joining) return w("Waiting for a yes on the device");
  const o = m.order, said = o ? (SAYS[o.did ?? (o.done ? ({ lock: "locked", unlock: "opened", erase: "erased" } as const)[o.what] : "")] ?? SAYS[""]!)(o) : "";
  return m.gone && !o?.did ? w("Removed. Erase: waiting for the device") : said;
};
/** What became of the changes an erased device hadn't sent. */
const fate = (o?: Ordered) => [
  o?.sealed ? w("{n} changes it hadn't sent came sealed: take them under Changes held back.", { n: o.sealed }) : "", o?.lost ? w("{n} changes it hadn't sent are gone.", { n: o.lost }) : "", o?.files ? w("{n} files that were only there are gone.", { n: o.files }) : "",
  o?.pages ? w("Public pages made there that may still be public: {n}", { n: o.pages }) : "",
].filter(Boolean).map((text) => ({ text }));
/** What an erase takes with it, and what it can't reach, said before it is ordered. */
const cost = (m: Managed) => [...(m.ws ? [m.report?.unsent === undefined ? w("How many changes it hasn't sent isn't known. They will be lost.") : w("{n} changes it hasn't sent will be lost.", { n: m.report.unsent })]
  : [w("Changes it hasn't sent come to your other devices sealed, as far as they fit. How many there are isn't known here."), w("This doesn't sign it out of Google or other services. Do that in those accounts, under your devices.")]), w("An older Google or iCloud backup of that phone can still hold these entries. Ask the person to delete it.")].map((text) => ({ text }));
/** `synced`: a managed device's report comes over the workspace, so that is when it last synced; the time it tells is of its person's own sync, which may be off. */
const facts = (m: Managed) => { const r = m.report, synced = m.ws ? m.seen : r?.synced; return !r ? [] : [
  w("Version {v}", { v: r.version }), synced ? w("Last sync {when}", { when: ago(synced) }) : w("Never synced"), r.backup ? w("Last good backup {when}", { when: ago(r.backup) }) : w("No good backup"),
  w("Changes not sent yet: {n}", { n: r.unsent }), r.problem ? PROBLEM[r.problem]() : "",
].filter(Boolean).map((text) => ({ text })); };
/** Said, and never in the way: a lost phone may have known the only recovery key, which ends with its removal (ADR 0172). */
function needsKey(m: Managed): string {
  const i = info(library.syncConfig());
  if (m.ws || i.recovery) return "";
  if (ask?.what === "erase") return w("You have no recovery key. Without one, data that is only on that device and in your sync could be lost for good.");
  return ask?.what === "lock" && !i.devices.some((x) => !x.me && x.id !== m.id) ? w("Only this device can unlock it again. If you lose this one too, it stays locked for good, unless you have a recovery key.") : "";
}
/** In a group for the workspace only, a lock closes the workspace's apps and nothing else. */
const onlyWork = (m: Managed) => !!m.ws && d().groups(m.ws).find((g) => g.id === m.group)?.limits.scope !== "all";
const ASKS: Record<Asked, (m: Managed) => { q: string; note: string; yes: string }> = {
  lock: (m) => ({ q: w("Lock {name}?", { name: m.name }), note: onlyWork(m) ? w("Its workspace apps don't open there until you unlock it from here. The rest of Utopia stays open. Nothing is deleted.") : `${w("Nothing of Utopia opens there until you unlock it from here. Nothing is deleted.")}${m.ws ? ` ${w("If it hears nothing from you for 30 days, the person there can open their own things again.")}` : ""}`, yes: w("Lock") }),
  erase: (m) => ({ q: w("Erase {name}?", { name: m.name }), note: m.ws ? `${w("The workspace's apps, data and files are deleted there. The person's own apps stay.")} ${w("What they already had themselves before you managed this device stays on it too.")}` : `${w("All of Utopia's data and keys are deleted there. The rest of the phone is never touched.")} ${w("Its public pages stay online until they are taken down.")}`, yes: w("Yes, erase it") }),
  remove: (m) => ({ q: w("Remove {name}?", { name: m.name }), note: w("It leaves the workspace: its apps and data go from the device, what the person made themselves stays."), yes: w("Remove") }),
};
const isAsked = (x: string): x is Asked => Object.hasOwn(ASKS, x);
const REACH = () => w("It happens the next time Utopia runs there with a connection. If it stays offline, we can't reach it.");
/** The desk's devices, those of one place told apart by name. */
const all = () => { const l = d().devices(), by = Map.groupBy(l.filter((m) => !m.gone), (m) => m.ws), names = new Map([...by].map(([ws, x]) => [ws, apart(x)])); return l.map((m) => ({ ...m, name: names.get(m.ws)?.get(m.id) ?? m.name })); };
const find = () => { const m = at && all().find((x) => x.id === at!.id && x.ws === at!.ws); if (!m) throw new UserError("That device isn't on the list any more"); return m; };
const erasing = (m: Managed) => m.order?.what === "erase" && !m.order.done && !["no", "kept", ...(m.ws ? [] : ["left"])].includes(m.order.did ?? "");
/** What can be ordered now. An erase that is out and not over stays: a lock would only take its place. */
const can = (m: Managed) => {
  const locked = m.order?.what === "lock", here = !m.gone, orders = here && isOn("managed");
  return { lock: one(orders && !locked && !erasing(m)), unlock: one(orders && locked), erase: one(isOn("erase")), remove: one(here && m.ws && isOn("erase")) };
};
/** The question under way, in the words of what is asked. */
const asking = (m: Managed, a: NonNullable<typeof ask>) => {
  const it = ASKS[a.what]?.(m), key = needsKey(m), last = a.step === 2;
  if (!it) return [];
  return [{ q: it.q, note: last && a.what !== "lock" ? `${it.note} ${w("This can't be undone.")}` : it.note, reach: REACH(), facts: [...facts(m), ...(a.what === "lock" ? [] : cost(m))], first: one(a.step === 1), second: one(last, { text: it.yes }), key: one(key, { text: key }) }];
};
const open = (m: Managed) => ({
  id: m.id, name: m.name, facts: [...(ask ? [] : facts(m)), ...fate(m.order)], state: state(m), group: m.group ?? "", can: one(!m.old && !ask && !m.joining, can(m)),
  groups: m.ws && !ask && !m.gone ? d().groups(m.ws).map((g) => ({ id: g.id, name: g.name, on: g.id === m.group })) : [],
  ask: ask ? asking(m, ask) : [],
});
const DID: Record<LogEntry["did"], (e: LogEntry) => string> = {
  added: () => w("Added"), agreed: () => w("Agreed to the limits"), removed: () => w("Removed"), group: (e) => w("Moved to {group}", { group: e.to ?? "" }), rules: (e) => w("Limits changed: {group}", { group: e.to ?? "" }),
  locked: () => w("Locked"), unlocked: () => w("Unlocked"), erased: () => w("Erased"), left: () => w("Left"),
};
const past = (ws: string) => deviceLog(ws).slice(0, 50).map((e) => ({ line: `${DID[e.did](e)} · ${e.device.name}`, sub: `${e.by.name} · ${ago(e.at)}` }));

/** Limits for the workspace's apps only name those (and what was chosen before); one's own apps aren't on offer there. */
const choosable = ({ ws, limits: l }: Draft) => { const its = new Set([...appsOf(ws), ...(l.apps ?? [])]); return installed().filter((a) => l.scope === "all" || its.has(a.utopia.id)); };
const AI = providers.known.map((k) => k.name), aiIsOff = (l: Limits) => !!l.deny?.includes("ai") || l.ai?.length === 0;
/** While AI is on: from whom it may come. No list means anyone, also a provider added later. */
const aiFrom = (l: Limits) => (aiIsOff(l) ? [] : AI.map((n) => ({ key: `from:${n}`, label: `${nameOf("ai")}: ${n}`, on: !l.ai || l.ai.includes(n) })));
/** The switches of the group being edited. On is what is allowed. */
const switches = (g: Draft) => {
  const l = g.limits, all = l.scope === "all", no = (k: "hosts" | "sources") => !!l[k] && !l[k]!.length;
  return [
    { key: "scope", label: w("Limit the whole of Utopia, not only this workspace's apps"), on: all },
    ...OFF.map((p) => ({ key: `deny:${p}`, label: nameOf(p), on: !l.deny?.includes(p) })),
    { key: "ai", label: nameOf("ai"), on: !aiIsOff(l) }, ...aiFrom(l), { key: "hosts", label: nameOf("web"), on: !no("hosts") }, { key: "publish", label: w("Public pages"), on: !!l.publish },
    ...(all ? [{ key: "sources", label: w("new apps"), on: !no("sources") }, { key: "quiet", label: w("Quiet notifications"), on: !!l.quiet }] : []),
  ];
};
const toggle = <T,>(l: T[] | undefined, x: T) => (l?.includes(x) ? l.filter((y) => y !== x) : [...(l ?? []), x]);
const tidy = (l: Limits): Limits => Object.fromEntries(Object.entries(l).filter(([k, v]) => v !== undefined && v !== "" && !(k === "deny" && !(v as string[]).length))) as Limits;
/** For the whole of Utopia or only the workspace's apps: AI that is off, or only from some, stays so on both sides. */
function rescope(l: Limits): Limits {
  const off = aiIsOff(l), rest = (l.deny ?? []).filter((p) => p !== "ai");
  return l.scope === "all" ? tidy({ scope: "workspace", apps: l.apps, deny: off ? [...rest, "ai"] : l.deny, hosts: l.hosts, publish: l.publish, ai: off ? undefined : l.ai }) : tidy({ ...l, scope: "all", deny: rest, ...(off && { ai: [] }) });
}
/** One provider on or off. The last one off is AI off; all of them on is no list. */
function flipFrom(l: Limits, name: string): Limits {
  const ai = toggle(l.ai ?? AI, name);
  return !ai.length ? flip({ ...l, ai: undefined }, "ai") : tidy({ ...l, ai: AI.every((n) => ai.includes(n)) ? undefined : ai });
}
/** The limits with one switch flipped. Exported for the test. */
export function flip(l: Limits, key: string): Limits {
  if (key === "scope") return rescope(l);
  if (key.startsWith("from:")) return flipFrom(l, key.slice(5));
  if (["publish", "quiet"].includes(key)) return tidy({ ...l, [key]: l[key as "publish" | "quiet"] ? undefined : true });
  if (key.startsWith("deny:") || (key === "ai" && l.scope === "workspace")) return tidy({ ...l, deny: toggle(l.deny, key.replace("deny:", "")) });
  const k = key as "ai" | "hosts" | "sources";
  return tidy({ ...l, [k]: l[k]?.length === 0 ? undefined : [] });
}

/** Leaves the workspace that manages this device, wherever the person asked for it: what isn't sent yet goes to the owner first, then its data goes from here. */
export async function leaveManaged(ws: string, anyway = false) {
  if (!(await isMe(w("Leave the workspace")))) throw new UserError("It didn't open: try again.");
  if (!anyway) try { await (shared.shareOf(ws) ? shared.handIn(ws) : d().leave(ws)); } catch (e) { stuck = ws; throw e; }
  const left = await (await import("@utopia/native/erase")).eraseWorkspace(ws);
  if (left.length) throw new UserError("Some of it couldn't be deleted: try again");
  shared.drop(ws);
}
/** Before "Agree": what a lock means once nobody is there to lift it. A lock covers what the limits do. */
const ifLocked = ({ by: name, limits: l }: { by: string; limits: Limits }) => (l.scope === "all"
  ? w("If {name} locks this device and is then silent for 30 days, you can open your own things again. If you sync with a sync code, you need it for that. The workspace's apps stay shut.", { name })
  : w("If {name} locks the workspace's apps here and is then gone for good, they can stay shut.", { name }));
/** Why the workspace's apps are closed: a lock, or the no of a device that was let in once more. */
const closed = (m: ReturnType<typeof managers>[number]) => (!m.shut ? [] : [{ text: shared.shareOf(m.ws) ? w("Locked") : w("You said no, so the workspace's apps are closed. Nothing is deleted. A new link from {name} opens them again.", { name: m.rules!.by }) }]);
provide("managed", "Who manages this device and their limits; for an owner: managed devices, groups, the open device or group, orders being asked about and the history", () => {
  const x = desk(), asked = x?.asked();
  return {
    by: managers().map((m) => ({ ws: m.ws, line: m.free ? w("Without a manager") : m.rules ? w("Managed by {name} · {group}", { name: m.rules.by, group: m.rules.name }) : w("The rules on this device are damaged, so the workspace's apps stay closed until its owner's next message."), limits: m.free ? [...closed(m), { text: w("The limits on your own things are off. The workspace's apps stay usable here, with their limits. If {name} comes back, everything is as before.", { name: m.rules!.by }) }] : [...closed(m), ...(m.twice ? [{ text: w("Two different sets of rules came with the same number. All of them hold until the owner saves the rules again.") }] : []), ...m.limits.flatMap(rows)], go: one(mayGoOn(m.ws), { ws: m.ws }), leave: one(x, { ws: m.ws }), stuck: one(stuck === m.ws, { ws: m.ws }) })),
    asked: asked ? [{ line: w("{name} will manage this device", { name: asked.by }), sub: `${asked.wsName} · ${asked.name}`, limits: [...rows(asked.limits), { text: w("An app of the workspace and its data as a whole can't be moved to another place. While it is open, you can copy, print, share and export what you see. If the device is locked or erased, that ends, but what already left isn't taken back.") }, { text: w("If {name} is silent for 30 days, you can end the limits on your own things. The workspace's apps stay usable here. If they are gone for good and named no stand-in, nobody can move the workspace's data to another device through Utopia.", { name: asked.by }) }, { text: ifLocked(asked) }, { text: w("If {name} erases this device, they are told whether you have the workspace on another device too. They aren't told which one or how many.", { name: asked.by }) }, { text: w("An older Google or iCloud backup of this phone can still hold the workspace's entries after they are erased. Delete it then.") }] }] : [],
    gone: x ? x.devices().filter((m) => !m.ws && m.gone).map((m) => ({ id: m.id, name: m.name, sub: state(m) })) : [],
    isOpen: !!at, isDraft: !!draft, isQr: !!qr,
    places: x ? x.places().map((p) => ({ ...p, noHeir: one(noHeir(p.ws), { text: noHeir(p.ws) }), devices: all().filter((m) => m.ws === p.ws).map((m) => ({ id: m.id, ws: m.ws, name: m.name, sub: [x.groups(p.ws).find((g) => g.id === m.group)?.name, state(m) || (m.seen && w("last seen {when}", { when: ago(m.seen) }))].filter(Boolean).join(" · ") })), asks: x.asking(p.ws).map((q) => ({ id: q.id, ws: p.ws, name: q.name, sub: w("Number {number} · {group}", { number: q.number, group: x.groups(p.ws).find((g) => g.id === q.group)?.name ?? "" }) })), groups: x.groups(p.ws).map((g) => ({ id: g.id, ws: g.ws, name: g.name })), sets: ruleSets.map((r) => ({ id: r.id, ws: p.ws, name: w(r.name), about: w(r.about) })), past: past(p.ws) })) : [],
    ownPast: ownHistory().slice(0, 50).map((o) => ({ line: `${({ lock: DID.locked, unlock: DID.unlocked, erase: () => w("Erase") })[o.what]({} as LogEntry)} · ${o.device}`, sub: `${o.by} · ${ago(o.at)}` })),
    open: x && at ? all().filter((m) => m.id === at!.id && m.ws === at!.ws).map(open) : [],
    draft: draft ? [{ name: draft.name, switches: switches(draft), apps: choosable(draft).map((a) => ({ id: a.utopia.id, name: nm(a), on: !!draft!.limits.apps?.includes(a.utopia.id), only: one(draft!.limits.scope === "all", { id: a.utopia.id, one: draft!.limits.one === a.utopia.id }) })), every: !draft.limits.apps }] : [],
    qr: one(qr, { url: qr }),
  };
}, { reset: (p) => { // turning the phone mounts the screen anew before the old one goes: the open sheet and unsaved limits stay then, and end when the page is left
  if (!p && !turned) at = draft = null;
  turned = !!p && !!(at || draft); ask = null; qr = stuck = "";
} });

/** An op that says what went wrong on the screen's one line, or `ok`. */
const does = (f: (a: Record<string, unknown>) => unknown, ok = "") => async (a: Record<string, unknown>) => { try { const said = await f(a); return typeof said === "string" ? said : ok && w(ok); } catch (e) { return fail(e); } };
ops("managed", {
  open: ["Open one device of the list", "id:string ws?:string", does((a) => { at = { id: s(a.id), ws: s(a.ws) }; ask = null; find(); }), "string"],
  close: ["Back to the list; nothing asked about is done", "", () => { at = ask = draft = null; qr = ""; }],
  ask: ["Ask before an order: lock, erase or remove", "what:string", does((a) => { const m = find(), what = s(a.what); need(what === "lock" ? "managed" : "erase"); if (m.old) throw new UserError("Update Utopia on this device first."); ask = isAsked(what) ? { what, step: 1 } : null; }), "string"],
  sure: ["The first yes: erase asks once more", "", does(() => { if (ask) ask = { ...ask, step: 2 }; }), "string"],
  no: ["Ask nothing more; nothing was done", "", () => { ask = null; }],
  go: ["Give the order that was asked about, after this device's own check", "", does(async () => {
    const m = find(), a = ask;
    if (!a || (a.what === "erase" && a.step !== 2)) return; // the screen has no such button yet
    if ((await prove(a.what, ASKS[a.what](m).q)) !== "yes") throw new UserError(NOT_HERE()); // it takes the recovery key, which this screen can't ask for yet
    if (a.what === "remove") { await d().remove(m); at = null; } else await d().order(m, a.what);
    ask = null;
    return a.what === "remove" ? w("Removed {name}", { name: m.name }) : REACH();
  }), "string"],
  unlock: ["Open a locked device again", "", does(async () => { const m = find(); await prove("unlock", w("Unlock {name}?", { name: m.name })); await d().order(m, "unlock"); return REACH(); }), "string"],
  rename: ["Rename the open device", "name:string", does(async (a) => { if (!s(a.name)) throw new UserError("Give it a name"); await d().rename(find(), s(a.name)); }), "string"],
  move: ["Move the open device to another group", "group:string", does((a) => d().move(find(), s(a.group))), "string"],
  edit: ["Edit a group, or start one from a ready-made set", "ws:string id?:string set?:string", does((a) => {
    const had = d().groups(s(a.ws)).find((g) => g.id === s(a.id)), set = ruleSets.find((r) => r.id === s(a.set));
    draft = had ? { ...had } : { ws: s(a.ws), id: "", name: set ? w(set.name) : "", limits: tidy((set?.limits ?? { scope: "workspace" }) as Limits) };
  }), "string"],
  flip: ["Flip one switch of the group being edited", "key:string", (a) => { if (draft) draft = { ...draft, limits: flip(draft.limits, s(a.key)) }; }],
  app: ["Let an app open in this group, or not", "id:string", (a) => { if (draft) draft = { ...draft, limits: { ...draft.limits, apps: toggle(draft.limits.apps, s(a.id)) } }; }],
  every: ["Let every app open in this group", "", () => { if (draft) draft = { ...draft, limits: tidy({ ...draft.limits, apps: undefined }) }; }],
  one: ["Show only this app in this group, or all again", "id:string", (a) => { if (draft) draft = { ...draft, limits: tidy({ ...draft.limits, one: draft.limits.one === s(a.id) ? undefined : s(a.id) }) }; }],
  save: ["Save the group; its devices get the limits on their next sync", "name?:string", does(async (a) => {
    if (!draft) return;
    const g = { ...draft, name: s(a.name) || draft.name }, bad = g.name ? limitsProblem(g.limits) : "Give it a name";
    if (bad) throw new UserError(bad);
    await d().saveGroup(g);
    draft = null;
  }, "✓ Saved. Its devices get the limits on their next sync."), "string"],
  invite: ["A QR that lets a device ask to join this group", "ws:string group:string", does(async (a) => { qr = await d().invite(s(a.ws), s(a.group)); }), "string"],
  letIn: ["Show a device that asked through the QR the limits, once its number is the same as here; it is let in after its person agreed", "ws:string id:string", does(async (a) => {
    if ((await prove("approve", w("Add this device?"))) !== "yes") throw new UserError(NOT_HERE());
    await d().letIn({ ws: s(a.ws), id: s(a.id) });
  }, "✓ It sees the limits now. It joins when someone there taps Agree."), "string"],
  agree: ["On a joining device: agree to be managed, or not", "yes:boolean", does((a) => d().agree(a.yes === true)), "string"],
  leave: ["Leave the workspace that manages this device: its apps and data go, Personal stays", "ws:string anyway?:boolean", does((a) => leaveManaged(s(a.ws), a.anyway === true), "✓ You left. Your Personal apps are as they were."), "string"],
  goOn: ["Go on without a manager, once the owner was silent for 30 days with a connection", "ws:string", does((a) => goOn(s(a.ws)), "✓ The limits on your own things are off."), "string"],
});
