// Play together live (docs/decisions/0032-play-together-live.md): a screen (the host) and any number of controllers (players) joined by WebRTC data channels in a star.
// The relay's /signal mailbox only introduces them, and it can't read what it carries: the room id is a hash of the code, and every offer, answer and name is sealed with a key from the code.
// Pure of the browser: `rtc` (RTCPeerConnection) and `mail` are passed in, so tests run with fakes. The wire format below is the contract `game.live` (a watch companion speaks it too).
import { sha256 } from "@noble/hashes/sha2.js";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { z } from "zod";
import { newLiveCode, parseLive, showCode } from "@utopia/runtime/session/invite";
import { admitted, append, left, type Members, type SessionEvent } from "@utopia/runtime/session/session";
import { open, seal } from "@utopia/runtime/session/sync";
import { netFetch } from "@utopia/net/fetch";
import { UserError } from "@utopia/util/say";
const fetch = netFetch("live", { gate: "relays" });

export const MSG_MAX = 8192; // bytes of one message, either way
export const PLAYERS = 16; // people in a room by default
export const PLAYERS_MAX = 32;
export const NAME_MAX = 24;
const CONNECT_MS = 15_000;
export const NO_ROUTE = "Couldn't connect directly. Both devices need to be on the same Wi-Fi or the same Tailscale network.";

// ---- the code and how a code is read are the one invite's (invite.ts)
export { newLiveCode, parseLive, showCode };
const utf8 = (s: string) => new TextEncoder().encode(s);
/** What the relay sees instead of the code. */
export const roomOf = (code: string) => shaHex(utf8(`utopia-live/room/${code}`), 32);
const keyOf = (code: string) => sha256(utf8(`utopia-live/key/${code}`));
/** A name as plain text: no control or direction-changing characters, at most 24. */
export const cleanName = (s: unknown) => String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, "").trim().slice(0, NAME_MAX) || "Player";

/** Messages per second (and a burst of twice that): true while there is room. */
export const bucket = (rate: number, now = () => Date.now()) => {
  let tokens = rate * 2, last = now();
  return () => {
    const t = now();
    tokens = Math.min(rate * 2, tokens + ((t - last) / 1000) * rate);
    last = t;
    return tokens >= 1 && ((tokens -= 1), true);
  };
};

// ---- the wire format (contract game.live): one JSON object a message, `v: 1`, a kind `k`. Unknown fields are dropped; a newer kind is ignored.
const num = z.number().finite(), unit = num.min(0).max(1), tok = z.string().regex(/^[\w-]{1,16}$/);
/** What a controller shows: parts a game may combine. The host decides, and drops input outside it. */
export const layoutSchema = z.object({
  title: z.string().max(60).optional(),
  dpad: z.boolean().optional(),
  buttons: z.array(z.object({ id: tok, label: z.string().max(12) })).max(6).optional(),
  tap: z.boolean().optional(),
  pick: z.array(z.object({ id: tok, label: z.string().max(24).optional(), x: unit.optional(), y: unit.optional(), c: z.int().min(0).max(7).optional(), off: z.boolean().optional() })).max(100).optional(),
  tilt: z.boolean().optional(),
  motion: z.boolean().optional(),
  hr: z.boolean().optional(),
});
export type Layout = z.infer<typeof layoutSchema>;
const head = { v: z.literal(1), ms: num };
const from = <K extends string, S extends z.ZodRawShape>(k: K, shape: S) => z.object({ ...head, src: z.enum(["phone", "watch"]).optional(), k: z.literal(k), ...shape });
/** From a player to the host. `ms` is the sender's clock in milliseconds; `src` says a watch sent it. */
export const toHost = z.discriminatedUnion("k", [
  from("btn", { id: tok, d: z.union([z.literal(0), z.literal(1)]) }), // d-pad (up, down, left, right) and buttons; 1 down, 0 up
  from("tap", { x: unit, y: unit }),
  from("pick", { id: tok }),
  from("tilt", { a: num, b: num, g: num }), // DeviceOrientation: alpha, beta, gamma, degrees
  from("motion", { ax: num, ay: num, az: num, rx: num, ry: num, rz: num }), // DeviceMotion: m/s², deg/s
  from("hr", { bpm: z.int().min(20).max(260) }),
  from("say", { d: z.json() }),
  from("ping", {}),
]);
const host2 = <K extends string, S extends z.ZodRawShape>(k: K, shape: S) => z.object({ v: z.literal(1), k: z.literal(k), ...shape });
/** From the host to a player. */
export const toPlayer = z.discriminatedUnion("k", [
  host2("layout", { layout: layoutSchema }),
  host2("players", { you: z.string().max(40), list: z.array(z.object({ id: z.string().max(40), name: z.string().max(NAME_MAX), seat: z.int().min(0).max(PLAYERS_MAX - 1) })).max(PLAYERS_MAX) }),
  host2("tell", { d: z.json() }),
  host2("bye", { why: z.string().max(120) }),
  host2("pong", { ms: num }),
]);
export const liveMessage = z.union([toHost, toPlayer]);
export type FromPlayer = z.infer<typeof toHost>;
export type FromHost = z.infer<typeof toPlayer>;
/** What a controller may send, as a game or a controller page writes it (the stamps are added). */
export type Input = z.input<typeof toHost> extends infer T ? (T extends unknown ? Omit<T, "v" | "ms"> : never) : never;
export type Player = { id: string; name: string; seat: number };

const DIRS = ["up", "down", "left", "right"];
/** Is this input one the layout asked for? */
export function fits(l: Layout, m: FromPlayer): boolean {
  switch (m.k) {
    case "btn": return !!l.buttons?.some((b) => b.id === m.id) || (!!l.dpad && DIRS.includes(m.id));
    case "tap": return !!l.tap;
    case "pick": return !!l.pick?.some((p) => p.id === m.id && !p.off);
    case "tilt": return !!l.tilt;
    case "motion": return !!l.motion;
    case "hr": return !!l.hr;
    default: return true; // say, ping
  }
}
export const PAD: Layout = { dpad: true, buttons: [{ id: "a", label: "A" }, { id: "b", label: "B" }] };

// ---- the mailbox (the relay's /signal route) and the loop that reads it
export type Letter = { n: number; from: string; blob: string };
export type Mail = {
  /** The host makes the room (and keeps it alive). */
  make(): Promise<void>;
  post(box: string, from: string, blob: string): Promise<void>;
  /** Letters after `after`, waiting a while for one; [] when nothing came. */
  poll(box: string, after: number): Promise<Letter[]>;
};
/** An error from the mailbox: `gone` when the room isn't there (a wrong code, or a relay without /signal). */
export class MailError extends Error { constructor(msg: string, readonly gone = false) { super(msg); } }
export function httpMail(relay: string, code: string, f: typeof fetch = (...a) => fetch(...a), wait = 20_000): Mail {
  const base = `${relay.replace(/\/$/, "")}/signal/${roomOf(code)}`;
  const go = async (path: string, init?: RequestInit) => {
    let r: Response;
    try { r = await f(base + path, init); } catch { throw new MailError("Couldn't reach the relay"); }
    if (r.status === 404) throw new MailError("No game is waiting under that code", true);
    if (!r.ok) throw new MailError(r.headers.get("x-relay-error") || `The relay said ${r.status}`);
    return r;
  };
  return {
    make: async () => void (await go("", { method: "PUT" })),
    post: async (box, from, blob) => void (await go(`/${box}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from, blob }) })),
    poll: async (box, after) => ((await (await go(`/${box}?after=${after}&wait=${wait}`)).json()) as { msgs: Letter[] }).msgs,
  };
}
import { sleep } from "@utopia/util/time";
async function pump(mail: Mail, box: string, on: (l: Letter) => void, alive: () => boolean, gone: (e: MailError) => void) {
  let after = 0, bad = 0;
  while (alive()) {
    try {
      for (const l of await mail.poll(box, after)) { after = Math.max(after, l.n); on(l); }
      bad = 0;
    } catch (e) {
      if (e instanceof MailError && e.gone) return gone(e);
      if (++bad > 30) return gone(e as MailError);
      await sleep(Math.min(1000 * bad, 5000));
    }
  }
}
const sealed = (key: Uint8Array, blob: string): Record<string, unknown> | null => { try { const v = open(key, blob); return v && typeof v === "object" ? (v as Record<string, unknown>) : null; } catch { return null; } };
/** Waits for the browser to list its candidates (no STUN: it is instant), but not forever. */
const gathered = (pc: RTCPeerConnection, ms = 3000) => new Promise<void>((ok) => {
  if (pc.iceGatheringState === "complete") return ok();
  const t = setTimeout(ok, ms);
  pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && (clearTimeout(t), ok()));
});
export type Rtc = new (cfg?: RTCConfiguration) => RTCPeerConnection;
const text = (m: unknown) => JSON.stringify(m);

// ---- the host: the screen
export type HostEvent =
  | { e: "ask"; id: string; name: string } // someone wants in: approve(id) or deny(id)
  | { e: "join"; player: Player }
  | { e: "leave"; player: Player; why: string }
  | { e: "fail"; id: string; name: string; why: string } // never connected
  | { e: "input"; from: Player; m: FromPlayer };
export type HostOptions = { mail: Mail; rtc: Rtc; code: string; on: (e: HostEvent) => void; layout?: Layout; max?: number; ice?: RTCIceServer[]; rate?: number; now?: () => number };
type Peer = { id: string; name: string; seat: number; pc: RTCPeerConnection; dc?: RTCDataChannel; open: boolean; take: () => boolean; bad: number; layout?: Layout; timer?: ReturnType<typeof setTimeout> };

export async function host(o: HostOptions) {
  const key = keyOf(o.code), max = Math.max(1, Math.min(o.max ?? PLAYERS, PLAYERS_MAX));
  const asks = new Map<string, string>(), peers = new Map<string, Peer>();
  let layout = o.layout ?? PAD, closed = false, members: Members = {}, log: SessionEvent[] = []; // the room is a session (session.ts): its roster and its event log
  const note = (by: string, kind: string, data = "") => void (log = append(log, by, kind, data, o.now?.()));
  await o.mail.make();
  const tell = (to: string, m: Record<string, unknown>) => o.mail.post(to, "h", seal(key, m)).catch(() => undefined);
  const who = (p: Peer): Player => ({ id: p.id, name: p.name, seat: p.seat });
  const players = () => [...peers.values()].filter((p) => p.open).map(who).sort((a, b) => a.seat - b.seat);
  const put = (p: Peer, m: FromHost) => { if (p.dc?.readyState === "open") p.dc.send(text(m)); };
  const all = (m: FromHost) => peers.forEach((p) => put(p, m));
  const roster = () => peers.forEach((p) => p.open && put(p, { v: 1, k: "players", you: p.id, list: players() }));
  const drop = (p: Peer, why: string) => {
    if (peers.get(p.id) !== p) return;
    const was = p.open;
    peers.delete(p.id);
    clearTimeout(p.timer);
    p.open = false;
    const shut = () => { try { p.pc.close(); } catch { /* already closed */ } };
    if (was) { put(p, { v: 1, k: "bye", why }); setTimeout(shut, 200); } else shut(); // the goodbye needs a moment to leave before the connection goes
    if (was) note(p.id, "leave", why);
    o.on(was ? { e: "leave", player: who(p), why } : { e: "fail", id: p.id, name: p.name, why });
    roster();
  };
  const onMessage = (p: Peer, data: unknown) => {
    if (!p.take()) return; // too fast: dropped
    const strike = () => void (++p.bad >= 20 && drop(p, "Too many bad messages"));
    if (typeof data !== "string" || data.length > MSG_MAX) return strike();
    let raw: unknown;
    try { raw = JSON.parse(data); } catch { return strike(); }
    const m = toHost.safeParse(raw);
    if (!m.success) return strike();
    p.bad = 0;
    if (m.data.k === "ping") return put(p, { v: 1, k: "pong", ms: m.data.ms });
    if (!fits(p.layout ?? layout, m.data)) return;
    if (["btn", "tap", "pick", "say"].includes(m.data.k) && !(m.data.k === "btn" && !m.data.d)) note(p.id, m.data.k, JSON.stringify(m.data)); // a button going up, and the stream of tilt and motion, are not events
    o.on({ e: "input", from: who(p), m: m.data });
  };
  const approve = async (id: string) => {
    const name = asks.get(id);
    if (name === undefined || closed) return;
    asks.delete(id);
    members = admitted(members, id, { role: "player", key: id, name });
    const pc = new o.rtc({ iceServers: o.ice ?? [] }), dc = pc.createDataChannel("live", { ordered: false });
    const seat = [...Array(PLAYERS_MAX).keys()].find((i) => ![...peers.values()].some((q) => q.seat === i))!;
    const p: Peer = { id, name, seat, pc, dc, open: false, take: bucket(o.rate ?? 120, o.now), bad: 0 };
    peers.set(id, p);
    p.timer = setTimeout(() => { p.timer = undefined; if (!p.open) drop(p, NO_ROUTE); }, CONNECT_MS);
    dc.onopen = () => {
      clearTimeout(p.timer);
      p.timer = undefined;
      p.open = true;
      note(id, "join", name);
      o.on({ e: "join", player: who(p) });
      put(p, { v: 1, k: "layout", layout: p.layout ?? layout });
      roster();
    };
    dc.onmessage = (ev) => onMessage(p, ev.data);
    dc.onclose = () => drop(p, "Disconnected");
    pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" || pc.connectionState === "closed") drop(p, p.open ? "Disconnected" : NO_ROUTE); };
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    await tell(id, { k: "offer", sdp: pc.localDescription!.sdp });
  };
  const hear = async (l: Letter) => {
    const m = sealed(key, l.blob);
    if (!m || !/^[0-9a-f]{16}$/.test(l.from)) return;
    if (m.k === "hello" && !peers.has(l.from) && !asks.has(l.from)) {
      if (peers.size + asks.size >= max) return void (await tell(l.from, { k: "no", why: "This room is full." }));
      const name = cleanName(m.name);
      asks.set(l.from, name);
      o.on({ e: "ask", id: l.from, name });
    } else if (m.k === "answer" && typeof m.sdp === "string") {
      const p = peers.get(l.from);
      if (p && !p.pc.remoteDescription) await p.pc.setRemoteDescription({ type: "answer", sdp: m.sdp }).catch(() => drop(p, NO_ROUTE));
    }
  };
  void pump(o.mail, "h", (l) => void hear(l), () => !closed, () => !closed && peers.forEach((p) => drop(p, "The relay went away")));
  return {
    approve,
    deny(id: string) { if (asks.delete(id)) void tell(id, { k: "no", why: "The host said no." }); },
    asking: () => [...asks].map(([id, name]) => ({ id, name })),
    players,
    /** Private JSON to one player, or to everyone. */
    send(d: unknown, to?: string) {
      const m: FromHost = { v: 1, k: "tell", d: d as never };
      if (text(m).length > MSG_MAX) throw new UserError("That message is over 8 KB");
      if (to) { const p = peers.get(to); if (!p) throw new UserError("That player isn't here"); put(p, m); } else all(m);
    },
    /** What controllers show, for one player or (and for whoever joins next) everyone. */
    layout(l: Layout, to?: string) {
      const v = layoutSchema.parse(l), m: FromHost = { v: 1, k: "layout", layout: v };
      if (text(m).length > MSG_MAX) throw new UserError("That layout is over 8 KB");
      if (to) { const p = peers.get(to); if (!p) throw new UserError("That player isn't here"); p.layout = v; put(p, m); } else { layout = v; peers.forEach((p) => (p.layout = undefined)); all(m); }
    },
    kick: (id: string) => { const p = peers.get(id); if (p) drop(p, "The host removed you"); asks.delete(id); members = left(members, id); },
    /** The room's roster and its event log, as any session's. */
    members: () => members,
    log: () => log,
    close() {
      closed = true;
      peers.forEach((p) => drop(p, "The host closed the room"));
      asks.forEach((_, id) => void tell(id, { k: "no", why: "The host closed the room." }));
      asks.clear();
    },
  };
}
export type Host = Awaited<ReturnType<typeof host>>;

// ---- a player: a controller (or a game that plays in another game's room)
export type GuestEvent =
  | { e: "wait" } // asked, not yet let in
  | { e: "connecting" }
  | { e: "open"; id: string }
  | { e: "layout"; layout: Layout }
  | { e: "players"; you: string; list: Player[] }
  | { e: "tell"; d: unknown }
  | { e: "rtt"; ms: number }
  | { e: "end"; why: string }; // refused, closed or lost: nothing more will come
export type GuestOptions = { mail: Mail; rtc: Rtc; code: string; name: string; on: (e: GuestEvent) => void; ice?: RTCIceServer[]; clock?: () => number };

export async function join(o: GuestOptions) {
  const key = keyOf(o.code), id = bytesToHex(randomBytes(8)), clock = o.clock ?? (() => (typeof performance !== "undefined" ? performance.timeOrigin + performance.now() : Date.now()));
  let pc: RTCPeerConnection | undefined, dc: RTCDataChannel | undefined, done = false, timer: ReturnType<typeof setTimeout> | undefined;
  const end = (why: string) => { if (done) return; done = true; clearTimeout(timer); try { pc?.close(); } catch { /* already closed */ } o.on({ e: "end", why }); };
  await o.mail.post("h", id, seal(key, { k: "hello", name: cleanName(o.name) })); // a MailError "No game is waiting…" lands with the caller
  o.on({ e: "wait" });
  const answer = async (sdp: string) => {
    o.on({ e: "connecting" });
    pc = new o.rtc({ iceServers: o.ice ?? [] });
    timer = setTimeout(() => !dc && end(NO_ROUTE), CONNECT_MS);
    pc.ondatachannel = (ev) => {
      dc = ev.channel;
      dc.onopen = () => { clearTimeout(timer); o.on({ e: "open", id }); };
      dc.onclose = () => end("Disconnected");
      dc.onmessage = (m) => {
        let raw: unknown;
        try { raw = typeof m.data === "string" && m.data.length <= MSG_MAX ? JSON.parse(m.data) : null; } catch { return; }
        const r = toPlayer.safeParse(raw);
        if (!r.success) return;
        const v = r.data;
        if (v.k === "layout") o.on({ e: "layout", layout: v.layout });
        else if (v.k === "players") o.on({ e: "players", you: v.you, list: v.list });
        else if (v.k === "tell") o.on({ e: "tell", d: v.d });
        else if (v.k === "pong") o.on({ e: "rtt", ms: Math.max(0, clock() - v.ms) });
        else end(v.why);
      };
    };
    pc.onconnectionstatechange = () => { if (pc!.connectionState === "failed") end(dc ? "Disconnected" : NO_ROUTE); };
    await pc.setRemoteDescription({ type: "offer", sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    await o.mail.post("h", id, seal(key, { k: "answer", sdp: pc.localDescription!.sdp }));
  };
  void pump(o.mail, id, (l) => {
    const m = sealed(key, l.blob);
    if (l.from !== "h" || !m) return;
    if (m.k === "offer" && typeof m.sdp === "string" && !pc) void answer(m.sdp).catch(() => end(NO_ROUTE));
    else if (m.k === "no") end(String(m.why ?? "The host said no.").slice(0, 120));
  }, () => !done, (e) => end(e.message));
  return {
    id,
    /** Sends an input, stamped with this device's clock; false when it isn't open or isn't valid. */
    send(m: Input): boolean {
      if (dc?.readyState !== "open") return false;
      const v = toHost.safeParse({ v: 1, ms: clock(), ...m });
      if (!v.success) return false;
      dc.send(text(v.data));
      return true;
    },
    close: () => end("You left"),
  };
}
export type Guest = Awaited<ReturnType<typeof join>>;
