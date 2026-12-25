import { library } from "./device";
import { plan } from "./backups";
import { takeLog, type LogEntry, type LogFrom } from "./deviceLog";
import type { Limits, Rules } from "@utopia/net/rules";
import { managers } from "@utopia/net/manage";
import { diag } from "@utopia/sync/syncStatus";
import { isOn } from "@utopia/util/switches";
import { w } from "@utopia/util/say";

/**
 * What Settings › Devices needs from the sync chain (ADR 0172): the managed devices, and orders to them and to one's own. deskHere.ts hands it over. `ws` "" is one's own devices.
 */
export type Problem = "sync" | "backup" | "rules";
/** What a device tells its owner: numbers and one problem from the list, never an app's name or anything of Personal. */
export type Report = { version: string; synced?: number; backup?: number; unsent: number; problem?: Problem; /** its person went on without a manager */ free?: true };
export type Managed = { id: string; ws: string; name: string; group?: string; seen?: number; report?: Report; /** the last order that counts, and only what the device itself said about it (`did`, "" until then); `done`: it says it did it */ order?: Ordered; /** removed, its erase not answered yet */ gone?: true; /** let in, its person hasn't agreed yet */ joining?: true; /** on a Utopia before 2.8.8 */ old?: boolean };
export type Order = "lock" | "unlock" | "erase";
export type Ordered = { what: Order; done: boolean; at?: number; by?: string; did?: string; days?: number; why?: string; left?: string[]; sealed?: number; lost?: number; files?: number; /** published pages that may still be public */ pages?: number; searchUnconfirmed?: boolean };
export type Group = { ws: string; id: string; name: string; limits: Limits };
export type Desk = {
  /** The workspaces whose owner's key is on this device: the only ones managed from here. */
  places(): { ws: string; name: string }[];
  devices(): Managed[];
  groups(ws: string): Group[];
  saveGroup(g: Group): Promise<unknown>;
  /** Devices that asked through a group's QR: their number is compared before they are let in. */
  asking(ws: string): { id: string; name: string; number: string; group: string }[];
  letIn(d: { ws: string; id: string }): Promise<unknown>;
  /** A link to show as a QR: whoever opens it asks to join this group. */
  invite(ws: string, group: string): Promise<string>;
  rename(d: { ws: string; id: string }, name: string): Promise<unknown>;
  move(d: { ws: string; id: string }, group: string): Promise<unknown>;
  remove(d: { ws: string; id: string }): Promise<unknown>;
  order(d: { ws: string; id: string }, what: Order): Promise<unknown>;
  /** On a device that asked to join and was approved: the rules it would get. Nothing of the workspace is here before `agree`. */
  asked(): Rules | null;
  agree(yes: boolean): Promise<unknown>;
  /** Seals what was not sent yet to the owner, sends it, and tells them this device left; throws when that could not be done. */
  leave(ws: string): Promise<unknown>;
};
let chain: Desk | null = null;
export const setDesk = (d: Desk | null) => void (chain = d);
export const desk = () => (isOn("managed") || isOn("erase") ? chain : null);

/** This device's report. `unsent`: the caller counts only what is the reader's to know (a workspace's own apps). */
export function myReport(version: string, unsent: number, now = Date.now()): Report {
  const at = diag(), p = plan(), good = p.last?.verified === false ? undefined : p.last?.at;
  const problem: Problem | undefined = managers().some((m) => m.broken || m.twice) ? "rules" : at.err ? "sync" : p.every !== "off" && (!!p.fail || now - (good ?? 0) > 14 * 864e5) ? "backup" : undefined;
  return { version, ...(at.ok && { synced: at.ok }), ...(good && { backup: good }), unsent, ...(problem && { problem }) };
}
const SAID: Partial<Record<LogEntry["did"], (e: LogEntry) => string>> = {
  locked: (e) => w("{device} was locked", { device: e.device.name }), unlocked: (e) => w("{device} was unlocked", { device: e.device.name }),
  erased: (e) => w("{device} is being erased", { device: e.device.name }), left: (e) => w("{device} left", { device: e.device.name }),
};
/** Takes the history other devices sent and says at once, in the inbox, when one of the person's own was locked, unlocked or erased, by which device, and when a managed one left. */
export function heardLog(raw: unknown, from: LogFrom): LogEntry[] {
  const fresh = takeLog(raw, from);
  for (const e of fresh) if (e.ws ? e.did === "left" : e.did in SAID) library.note({ app: "utopia", key: `device:${e.id}`, title: SAID[e.did]!(e), body: e.ws ? w("Its data of your workspace is gone from it.") : e.did === "locked" ? w("From {name}. If that wasn't you, unlock it in Settings › Devices.", { name: e.by.name }) : w("From {name}. If that wasn't you, remove that device in Settings › Devices.", { name: e.by.name }) });
  return fresh;
}
