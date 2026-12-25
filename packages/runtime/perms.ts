import { CAP_NAME } from "@utopia/capabilities";
import { IMPLIED, gate, NATIVE, type Permission, type UtopiaMeta } from "./package";
import { checkBudget } from "./budget";
import { hostAllowed, permAllowed } from "@utopia/net/egress";
import { isObj } from "@utopia/util/obj";
import { w } from "@utopia/util/say";
import { saveFailed } from "@utopia/net/failed";
import { keygen, keyOf } from "@utopia/spec/sign";
import { auditLog } from "./safety";
import type { Role } from "./session/session";
import { ls } from "@utopia/util/store";
import { release } from "@utopia/util/held";
import { appKeys, isOff, switched, switchedOff } from "@utopia/util/keys";

// Per-device, never in a sync snapshot or backup (like consent): which declared permissions you switched off per app, and a value-free use log.
const LOG = "utopia:uselog", MAX = 500, WEEK = 7 * 86_400_000;
const denyKey = (id: string) => `utopia:deny:${id}`;
const read = <T,>(k: string): T | null => {
  const raw = ls()?.getItem(k); // no localStorage (Node, a worker) reads as no key
  if (raw == null) return null; // no throw for a missing key (PERF1)
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};
const put = (k: string, v: unknown) => {
  try {
    ls().setItem(k, JSON.stringify(v));
  } catch (e) {
    saveFailed(e);
  }
};

/** Told when what an app may read changes (a link switched, an app allowed or not), so what is on screen follows. */
const watching = new Set<() => void>();
export const onAccess = (f: () => void) => (watching.add(f), () => void watching.delete(f));
export const accessChanged = () => watching.forEach((f) => f());

const offKey = (id: string) => `utopia:nolink:${id}`;
/** Per device: the "app/key" links an app's reads are switched off for (default on). */
export const links = {
  off: (reader: string): string[] => switchedOff(ls()?.getItem(offKey(reader))),
  isOff: (reader: string, link: string) => isOff(links.off(reader), link),
  set: (reader: string, link: string, on: boolean) => {
    const next = switched(links.off(reader), link, on);
    if (next.length) put(offKey(reader), next);
    else ls().removeItem(offKey(reader));
    accessChanged();
  },
};

export type Use = { app: string; perm: string; at: number };
/** The permission audit trail (H082): every switch on or off, newest first, kept per device until removed. Value-free. */
export type Change = { app: string; perm: string; on: boolean; at: number };
const AUDIT = "utopia:permaudit";
export const audit = (): Change[] => read<Change[]>(AUDIT) ?? [];
export const auditCsv = () => ["time,app,permission,change", ...audit().map((c) => [new Date(c.at).toISOString(), c.app, c.perm, c.on ? "allowed" : "denied"].join(","))].join("\n");

/** A refusal worth keeping in the audit trail (a pass that was expired, withdrawn, widened or not ours): the same list as a permission switched off. */
export const refused = (app: string, perm: string) => put(AUDIT, [{ app, perm, on: false, at: Date.now() }, ...audit()].slice(0, MAX * 2));

export const perms = {
  denied: (id: string): string[] => switchedOff(ls()?.getItem(denyKey(id))),
  isDenied: (id: string, perm: string) => isOff(perms.denied(id), perm),
  /** Switch one permission off or on for an app; no denials left removes the key. */
  allow: (id: string, perm: string, on: boolean) => {
    const next = switched(perms.denied(id), perm, on);
    if (next.length) put(denyKey(id), next);
    else ls().removeItem(denyKey(id));
    put(AUDIT, [{ app: id, perm, on, at: Date.now() }, ...audit()].slice(0, MAX * 2));
    if (!on) release(id, perm);
  },
  /** Newest first, no arguments or values. */
  uses: (): Use[] => read<Use[]>(LOG) ?? [],
  /** The uses of an app that came back, beside the others'. */
  putBack: (uses: Use[]) => { if (uses.length) put(LOG, [...perms.uses(), ...uses].sort((a, b) => b.at - a.at)); },
  /** Uses of each permission by an app in the last week. */
  week: (id: string, now = Date.now()): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const u of perms.uses()) if (u.app === id && now - u.at < WEEK) out[u.perm] = (out[u.perm] ?? 0) + 1;
    return out;
  },
};

/** Removing an app forgets its own keys that go with it (util/keys.ts) and its use log. */
export const forget = (id: string) => {
  appKeys("dies").forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
  const left = audit().filter((c) => c.app !== id);
  if (left.length) put(AUDIT, left);
  else ls().removeItem(AUDIT);
  const rest = perms.uses().filter((u) => u.app !== id);
  if (rest.length) put(LOG, rest);
  else ls().removeItem(LOG);
};

let gated: Set<string> | undefined; // worked out at first use: while the app loads, package.ts (which this file and it need from each other) may not be ready
const GATED = () => (gated ??= new Set<string>([...(Object.values(NATIVE).filter(Boolean) as string[]), ...IMPLIED]));
/** The declared permissions a switch can actually stop: the ones native calls need (ai and flows have their own controls). */
export const switchable = (permissions: string[]) => permissions.filter((p) => GATED().has(p));

/** The host's check before a native call: a refusal ("may not use …", to follow the app's name) or null; an allowed call is logged. */
export function checkNative(id: string, kind: string): string | null {
  const perm = IMPLIED.has(kind) ? kind : NATIVE[kind as keyof typeof NATIVE];
  if (!perm) return null;
  if (!permAllowed(perm, id)) return `may not use ${perm}: your administrator turned it off`;
  if (perms.isDenied(id, perm)) return `may not use ${perm}: turn it on in Settings`;
  put(LOG, [{ app: id, perm, at: Date.now() }, ...perms.uses()].slice(0, MAX));
  return null;
}

const LINK_SCHEMES = /^(https?|mailto|tel):/i, APP_SCHEMES = /^(https?|mailto|tel|upi):/i; // upi: a pay link an app builds (upiLink)
/** May this address be opened? Web ones also only where the administrator allows. */
function addressRefusal(app: string, url: string, schemes: RegExp): string | null {
  if (!schemes.test(url)) return "may not open that link: only web, mail, phone and pay links open";
  return /^https?:/i.test(url) && !hostAllowed(url, app) ? "may not open that link: your administrator doesn't allow that address" : null;
}
/**
 * The one check before something an app shows or does reaches outside it: a refusal ("may not …", to follow the app's name) or null.
 * `link` is text a person taps. Anything else is a native call: what the app declared (and, for fetch, its hosts), the address it opens,
 * the administrator's policy, the switches in Settings, then the call budget (`tool` calls are exempt). An allowed native call is logged.
 */
export function authorise(app: string, action: string, target: unknown, o: { meta?: UtopiaMeta; tool?: boolean } = {}): string | null {
  const address = () => String((isObj(target) ? target.url : target) ?? "");
  if (action === "link") return addressRefusal(app, address(), LINK_SCHEMES);
  if (!o.meta) return `may not use ${action}: it declares nothing`;
  return gate(o.meta, action, target) ?? (action === "openUrl" ? addressRefusal(app, address(), APP_SCHEMES) : null) ?? checkNative(app, action) ?? checkBudget(app, action, o.tool);
}

export const NAME: Partial<Record<Permission | "paste", string>> = { ...CAP_NAME, ai: "AI", web: "the web", notify: "notifications", biometrics: "biometrics", flows: "flows", nfc: "NFC", files: "files", microphone: "the microphone", camera: "the camera", location: "location", contacts: "contacts", calendar: "the calendar", motion: "motion sensors", share: "sharing", sms: "codes from texts", health: "health data", bluetooth: "Bluetooth", serial: "a USB serial device", background: "background runs", paste: "what you copied" };
export const nameOf = (p: string) => w(NAME[p as Permission] ?? p);
const times = (n: number) => (n === 1 ? w("once") : w("{n} times", { n }));
/** "used the microphone 3 times this week", or "" when nothing was used. */
export const usedThisWeek = (id: string, now = Date.now()) => {
  const used = Object.entries(perms.week(id, now));
  return used.length ? w("used {list} this week", { list: used.map(([p, n]) => `${nameOf(p)} ${times(n)}`).join(", ") }) : "";
};

// ADR 0062 (workspaces) + ADR 0069 (sync v1, the membership log rides the workspace session): who may run which capability in a workspace.
// People sit in groups; a group grants capability patterns ("data.*", "notes.add", "*"; a leading "!" denies and always wins); a device belongs to a
// person and may be limited further. Family and team are just workspaces with groups. A workspace this device holds no record of (Personal) is not gated.
export type Workspace = { id: string; owner: string; groups: Record<string, string[]>; people: Record<string, string[]>; devices: Record<string, { person: string; only?: string[] }>; used?: string[]; /** Its name, and the apps that belong to it (Personal holds the rest): ADR 0062 §3. */ name?: string; apps?: string[]; agents?: Record<string, AgentMember>; /** Shared with other people (ADR 0167): this person's role, on every device of theirs, and the owner's key. Who is in is the share's own list. */ share?: { role: Role; owner: string } };
/** An agent in a workspace (RELEASE-2.7 §16): its own identity (`key` is the public half of its token; the token itself is shown once and never kept), the capabilities it is granted ("!" denies), its own daily budget. */
export type AgentMember = { name: string; key: string; grants: string[]; budget?: { callsPerDay?: number }; /** Paused: its token and its schedules do nothing until it is switched back on. */ paused?: boolean; at: number };
const WS_IDS = "utopia:wsIds", WS_LEFT = "utopia:wsLeft", wsKey = (id: string) => `utopia:ws:${id}`;
/** The workspaces held here; a list that can't be read is made again from the records. */
const wsIds = (): string[] => {
  const l = read<string[]>(WS_IDS), s = ls();
  return l ?? (s?.getItem(WS_IDS) == null ? [] : Array.from({ length: s.length }, (_, i) => s.key(i) ?? "").filter((k) => k.startsWith(wsKey(""))).map((k) => k.slice(wsKey("").length)));
};
export const workspaces = {
  get: (id: string) => read<Workspace>(wsKey(id)),
  set: (w: Workspace) => (put(wsKey(w.id), w), put(WS_IDS, [...new Set([...wsIds(), w.id])])),
  /** Every workspace record this device holds (ADR 0069: they travel in the sync snapshot, so a second device enforces the same people and groups). `was`: as last synced, for one that can't be read. */
  all: (was?: Record<string, Workspace>) => Object.fromEntries(wsIds().flatMap((id) => { const w = read<Workspace>(wsKey(id)) ?? (ls().getItem(wsKey(id)) == null ? undefined : was?.[id]); return w ? [[id, w] as const] : []; })),
  /** Leave: forget the record here for good (a sync from another device does not bring it back). */
  drop: (id: string) => { ls().removeItem(wsKey(id)); put(WS_IDS, wsIds().filter((x) => x !== id)); put(WS_LEFT, [...new Set([...(read<string[]>(WS_LEFT) ?? []), id])]); },
  /** Takes the records another device sent: the one with more members used (invites spent) never loses to an older copy of itself. */
  take: (theirs: unknown) => { if (theirs && typeof theirs === "object") for (const [id, w] of Object.entries(theirs as Record<string, Workspace>)) if (w && w.id === id && !(read<string[]>(WS_LEFT) ?? []).includes(id) && typeof w.owner === "string" && (workspaces.get(id)?.used?.length ?? -1) <= (w.used?.length ?? 0)) workspaces.set(w); },
};
const matches = (pats: string[], cap: string) => pats.some((p) => p === "*" || p === cap || (p.endsWith(".*") && cap.startsWith(p.slice(0, -1))));
/** Does a list of grants cover `cap`? A leading "!" denies and always wins. */
export const grantAllows = (grants: string[], cap: string) => !matches(grants.filter((p) => p[0] === "!").map((p) => p.slice(1)), cap) && matches(grants, cap);
const ASKS: Caller["kind"][] = ["device", "guest", "session", "link", "mcp"];
type Caller = { kind: string; id: string; workspace?: string };

/** Refusal text (to follow nothing: a whole sentence) or null: may this caller run `cap` in its workspace? Local callers (an app, a workflow, the AI, a job) act as the person at this device and are not gated here. */
export function workspaceDeny(caller: Caller, cap: string): string | null {
  const ws = caller.workspace ? workspaces.get(caller.workspace) : null;
  if (!ASKS.includes(caller.kind as never)) return null;
  if (!ws) return caller.workspace && wsIds().includes(caller.workspace) ? w("This workspace's rules can't be read here, so nothing from outside runs in it.") : null; // held but damaged: closed, not open
  const ag = ws.agents?.[caller.id];
  if (ag?.paused) return `${ag.name} is paused here: ask the workspace owner.`;
  if (ag) return grantAllows(ag.grants, cap) ? null : `${ag.name} isn't granted that here: ask the workspace owner.`;
  const dev = ws.devices[caller.id], who = dev?.person ?? caller.id;
  if (who === ws.owner) return null;
  const groups = (ws.people[who] ?? []).flatMap((g) => ws.groups[g] ?? []);
  if (!ws.people[who] || matches(groups.filter((p) => p[0] === "!").map((p) => p.slice(1)), cap) || !matches(groups, cap) || (dev?.only && !matches(dev.only, cap)))
    return `${ws.people[who] ? "Your groups here don't allow that" : "You're not in this workspace"}: ask its owner.`;
  return null;
}

/** Agents in workspaces: add one (its token comes back once), list, remove, find by token, and read its activity (this device's audit trail). */
export const agents = {
  add: (wsId: string, a: { name: string; grants: string[]; budget?: AgentMember["budget"] }, now = Date.now()): { id: string; token: string } => {
    const ws = workspaces.get(wsId);
    if (!ws) throw new Error(`No workspace ${wsId} on this device.`);
    const { secret, key } = keygen(), id = `agent-${key.slice(0, 8)}`;
    workspaces.set({ ...ws, agents: { ...ws.agents, [id]: { name: a.name, key, grants: a.grants, ...(a.budget && { budget: a.budget }), at: now } } });
    return { id, token: secret };
  },
  of: (wsId: string) => Object.entries(workspaces.get(wsId)?.agents ?? {}).map(([id, m]) => ({ id, ...m })),
  /** Change what an agent may do or whether it runs: its grants, its budget, paused. */
  set: (wsId: string, id: string, patch: Partial<Pick<AgentMember, "grants" | "budget" | "paused">>) => { const ws = workspaces.get(wsId), m = ws?.agents?.[id]; if (ws && m) workspaces.set({ ...ws, agents: { ...ws.agents, [id]: { ...m, ...patch } } }); },
  remove: (wsId: string, id: string) => { const ws = workspaces.get(wsId); if (ws?.agents?.[id]) { const { [id]: _, ...rest } = ws.agents; workspaces.set({ ...ws, agents: rest }); } },
  /** Who holds this token, if any agent here does. */
  byToken: (token: string): { ws: string; id: string; member: AgentMember } | null => {
    let key = ""; try { key = keyOf(token); } catch { return null; }
    for (const w of Object.values(workspaces.all())) for (const [id, member] of Object.entries(w.agents ?? {})) if (member.key === key) return { ws: w.id, id, member };
    return null;
  },
  /** What the agent did, newest first (the audit trail keeps the last 200 steps on this device). */
  activity: (id: string) => auditLog().filter((e) => e.who === `agent:${id}` || e.who === `job:agent:${id}`),
};
