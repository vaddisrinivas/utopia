import { same } from "@utopia/util/json";
import { verify } from "@utopia/spec/sign";
import { utcDay } from "@utopia/util/date";
import { sha256hex } from "@utopia/util/hash";
import { UserError } from "@utopia/util/say";
import { counted } from "@utopia/util/time";
import { ls, readJson, writeJson } from "@utopia/util/store";
import { netFetch } from "./fetch";
import { appsOf, HELD, heldRaw, kept, limitsFor, limitsProblem, LOOK_KEYS, managedIn, noted, NOTED, recorded, ruleKept, RULES, rulesChanged, ruling, textsOf, type HeldBy, type Kept, type Noted, type Rules } from "./rules";

// How a workspace's rules come to this device and go again (ADR 0172). rules.ts reads what is kept here at every check.
const word = (x: unknown): x is string => typeof x === "string", QUIET_DAYS = 30;

export const ruled = (k: "quiet" | "plain") => limitsFor().some((l) => l[k]);
/** Settings the rules hold, by the key they are saved under. */
export const fixedLook = (): Record<string, string> => Object.fromEntries(limitsFor().flatMap((l) => Object.entries(l.look ?? {}).map(([k, v]) => [LOOK_KEYS[k as keyof typeof LOOK_KEYS], v])));

/** Why this text isn't the owner's rules for this device, or "". */
function notFor(r: Rules | null, owner: string, me: string): string {
  if (!r || r.v !== 1 || !word(r.ws) || !Number.isFinite(r.n) || verify(r) !== owner) return "These rules aren't signed by the workspace's owner";
  if (r.to !== me) return "These rules are for another device";
  return Array.isArray(r.holds) && r.holds.every((a) => word(a) && a) ? limitsProblem(r.limits) : "These rules don't say which apps are the workspace's";
}
/** What to note beside the rules: the number, the workspace's apps by its record, and which of the signed ones are the person's own (here, and not from the workspace). */
function noteOf(ws: string, r?: Rules): Noted {
  const old = noted(ws), k = kept(ws), had = [...new Set([...(old?.had ?? []), ...(recorded(ws) ?? [])])].filter((a) => !old?.own.includes(a)), before = k ? textsOf(k).flatMap((t) => t.holds) : [];
  const own = (r?.holds ?? []).filter((a) => !had.includes(a) && !before.includes(a) && ls().getItem(`utopia:pkg:${a}`) != null);
  return { n: Math.max(old?.n ?? 0, k?.rules.n ?? 0, r?.n ?? 0), had, own: [...new Set([...(old?.own ?? []), ...own])] };
}
const mark = (r: Rules) => JSON.stringify(r.signature);
/** The kept text with this one: a higher number replaces, the same number holds beside it. */
function joined(r: Rules, owner: string, had: Kept | null | undefined): Kept {
  if (!had || r.n > had.rules.n) return { rules: r, owner, days: 0, ...(had?.shut && { shut: had.shut }), ...(had?.free && { free: had.free }), ...(had?.elsewhere && { elsewhere: had.elsewhere }) };
  const all = [...textsOf(had).filter((t) => mark(t) !== mark(r)), r].sort((a, b) => (mark(a) < mark(b) ? -1 : 1));
  return { ...had, rules: all[0], ...(all.length > 1 && { also: all.slice(1) }) };
}
/** What just changed counts from now on, the fixed look included. */
const keepLook = () => { Object.entries(fixedLook()).forEach(([k, v]) => ls().setItem(k, v)); rulesChanged(); };
/** Takes the owner's text; "" when it is kept, else why not. On a device that went on without a manager it counts in full once the owner is `heard` again. */
export function takeRules(raw: unknown, owner: string, me: string): string {
  const r = raw as Rules, bad = notFor(r, owner, me);
  if (bad) return bad;
  const had = kept(r.ws);
  if (r.n < Math.max(had?.rules.n ?? 0, noted(r.ws)?.n ?? 0)) return "These rules are older than the ones here";
  if (!writeJson(NOTED(r.ws), noteOf(r.ws, r)) || !writeJson(RULES(r.ws), joined(r, owner, had))) return "This device couldn't save the rules";
  ruleKept(r.ws);
  keepLook();
  return "";
}
/** Notes which apps are the managed workspaces' here now. The sync round calls it, so one that is taken out later is still known as theirs. */
export const noteApps = () => managedIn().forEach((ws) => { const n = noteOf(ws); if (!same(n, noted(ws))) writeJson(NOTED(ws), n); });
/** Apps taken out of a managed workspace: its record and its owner's signed list both no longer name them. They are to be erased here (native/erase.ts). */
export const takenOut = (ws: string): string[] => { const k = kept(ws), n = noted(ws), rec = recorded(ws); return k && !k.free && n && rec ? n.had.filter((a) => !rec.includes(a) && !textsOf(k).some((r) => r.holds.includes(a))) : []; };
/** The person put their own app aside, or let it go on in the workspace: from now on this id is the workspace's here. */
export const nowTheirs = (ws: string, app: string) => { const n = noted(ws); if (n) writeJson(NOTED(ws), { ...n, had: [...new Set([...n.had, app])], own: n.own.filter((a) => a !== app) }); };
/** They are gone from here: the same id is free again. */
export const forgetApps = (ws: string, apps: string[]) => { const n = noted(ws); if (n && apps.length) writeJson(NOTED(ws), { ...n, had: n.had.filter((a) => !apps.includes(a)) }); };
/** Left, or removed: nothing of the rules stays. */
export const dropRules = (ws: string) => { if (kept(ws) === undefined) return; [RULES(ws), NOTED(ws)].forEach((k) => ls().removeItem(k)); rulesChanged(); };
/** What this device keeps to and who manages it, for the screens; `broken` when the text can't be trusted, `twice` when the owner signed two different ones with one number. */
export const managers = () => ruling().map((ws) => { const k = kept(ws); return { ws, broken: !k, free: !!k?.free, twice: !!k?.also?.length, shut: !!k?.shut, rules: k?.rules, limits: k ? textsOf(k).map((r) => r.limits) : [] }; });

const save = (ws: string, change: Partial<Kept>) => { const k = kept(ws); if (k) writeJson(RULES(ws), { ...k, ...change }); };
/** Something newly signed by the owner arrived. True when the device had gone on without them: the limits its person agreed to hold again. */
export function heard(ws: string): boolean {
  const back = !!kept(ws)?.free;
  save(ws, { days: 0, seen: undefined, free: undefined });
  if (back) keepLook();
  return back;
}
const ask = netFetch("sync", { gate: "relays" });
/** The date by the relay's own clock, in world time: the person sets their time zone, and going to and fro would make days. Only for counting; what is shown as today stays local. "" when it names none (Nostr, an older relay read in a browser), null when it doesn't answer. */
export async function relayDay(relay: string): Promise<string | null> {
  if (!/^https?:/.test(relay)) return "";
  const r = await ask(`${relay.replace(/\/$/, "")}/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) }).catch(() => null), at = Date.parse(r?.headers.get("date") ?? "");
  return !r ? null : at ? utcDay(at) : "";
}
/** The relay answered: a day counts once and a day offline doesn't. `said`: the date by the relay's clock, for each workspace whose relay answered; "" where it tells none (Nostr): this device's own then, with the ten minutes of `counted`. */
export function onlineOn(said: Record<string, string>) {
  for (const ws of managedIn()) {
    const k = kept(ws);
    if (said[ws] === undefined) continue;
    const d = k && counted(k.day ? { day: k.day, n: k.days, seen: k.seen } : undefined, utcDay(), said[ws], `manager:${ws}`);
    if (d && d.day !== k.day) save(ws, { day: d.day, days: d.n, seen: d.seen });
  }
}
/** Closes the workspace's own apps here (`by`: whose order it was), or opens them again with "". */
export function shutApps(ws: string, by: string) { if ((kept(ws)?.shut ?? "") === by) return; save(ws, { shut: by || undefined }); rulesChanged(); }
export const mayGoOn = (ws: string) => { const k = kept(ws); return !!k && !k.free && k.days >= QUIET_DAYS; };
/** The person goes on without a manager: the limits on their own things end. The workspace's apps stay usable, keep theirs and still can't leave this device: its person can bring those days about. */
export function goOn(ws: string) {
  if (!mayGoOn(ws)) throw new UserError("The manager was heard from in the last {n} days", { n: QUIET_DAYS });
  save(ws, { free: true });
  rulesChanged();
}

/** Everyone who holds this device, the person's own devices first: theirs decides whether anything is sent. */
const holders = (): HeldBy[] => { const { also = [], ...h } = heldRaw() ?? { by: "", at: NaN }; return Number.isNaN(h.at) ? [] : [h, ...also]; };
export const holds = (ws?: string) => holders().find((h) => h.ws === ws);
/** Locks this device as lost, or lifts the lock of one holder (`ws`; none: the person's own devices). The others' stay. False when that didn't happen: it couldn't be stored, or the device is being erased, which nothing but its end stops. */
export function setHeld(h: HeldBy | null, ws = h?.ws): boolean {
  if (heldRaw()?.erase && !h?.erase) return false;
  const rank = (x: HeldBy) => (x.erase ? 0 : x.ws ? 2 : 1), mine = h && { ...h, also: undefined };
  const [first, ...also] = [...(mine ? [mine] : []), ...holders().filter((x) => x.ws !== ws)].sort((a, b) => rank(a) - rank(b));
  const ok = first ? writeJson(HELD, { ...first, also: also.length ? also : undefined }) : (ls().removeItem(HELD), true);
  rulesChanged();
  return ok;
}
/** Locked only by owners who were silent long enough, or whose rules are gone from here: nobody stays shut out of their own things for good because somebody else is gone. Never while an own device's lock or an erase stands. */
export const mayOpenOwn = (): boolean => { const all = holders(); return all.length > 0 && all.every((h) => !!h.ws && !h.erase && (kept(h.ws) === undefined || !!kept(h.ws)?.free || mayGoOn(h.ws))); };
/** Opens the person's own things and ends the limits on them. The owner's lock stays on the workspace's apps (`shut`). What to ask first: device/openOwn.ts. */
export function openOwn() {
  if (!mayOpenOwn()) throw new UserError("The manager was heard from in the last {n} days", { n: QUIET_DAYS });
  for (const { ws } of holders()) { if (!setHeld(null, ws)) throw new UserError("It didn't open: try again."); if (mayGoOn(ws!)) goOn(ws!); } // the lock first: stopped in between, the limits can still be ended in Devices
}
/** Everything is gone: the only way out of an erase. */
export const eraseDone = () => (ls().removeItem(HELD), rulesChanged());

/** The apps of workspaces somebody else manages here: never in the person's own sync, folder or backups. */
export const managedApps = (): Set<string> => new Set(managedIn().flatMap(appsOf));
/** Those, with each workspace's shared list of its apps, which is kept as an app of its own (`ws-<id>`). */
export const managedIds = (): Set<string> => new Set([...managedApps(), ...managedIn().map((w) => `ws-${w}`)]);
/**
 * What may go to the person's own places (their other devices, folder, cloud, backups, watch), of a list of apps or of anything that belongs to one. A new place takes
 * its apps from here or from `withoutManaged`; test/own-places.test.ts lists them all.
 */
export function ownOnly<T>(list: T[], app: (x: T) => string): T[] { const theirs = managedIds(); return theirs.size ? list.filter((x) => !theirs.has(app(x))) : list; }
/** `other` belongs to a workspace somebody else manages here and `app` isn't in it: it gets nothing of it, whatever the person allowed before; once the managing ends that counts again. */
export const workOf = (other: string, app = ""): boolean => { const its = managedIn().filter((w) => appsOf(w).includes(other)); return its.length > 0 && !its.some((w) => appsOf(w).includes(app)); };
/** `app` belongs to a workspace somebody else manages here, and `ws` is another one: it never goes to that one's people. */
export const notIn = (app: string, ws: string): boolean => { const its = managedIn().filter((w) => appsOf(w).includes(app)); return its.length > 0 && !its.includes(ws); };
/** Stops what would give an app of a workspace somebody else manages here, or that workspace's list, a second life outside it: a share or a copy of one's own, its rows in a link. An erase wouldn't reach that. */
export function staysIn(app: string, name = app) { if (managedIds().has(app)) throw new UserError("{name} belongs to a workspace that someone else manages on this device.", { name }); }
/** A list of a managed workspace's app goes on a public page only where every limit that holds for it says so. */
export const mayPublish = (app: string) => !workOf(app) || (limitsFor(app).length > 0 && limitsFor(app).every((l) => l.publish));
/** What was erased here with a workspace: its apps, by workspace, as hashes, since nothing of it stays readable. Another device of the person may still have them, so without this their own sync would bring them back. */
const OUT = "utopia:stayOut", outMark = (ws: string, app: string) => sha256hex(`${ws}/${app}`);
type Gone = { apps: string[]; /** who this device was in the workspace's share: while it still is, for the answer alone, nothing of that share comes in */ me?: string };
const outs = () => readJson<Record<string, Gone>>(OUT, {});
export const stayOut = (ws: string, apps: string[], me?: string): boolean => { const all = outs(), had = all[ws]; return writeJson(OUT, { ...all, [ws]: { apps: [...new Set([...(had?.apps ?? []), ...apps.map((a) => outMark(ws, a))])], me: me ?? had?.me } }); };
/** An erase of the whole workspace has begun here, and `me` is still who the device was then: someone who joined again is somebody new. The second: no room for the note yet, and it stopped before the end. */
export const wasErased = (ws: string, me?: string): boolean => !!me && (outs()[ws]?.me === me || !!readJson<{ all?: true } | null>(`utopia:erasing:${ws}`, null)?.all);
export type Theirs = { ws: string[]; ids: Pick<Set<string>, "has" | "size"> };
/** What the person's own sync neither sends, takes in nor keeps here: the managed workspaces and what was erased with one, until the person joins that workspace here again and its record names the app. */
export function notOwn(): Theirs {
  const all = Object.entries(outs()), gone = all.map(([ws]) => ws).filter((ws) => !recorded(ws)), here = managedIds(), ws = [...new Set([...managedIn(), ...gone])];
  const known = new Map<string, boolean>(), out = (a: string) => all.some(([w, { apps: marks }]) => (gone.includes(w) && a === `ws-${w}`) || (marks.includes(outMark(w, a)) && !recorded(w)?.includes(a)));
  return { ws, ids: { size: here.size + all.length, has: (a) => here.has(a) || (known.get(a) ?? (known.set(a, out(a)), known.get(a)!)) } };
}
/** Whether the person's other devices have this workspace too, as the last round of their own sync showed. */
export const alsoOn = (ws: string, yes: boolean) => { if (!!kept(ws)?.elsewhere !== yes) save(ws, { elsewhere: yes || undefined }); };
/** The parts of a library that are records by app id. */
export const BY_APP = ["apps", "data", "grants", "signers", "locks"];
type Lib = { order?: string[]; folders?: unknown; workspaces?: Record<string, unknown> } & Record<string, unknown>;
/** A library without the managed workspaces' apps: what the person's own sync, folder and backups may carry. The same object when nothing here is managed. */
export function withoutManaged<T extends object>(lib: T, { ws, ids: out }: Theirs = { ws: managedIn(), ids: managedIds() }): T {
  const s = lib as Lib;
  if (!out.size) return lib;
  const rest = <V>(o: Record<string, V>, no = out) => Object.fromEntries(Object.entries(o).filter(([k]) => !no.has(k)));
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k,
    k === "order" ? (v as string[]).filter((a) => !out.has(a)) : k === "workspaces" ? rest(v as Record<string, unknown>, new Set(ws))
      : k === "folders" && Array.isArray(v) ? v.map((f: { apps?: string[] }) => (Array.isArray(f?.apps) ? { ...f, apps: f.apps.filter((a) => !out.has(a)) } : f))
        : BY_APP.includes(k) && v ? rest(v as Record<string, unknown>) : v])) as T;
}
/** The other way: what came over the person's own sync, with the managed workspaces' apps as they are `here`. Without it, taking a round in would read as "removed on another device". */
export function withManaged<T extends object>(lib: T, here: T, theirs: Theirs): T {
  const { ws, ids: mine } = theirs, was = here as Lib, s = withoutManaged(lib, theirs) as Lib;
  if (!mine.size) return lib;
  const pick = (o: unknown, ids: { has(k: string): boolean }) => Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).filter(([k]) => ids.has(k)));
  const inFolder = new Map(((was.folders ?? []) as { id: string; apps?: string[] }[]).map((f) => [f.id, (f.apps ?? []).filter((a) => mine.has(a))]));
  return { ...(s as T), order: [...(s.order ?? []), ...(was.order ?? []).filter((a) => mine.has(a))],
    ...Object.fromEntries(BY_APP.filter((k) => k in s || k in was).map((k) => [k, { ...(s[k] as object | undefined), ...pick(was[k], mine) }])),
    ...((s.workspaces || was.workspaces) && { workspaces: { ...s.workspaces, ...pick(was.workspaces, new Set(ws)) } }),
    ...(Array.isArray(s.folders) && { folders: s.folders.map((f: { id: string; apps?: string[] }) => ({ ...f, apps: [...(f.apps ?? []), ...(inFolder.get(f.id) ?? [])] })) }) };
}
