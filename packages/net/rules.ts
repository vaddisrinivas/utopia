import { verify, type Signature } from "@utopia/spec/sign";
import { isOurs } from "@utopia/util/libraryPort";
import { ls, readJson } from "@utopia/util/store";
import { isOn } from "@utopia/util/switches";
import { setRules } from "./egress";
import { tryParse } from "@utopia/util/json";

/**
 * What a workspace's owner limits on this device (ADR 0172). The text is signed by the owner, made for this one member, and numbered: only a higher
 * number replaces it. It is checked again whenever it is read, so a damaged or changed one closes the workspace's apps and leaves Personal alone.
 * Every key limits; the one that allows something, `publish`, lifts a limit that holds without it. egress.ts, ran.ts, soloLock.ts and modes.ts ask here; manage.ts takes and drops them.
 */
export type Limits = {
  /** `all`: the whole of Utopia on this device; `workspace`: only the workspace's own apps. */
  scope: "all" | "workspace";
  apps?: string[]; one?: string; deny?: string[]; hosts?: string[]; ai?: string[]; sources?: string[];
  /** lists of the workspace's apps may be put on a public page */ publish?: true;
  quiet?: true; plain?: true; look?: Partial<Record<keyof typeof LOOK_KEYS, string>>;
};
export type Rules = { v: 1; ws: string; wsName: string; /** the manager's name */ by: string; /** the member it is for */ to: string; n: number; group: string; name: string; /** every app of the workspace, so a damaged record of it can't free one */ holds: string[]; /** the ids of the manager's own devices: this one must not be among them */ own?: string[]; limits: Limits; signature?: Signature };
/** What is saved. `days`: on how many days the relay was reached since the owner was last heard; `free`: the person went on without a manager, until the owner is heard again; `also`: other texts the owner signed with
 * the same number (two of their devices at the same moment). All of them hold, so whichever came first, the result is the same and never looser. */
export type Kept = { rules: Rules; owner: string; days: number; day?: string; /** the relay's dates already counted */ seen?: Record<string, number>; free?: true; also?: Rules[];
  /** the workspace's owner locked its apps here, or an order the owner's list names hasn't come */ shut?: string; /** another of the person's own devices has this workspace too, by their own sync */ elsewhere?: true };
/** Kept apart from the rules, so that damage to them loses none of it: the number reached, the apps that were the workspace's here, and those of the person's own under an id it has too. */
export type Noted = { n: number; had: string[]; own: string[] };
type Lists = "deny" | "hosts" | "ai" | "sources";

export const LOOK_KEYS = { theme: "utopia:theme", density: "utopia:density", font: "utopia:font", textScale: "utopia:textScale", lang: "utopia:lang" } as const;
export const RULES = (ws: string) => `utopia:rules:${ws}`, NOTED = (ws: string) => `utopia:ruled:${ws}`, HELD = "utopia:held";
const word = (x: unknown): x is string => typeof x === "string", words = (x: unknown) => Array.isArray(x) && x.every((y) => word(y) && y);
const CHECK: Record<keyof Limits, (v: unknown) => boolean> = {
  scope: (v) => v === "all" || v === "workspace", apps: words, deny: words, hosts: words, ai: words, sources: words, one: word, publish: (v) => v === true, quiet: (v) => v === true, plain: (v) => v === true,
  look: (v) => !!v && typeof v === "object" && Object.entries(v).every(([k, x]) => Object.hasOwn(LOOK_KEYS, k) && word(x) && /^[\w-]{1,24}$/.test(x)),
};
/** Why these are not limits, or "". */
export function limitsProblem(l: unknown): string {
  const bad = Object.entries(l ?? {}).find(([k, v]) => !Object.hasOwn(CHECK, k) || !CHECK[k as keyof Limits](v))?.[0];
  if (bad || !(l as Limits)?.scope) return `"${bad ?? "scope"}" isn't a limit this Utopia knows`;
  const { scope, ...rest } = l as Limits;
  return scope !== "all" && Object.keys(rest).some((k) => !["apps", "deny", "hosts", "ai", "publish"].includes(k)) ? "That limit is for the whole of Utopia, not for some apps" : "";
}

const seen = new Map<string, { raw: string; kept: Kept | null }>();
export const textsOf = (k: Kept): Rules[] => [k.rules, ...(k.also ?? [])];
const sound = (k: Kept | null) => !!k?.rules && word(k.owner) && (k.also === undefined || Array.isArray(k.also)) && textsOf(k).every((r) => !!r && verify(r) === k.owner && words(r.holds) && !limitsProblem(r.limits));
export const noted = (ws: string): Noted | undefined => { const n = readJson<Noted | null>(NOTED(ws), null); return n && Number.isFinite(n.n) && words(n.had) && words(n.own) ? n : undefined; };
/** What is kept for one workspace: undefined when it isn't managed here, null when it can't be trusted (damaged or changed). */
export function kept(ws: string): Kept | null | undefined {
  const raw = ls()?.getItem(RULES(ws));
  if (raw == null) return ls()?.getItem(NOTED(ws)) == null ? undefined : null;
  const hit = seen.get(ws);
  if (hit?.raw === raw) return hit.kept;
  const k = tryParse<Kept | null>(raw, null), good = sound(k) ? k : null;
  seen.set(ws, { raw, kept: good });
  return good;
}
/** The workspaces with rules here, found by the rules themselves: a damaged list of workspaces frees none. Looked up once, then `ruleKept` says which came. */
let ids: Set<string> | undefined;
const found = () => { const s = ls(), pre = [RULES(""), NOTED("")]; return (ids ??= new Set(Array.from({ length: s?.length ?? 0 }, (_, i) => s.key(i) ?? "").flatMap((k) => pre.filter((p) => k.startsWith(p)).map((p) => k.slice(p.length))))); };
export const ruleKept = (ws: string) => void found().add(ws);
export const managedIn = (): string[] => { const l = readJson<unknown>("utopia:wsIds", []); return [...new Set([...(Array.isArray(l) ? l.filter(word) : []), ...found()])].filter((ws) => kept(ws) !== undefined); };
export const recorded = (ws: string): string[] | undefined => { const a = readJson<{ apps?: unknown } | null>(`utopia:ws:${ws}`, null)?.apps; return Array.isArray(a) ? a.filter(word) : undefined; };
/** The workspace's apps here: those its record names, those its owner signed and those that once were its own here (one taken out of it doesn't turn into Personal's), without the person's own under the same id. */
export function appsOf(ws: string): string[] {
  const k = kept(ws), rec = recorded(ws);
  if (k === undefined) return rec ?? [];
  const n = noted(ws), signed = k ? textsOf(k).flatMap((r) => r.holds) : [];
  return n ? [...new Set([...(rec ?? []), ...n.had, ...signed])].filter((a) => !n.own.includes(a)) : (rec ?? signed);
}
/** Those whose rules count; while managing is switched off none do, and what is kept stays. */
export const ruling = () => (isOn("managed") ? managedIn() : []);
/** The limits that hold for `app` (none given: for Utopia itself). Without a manager they hold for the workspace's own apps only. */
export const limitsFor = (app?: string) => ruling().flatMap((ws) => { const k = kept(ws); return k && ((!k.free && k.rules.limits.scope === "all") || (app && appsOf(ws).includes(app))) ? textsOf(k).map((r) => r.limits) : []; });

/** A device locked as lost, by one of its person's others. */
export type HeldBy = { by: string; at: number; /** being erased: it goes on at the next start */ erase?: true;
  /** the workspace whose owner did it; none: one of the person's own devices */ ws?: string; /** an erase that waits: for a second yes, for `days` more, or for someone here to answer */ why?: "confirm" | "waits" | "unlock" | "only"; days?: number;
  /** who else holds it: each lifts its own lock only */ also?: HeldBy[] };
export const heldRaw = () => readJson<HeldBy | null>(HELD, null) ?? (ls()?.getItem(HELD) ? { by: "", at: 0 } : null);
/** Whether this lock counts: an erase that waits (`why`) and a plain lock each have their switch; an erase that has begun goes to its end, for the keys are gone. */
const stands = (h: HeldBy) => !!h.erase || isOn(h.why ? "erase" : "managed");
export function heldBy(): HeldBy | null {
  const h = heldRaw();
  if (!h || [h, ...(h.also ?? [])].every(stands)) return h;
  const [first, ...also] = [{ ...h, also: undefined }, ...(h.also ?? [])].filter(stands);
  return first ? { ...first, ...(also.length && { also }) } : null;
}

/** Whether this device has asked a workspace's group since it got this database: a backup of a phone brings back the database, never that. native/asked.ts answers, on every
 * platform, and comes with the library (device/nativeExports.ts); before it is there nobody was asked, so a start without a layout is shut and no platform is guessed here. */
export const heardHere = { has: (_ws: string): boolean => false, /** can't be known yet: the phone wasn't unlocked since it started */ unsure: () => false, add: (_ws: string) => {} };
/** Somebody manages this workspace here and this phone hasn't asked them yet, also where its person had gone on without them: that lies in the backup too, and the owner may be back. */
export const unheard = (ws: string): boolean => ruling().includes(ws) && !heardHere.has(ws);
/** The same of an app's workspace: nothing of the app is sent, taken or recorded before (shareRounds.ts waits, runner/track.ts). */
export const unasked = (app: string): boolean => ruling().some((ws) => unheard(ws) && appsOf(ws).includes(app));

/** May this app open or run here? Utopia's own screens always may, so that a person can see the rules and leave. */
export const mayOpen = (app: string): boolean => isOurs(app) || (!heldBy() && ruling().every((ws) => (kept(ws) && !kept(ws)!.shut && heardHere.has(ws)) || !appsOf(ws).includes(app)) && limitsFor(app).every((l) => !l.apps || l.apps.includes(app) || l.one === app));
/** The one app Utopia shows, once it is on this device. */
export const ruledApp = (): string | null => limitsFor().find((l) => l.one && ls().getItem(`utopia:pkg:${l.one}`) != null)?.one ?? null;
/** Every list of this kind that holds for `app`: an address has to be in all of them, a permission in none. */
export const ruleLists = (k: Lists, app?: string): string[][] => limitsFor(app).flatMap((l) => (l[k] ? [l[k]] : []));
setRules(ruleLists);

const told = new Set<() => void>();
/** What the system holds outside Utopia (phone search, reminders) follows when rules come or go, or the device is locked or opened. */
export const onRules = (f: () => void) => (told.add(f), () => void told.delete(f));
export const rulesChanged = () => told.forEach((f) => f());
