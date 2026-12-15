import { CAP_NAME } from "../capabilities";
import { NATIVE, type Permission } from "./package";
import { permAllowed } from "./policy";
import { w } from "./say";
import { saveFailed } from "../sync/storage";

// Per-device, never in a sync snapshot or backup (like consent): which declared permissions you switched off per app, and a value-free use log.
const ls = () => globalThis.localStorage, LOG = "utopia:uselog", MAX = 500, WEEK = 7 * 86_400_000;
const denyKey = (id: string) => `utopia:deny:${id}`;
const read = <T,>(k: string): T | null => {
  try {
    return JSON.parse(ls().getItem(k) ?? "") as T;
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

const offKey = (id: string) => `utopia:nolink:${id}`;
/** Per device: the "app/key" links an app's reads are switched off for (default on). */
export const links = {
  off: (reader: string): string[] => read<string[]>(offKey(reader)) ?? [],
  isOff: (reader: string, link: string) => links.off(reader).includes(link),
  set: (reader: string, link: string, on: boolean) => {
    const rest = links.off(reader).filter((l) => l !== link), next = on ? rest : [...rest, link];
    if (next.length) put(offKey(reader), next);
    else ls().removeItem(offKey(reader));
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
  denied: (id: string): string[] => read<string[]>(denyKey(id)) ?? [],
  isDenied: (id: string, perm: string) => perms.denied(id).includes(perm),
  /** Switch one permission off or on for an app; no denials left removes the key. */
  allow: (id: string, perm: string, on: boolean) => {
    const rest = perms.denied(id).filter((p) => p !== perm), next = on ? rest : [...rest, perm];
    if (next.length) put(denyKey(id), next);
    else ls().removeItem(denyKey(id));
    put(AUDIT, [{ app: id, perm, on, at: Date.now() }, ...audit()].slice(0, MAX * 2));
  },
  /** Newest first, no arguments or values. */
  uses: (): Use[] => read<Use[]>(LOG) ?? [],
  /** Uses of each permission by an app in the last week. */
  week: (id: string, now = Date.now()): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const u of perms.uses()) if (u.app === id && now - u.at < WEEK) out[u.perm] = (out[u.perm] ?? 0) + 1;
    return out;
  },
};

/** Removing an app forgets its denials, link switches and use log. */
export const forget = (id: string) => {
  ls().removeItem(denyKey(id));
  ls().removeItem(offKey(id));
  const left = audit().filter((c) => c.app !== id);
  if (left.length) put(AUDIT, left);
  else ls().removeItem(AUDIT);
  const rest = perms.uses().filter((u) => u.app !== id);
  if (rest.length) put(LOG, rest);
  else ls().removeItem(LOG);
};

const GATED = new Set<string>(Object.values(NATIVE).filter(Boolean) as string[]);
/** The declared permissions a switch can actually stop: the ones native calls need (ai and flows have their own controls). */
export const switchable = (permissions: string[]) => permissions.filter((p) => GATED.has(p));

/** The host's check before a native call: a refusal ("may not use …", to follow the app's name) or null; an allowed call is logged. */
export function checkNative(id: string, kind: string): string | null {
  const perm = NATIVE[kind as keyof typeof NATIVE];
  if (!perm) return null;
  if (!permAllowed(perm)) return `may not use ${perm}: your administrator turned it off`;
  if (perms.isDenied(id, perm)) return `may not use ${perm}: turn it on in Settings`;
  put(LOG, [{ app: id, perm, at: Date.now() }, ...perms.uses()].slice(0, MAX));
  return null;
}

export const NAME: Partial<Record<Permission, string>> = { ...CAP_NAME, ai: "AI", web: "the web", notify: "notifications", biometrics: "biometrics", flows: "flows", nfc: "NFC", files: "files", microphone: "the microphone", camera: "the camera", location: "location", contacts: "contacts", calendar: "the calendar", motion: "motion sensors", share: "sharing", sms: "codes from texts", health: "health data", bluetooth: "Bluetooth", serial: "a USB serial device", background: "background runs" };
export const nameOf = (p: string) => w(NAME[p as Permission] ?? p);
const times = (n: number) => (n === 1 ? w("once") : w("{n} times", { n }));
/** "used the microphone 3 times this week", or "" when nothing was used. */
export const usedThisWeek = (id: string, now = Date.now()) => {
  const used = Object.entries(perms.week(id, now));
  return used.length ? w("used {list} this week", { list: used.map(([p, n]) => `${nameOf(p)} ${times(n)}`).join(", ") }) : "";
};
