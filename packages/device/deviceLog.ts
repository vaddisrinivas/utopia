import { sign, verify, type Signature } from "@utopia/spec/sign";
import { newId } from "@utopia/util/id";
import { ls, readJson, writeJson } from "@utopia/util/store";

/**
 * What happened to a workspace's devices and to one's own (ADR 0172): who did what to which device, and when. Each entry is signed by the device that did it and carries
 * no content: only the names below are taken, so nothing else can travel in it.
 */
export const DID = ["added", "agreed", "removed", "group", "rules", "locked", "unlocked", "erased", "left"] as const;
export type Did = (typeof DID)[number];
type Who = { id: string; name: string };
/** `ws`: the workspace, "" for one's own devices. `to`: the group moved to. */
export type LogEntry = { v: 1; id: string; ws: string; did: Did; device: Who; by: Who; at: number; to?: string; signature?: Signature };
const KEY = "utopia:deviceLog", FELL = "utopia:deviceLogFell", MAX = 100, MAX_OWN = 10, SOON = 6e5;
/** What a member may say, and only about their own device; the rest is the owner's. */
const OWN: Did[] = ["agreed", "left"];
const FIELDS = ["v", "id", "ws", "did", "device", "by", "at", "to", "signature"], text = (x: unknown) => typeof x === "string" && x.length <= 120;
const who = (x: unknown) => !!x && typeof x === "object" && Object.keys(x).every((k) => k === "id" || k === "name") && text((x as Who).id) && text((x as Who).name);
const right = (e: LogEntry) => !!e && typeof e === "object" && e.v === 1 && Object.keys(e).every((k) => FIELDS.includes(k)) && text(e.id) && text(e.ws) && DID.includes(e.did) && who(e.device) && who(e.by) && Number.isFinite(e.at) && (e.to === undefined || text(e.to));

const all = (): LogEntry[] => { const l = readJson<unknown>(KEY, []); return Array.isArray(l) ? (l as LogEntry[]).filter(right) : []; };
/** Each sender has room of their own (what a member says about themselves less), so nobody's entries push out another's. */
const roomOf = (e: LogEntry) => `${e.ws}/${e.by.id}/${OWN.includes(e.did) ? "own" : ""}`;
/** When the newest entry that fell out of each room was made: what is that old isn't new again. */
const fell = (): Record<string, number> => { const f = readJson<unknown>(FELL, {}); return f && typeof f === "object" && !Array.isArray(f) ? (f as Record<string, number>) : {}; };
/** Newest first; the oldest of a sender fall out when their room is full. */
function save(l: LogEntry[]) {
  const n: Record<string, number> = {}, out = fell(), before = JSON.stringify(out);
  const stay = l.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1)).filter((e) => {
    const r = roomOf(e), fits = (n[r] = (n[r] ?? 0) + 1) <= (OWN.includes(e.did) ? MAX_OWN : MAX);
    if (!fits) out[r] = Math.max(out[r] ?? 0, e.at);
    return fits;
  });
  if (JSON.stringify(out) !== before && !writeJson(FELL, out)) return; // first, or what falls out now comes back as news
  writeJson(KEY, stay);
}

/** Writes one down, signed with this device's key, and returns it to send on. */
export function logDevice(e: Pick<LogEntry, "ws" | "did" | "device" | "by" | "to">, secret: string, at = Date.now()): LogEntry {
  const made = sign({ v: 1 as const, id: newId(), at, ...e, device: { id: e.device.id, name: e.device.name.slice(0, 120) }, by: { id: e.by.id, name: e.by.name.slice(0, 120) } }, secret) as LogEntry;
  save([made, ...all()]);
  return made;
}
/** Where entries came from: the workspace ("" is one's own devices), each device's key in the list one trusts, and in a workspace its owner. */
export type LogFrom = { ws: string; keyOf: (id: string) => string | undefined; owner?: string };
/** Whether this sender may say this here: only about the workspace it came in, and in one that isn't theirs only about themselves. */
const allowed = (e: LogEntry, from: LogFrom) => e.ws === from.ws && (!from.ws || e.by.id === from.owner || (OWN.includes(e.did) && e.by.id === e.device.id));
/** Takes entries another device sent: only right ones, signed by the one they name, about what that one may speak of, and not from the future. Returns the new ones. */
export function takeLog(raw: unknown, from: LogFrom, now = Date.now()): LogEntry[] {
  const had = all(), out = fell(), ids = new Set(had.map((e) => e.id));
  const signed = (e: LogEntry) => { const k = from.keyOf(e.by.id); return !!k && verify(e) === k; };
  const fresh = (Array.isArray(raw) ? (raw as LogEntry[]) : []).filter((e) => right(e) && !ids.has(e.id) && e.at <= now + SOON && e.at > (out[roomOf(e)] ?? -Infinity) && allowed(e, from) && signed(e) && !!ids.add(e.id));
  if (fresh.length) save([...fresh, ...had]);
  return fresh;
}
export const deviceLog = (ws: string) => all().filter((e) => e.ws === ws);
/** The workspace left this device: its history goes too. */
export const dropLog = (ws: string) => { 
  const l = all(), rest = l.filter((e) => e.ws !== ws), out = fell(), left = Object.fromEntries(Object.entries(out).filter(([k]) => !k.startsWith(`${ws}/`)));
  if (rest.length < l.length) { if (rest.length) save(rest); else ls().removeItem(KEY); }
  if (Object.keys(left).length < Object.keys(out).length) { if (Object.keys(left).length) writeJson(FELL, left); else ls().removeItem(FELL); }
};
