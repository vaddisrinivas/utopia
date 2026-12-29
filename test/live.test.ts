// Play together live (docs/decisions/0032-play-together-live.md): the code, the sealed introduction, approval, the wire format and a host with several players, over a fake mailbox and a fake RTCPeerConnection.
import { describe, expect, it, vi } from "vitest";
import { LIVE_RATE, bridge } from "../src/games/bridge";
import { liveFor, type LiveUi } from "../src/games/liveHost";
import { read } from "@utopia/runtime/session/invite";
import { seal } from "@utopia/runtime/session/sync";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8 } from "@utopia/util/bytes";
import { bucket, cleanName, fits, host, join, liveMessage, newLiveCode, parseLive, roomOf, showCode, toHost, type GuestEvent, type HostEvent, type Letter, type Mail, MailError } from "@utopia/sync/live";

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => unknown) => { for (let i = 0; i < 200 && !f(); i++) await wait(5); expect(f()).toBeTruthy(); };

/** A mailbox in memory: what the relay's /signal does (no room until the host makes it, a poll waits briefly). */
function fakeMail() {
  const boxes = new Map<string, Letter[]>(), seen: string[] = [];
  let made = false, n = 0;
  const mail: Mail = {
    make: async () => void (made = true),
    post: async (box, from, blob) => { if (!made) throw new MailError("No game is waiting under that code", true); seen.push(blob); boxes.set(box, [...(boxes.get(box) ?? []), { n: ++n, from, blob }]); },
    poll: async (box, after) => { for (let i = 0; i < 20; i++) { const l = (boxes.get(box) ?? []).filter((x) => x.n > after); if (l.length) return l; await wait(5); } return []; },
  };
  return { mail, seen };
}

/** RTCPeerConnection, as far as live.ts uses it: an offer carries an id, an answer to it opens both channels. */
const pairs = new Map<string, FakePC>();
let ids = 0;
const dcInits: (RTCDataChannelInit | undefined)[] = [];
class FakeChannel {
  readyState = "connecting"; onopen: (() => void) | null = null; onclose: (() => void) | null = null; onmessage: ((e: { data: unknown }) => void) | null = null; sent: string[] = [];
  other?: FakeChannel;
  send(d: string) { this.sent.push(d); queueMicrotask(() => this.other?.onmessage?.({ data: d })); }
  close() { if (this.readyState === "closed") return; this.readyState = "closed"; this.onclose?.(); const o = this.other; this.other = undefined; if (o) { o.other = undefined; o.close(); } }
}
class FakePC {
  id = String(++ids); iceGatheringState = "complete"; connectionState = "new"; localDescription: { sdp: string } | null = null; remoteDescription: unknown = null; channel?: FakeChannel;
  ondatachannel: ((e: { channel: FakeChannel }) => void) | null = null; onconnectionstatechange: (() => void) | null = null;
  addEventListener() {}
  createDataChannel(_label?: string, init?: RTCDataChannelInit) { dcInits.push(init); return (this.channel = new FakeChannel()); }
  async createOffer() { pairs.set(this.id, this); return { type: "offer", sdp: this.id }; }
  async createAnswer() { return { type: "answer", sdp: "a" }; }
  async setLocalDescription(d: { sdp: string }) { this.localDescription = d; }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remoteDescription = d;
    if (d.type === "offer") { this.answerTo = pairs.get(d.sdp); return; }
  }
  answerTo?: FakePC;
  close() { this.channel?.close(); }
}
/** The guest side opens once the host has set the answer: wire them as soon as the host holds a remote description. */
function connect(guest: FakePC, hostPc: FakePC) {
  const g = new FakeChannel(), h = hostPc.channel!;
  g.other = h; h.other = g; guest.channel = g;
  guest.ondatachannel?.({ channel: g });
  g.readyState = "open"; h.readyState = "open";
  g.onopen?.(); h.onopen?.();
}
const rtc = FakePC as unknown as new () => RTCPeerConnection;
// the host's setRemoteDescription(answer) is what makes the link in this fake
const origSet = FakePC.prototype.setRemoteDescription;
const guests: FakePC[] = [];
FakePC.prototype.setRemoteDescription = async function (this: FakePC, d: { type: string; sdp: string }) {
  await origSet.call(this, d);
  if (d.type === "offer") guests.push(this);
  if (d.type === "answer") connect(guests.shift()!, this);
};

async function room(code = newLiveCode(), o: { max?: number } = {}) {
  const { mail, seen } = fakeMail(), hostEvents: HostEvent[] = [];
  const h = await host({ mail, rtc, code, on: (e) => hostEvents.push(e), ...o });
  const player = async (name: string) => {
    const events: GuestEvent[] = [];
    const g = await join({ mail, rtc, code, name, on: (e) => events.push(e), clock: () => Date.now() });
    return { g, events };
  };
  return { h, mail, seen, hostEvents, player, code };
}

describe("codes", () => {
  it("a code is 12 characters of an alphabet without I, L, O or U, and shows as 3 groups", () => {
    const c = newLiveCode();
    expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
    expect(showCode(c)).toMatch(/^\w{4}-\w{4}-\w{4}$/);
    expect(new Set(Array.from({ length: 50 }, newLiveCode)).size).toBe(50);
  });
  it("a link or a dashed code reads back; a typo of O, I or L is mended; anything else is not a code", () => {
    const c = "ABCD-EFGH-JKMN";
    expect(parseLive("utopia-live:http://127.0.0.1:8787#ABCD-EFGH-JKMN")).toEqual({ relay: "http://127.0.0.1:8787", code: "ABCDEFGHJKMN" });
    expect(parseLive(c)).toEqual({ relay: "", code: "ABCDEFGHJKMN" });
    expect(parseLive(` utopia-live:${c.toLowerCase()} `)?.code).toBe("ABCDEFGHJKMN");
    expect(parseLive("0123-4567-89AB")).toEqual(parseLive("O123-4567-89AB")); // O is 0
    expect(parseLive("ABCDEFGHJKMN")).toBeNull(); // bare and undashed: could be any word
    expect(parseLive("http://x#ABCD-EFGH-JKMN")).toBeNull();
    expect(parseLive("utopia-live:ABCD-EFGH-JKMU")).toBeNull(); // U is not in the alphabet
    expect(parseLive("utopia-share:{}")).toBeNull();
  });
  it("the relay sees a hash, never the code", () => {
    expect(roomOf("ABCDEFGHJKMN")).toMatch(/^[0-9a-f]{32}$/);
    expect(roomOf("ABCDEFGHJKMN")).not.toContain("ABCD");
  });
  it("a name is plain text of at most 24 characters", () => {
    expect(cleanName("  Sam‮\u0007 ")).toBe("Sam");
    expect(cleanName("x".repeat(80))).toHaveLength(24);
    expect(cleanName("")).toBe("Player");
  });
});

describe("the wire format", () => {
  const ok = { v: 1, ms: 1 };
  it("accepts each input kind and drops what it doesn't know", () => {
    for (const m of [{ k: "btn", id: "a", d: 1 }, { k: "tap", x: 0.5, y: 1 }, { k: "pick", id: "12" }, { k: "tilt", a: 1, b: 2, g: 3 }, { k: "motion", ax: 0, ay: 0, az: 9.8, rx: 0, ry: 0, rz: 0 }, { k: "hr", bpm: 72, src: "watch" }, { k: "say", d: { hi: [1] } }, { k: "ping" }]) expect(toHost.safeParse({ ...ok, ...m }).success, JSON.stringify(m)).toBe(true);
    expect(toHost.parse({ ...ok, k: "btn", id: "a", d: 1, extra: 1 })).not.toHaveProperty("extra");
  });
  it("refuses a bad one: wrong version, out of range, odd ids, an unknown kind", () => {
    for (const m of [{ ...ok, v: 2, k: "ping" }, { ...ok, k: "tap", x: 2, y: 0 }, { ...ok, k: "btn", id: "a b", d: 1 }, { ...ok, k: "btn", id: "a", d: 2 }, { ...ok, k: "hr", bpm: 5 }, { ...ok, k: "tilt", a: NaN, b: 0, g: 0 }, { ...ok, k: "ping2" }, { k: "ping" }]) expect(liveMessage.safeParse(m).success, JSON.stringify(m)).toBe(false);
  });
  it("input outside the layout is not let through", () => {
    const l = { dpad: true, buttons: [{ id: "fire", label: "Fire" }], pick: [{ id: "1" }, { id: "2", off: true }] };
    const m = (x: object) => toHost.parse({ ...ok, ...x });
    expect(fits(l, m({ k: "btn", id: "left", d: 1 }))).toBe(true);
    expect(fits(l, m({ k: "btn", id: "fire", d: 1 }))).toBe(true);
    expect(fits(l, m({ k: "btn", id: "jump", d: 1 }))).toBe(false);
    expect(fits(l, m({ k: "tap", x: 0, y: 0 }))).toBe(false);
    expect(fits(l, m({ k: "pick", id: "1" }))).toBe(true);
    expect(fits(l, m({ k: "pick", id: "2" }))).toBe(false); // off
    expect(fits(l, m({ k: "tilt", a: 0, b: 0, g: 0 }))).toBe(false);
    expect(fits({}, m({ k: "say", d: 1 }))).toBe(true);
  });
  it("a bucket allows a burst of twice the rate, then the rate", () => {
    let t = 0;
    const take = bucket(10, () => t);
    expect(Array.from({ length: 25 }, take).filter(Boolean)).toHaveLength(20);
    t = 1000;
    expect(Array.from({ length: 25 }, take).filter(Boolean)).toHaveLength(10);
    t = -9e6; // the clock was set back in the middle of a game
    take();
    t += 1000;
    expect(Array.from({ length: 25 }, take).filter(Boolean)).toHaveLength(10);
  });
});

describe("signalling and approval", () => {
  it("nothing opens until the host lets the player in, and the relay sees only sealed letters", async () => {
    const r = await room();
    const p = await r.player("Sam");
    await until(() => r.hostEvents.some((e) => e.e === "ask"));
    expect(r.hostEvents).toEqual([{ e: "ask", id: p.g.id, name: "Sam" }]);
    expect(r.h.players()).toEqual([]);
    expect(p.events.map((e) => e.e)).toEqual(["wait"]);
    expect(r.seen.every((b) => /^[0-9a-f]+$/.test(b) && !b.includes("Sam"))).toBe(true);
    await r.h.approve(p.g.id);
    await until(() => p.events.some((e) => e.e === "open"));
    expect(r.h.players()).toEqual([{ id: p.g.id, name: "Sam", seat: 0 }]);
    expect(r.hostEvents.map((e) => e.e)).toEqual(["ask", "join"]);
    expect(r.h.members()[p.g.id]).toMatchObject({ role: "player", name: "Sam" }); // the room is a session: one roster, one log
    expect(r.h.log().map((e) => [e.seq, e.kind, e.data])).toEqual([[0, "join", "Sam"]]);
    r.h.kick(p.g.id);
    expect(r.h.members()).toEqual({});
  });
  it("a letter sealed under another code is ignored", async () => {
    const a = await room("ABCDEFGHJKMN");
    const { mail } = a;
    const strangerGuest = await join({ mail, rtc, code: "ZZZZZZZZZZZZ", name: "Eve", on: () => undefined });
    await wait(60);
    expect(a.hostEvents).toEqual([]);
    strangerGuest.close();
  });
  it("a declined player is told, and a full room says so", async () => {
    const r = await room(newLiveCode(), { max: 1 });
    const a = await r.player("Ana"), b = await r.player("Bo");
    await until(() => b.events.some((e) => e.e === "end"));
    expect(b.events.at(-1)).toEqual({ e: "end", why: "This room is full." });
    r.h.deny(a.g.id);
    await until(() => a.events.some((e) => e.e === "end"));
    expect(a.events.at(-1)).toEqual({ e: "end", why: "The host said no." });
  });
  it("a wrong code is said plainly", async () => {
    const { mail } = fakeMail();
    await expect(join({ mail, rtc, code: newLiveCode(), name: "Sam", on: () => undefined })).rejects.toThrow("No game is waiting under that code");
  });
});

describe("a room with players", () => {
  it("any number join; seats fill the lowest free one; input arrives stamped and in order; layout and rosters reach each", async () => {
    const r = await room();
    const ps: Awaited<ReturnType<typeof r.player>>[] = [];
    for (const n of ["A", "B", "C", "D", "E"]) {
      const p = await r.player(n);
      await until(() => r.h.asking().some((a) => a.id === p.g.id));
      await r.h.approve(p.g.id);
      await until(() => p.events.some((e) => e.e === "open"));
      ps.push(p);
    }
    expect(r.h.players().map((p) => p.seat)).toEqual([0, 1, 2, 3, 4]);
    await until(() => ps[4].events.some((e) => e.e === "players" && e.list.length === 5));
    expect(ps[4].events.find((e) => e.e === "layout")).toMatchObject({ layout: { dpad: true } });
    expect(ps[0].g.send({ k: "btn", id: "a", d: 1 })).toBe(true);
    expect(ps[0].g.send({ k: "btn", id: "right", d: 0 })).toBe(true);
    await until(() => r.hostEvents.filter((e) => e.e === "input").length === 2);
    const inputs = r.hostEvents.filter((e): e is Extract<HostEvent, { e: "input" }> => e.e === "input");
    expect(inputs.map((i) => [i.from.name, i.m.k === "btn" && i.m.id])).toEqual([["A", "a"], ["A", "right"]]);
    expect(inputs[0].m.ms).toBeGreaterThan(1e12);
    // B leaves: C keeps its seat, and the next to join takes B's
    ps[1].g.close();
    await until(() => r.h.players().length === 4);
    expect(r.hostEvents.find((e) => e.e === "leave")).toMatchObject({ player: { name: "B", seat: 1 } });
    const f = await r.player("F");
    await until(() => r.h.asking().length === 1);
    await r.h.approve(f.g.id);
    await until(() => r.h.players().some((p) => p.name === "F"));
    expect(r.h.players().find((p) => p.name === "F")!.seat).toBe(1);
  });
  it("drops what the layout didn't ask for, and a bad flood removes the sender", async () => {
    const r = await room();
    const p = await r.player("Sam");
    await until(() => r.h.asking().length);
    await r.h.approve(p.g.id);
    await until(() => p.events.some((e) => e.e === "open"));
    r.h.layout({ title: "Tilt", tilt: true });
    await until(() => p.events.some((e) => e.e === "layout" && e.layout.tilt));
    p.g.send({ k: "btn", id: "a", d: 1 }); // dpad and buttons are gone
    p.g.send({ k: "tilt", a: 1, b: 2, g: 3 });
    await until(() => r.hostEvents.some((e) => e.e === "input"));
    expect(r.hostEvents.filter((e) => e.e === "input")).toHaveLength(1);
    // twenty bad messages in a row
    const raw = pairs.get([...pairs.keys()].at(-1)!)!.channel!.other as FakeChannel;
    for (let i = 0; i < 20; i++) raw.send("{nope");
    await until(() => r.hostEvents.some((e) => e.e === "leave" && e.why === "Too many bad messages"));
    expect(p.events.at(-1)).toMatchObject({ e: "end", why: "Too many bad messages" });
  });
  it("private messages go to one player or all, and a message over 8 KB is refused", async () => {
    const r = await room();
    const a = await r.player("A"), b = await r.player("B");
    for (const p of [a, b]) { await until(() => r.h.asking().some((x) => x.id === p.g.id)); await r.h.approve(p.g.id); await until(() => p.events.some((e) => e.e === "open")); }
    r.h.send({ hand: [1, 2] }, a.g.id);
    r.h.send("everyone");
    await until(() => b.events.some((e) => e.e === "tell"));
    expect(a.events.filter((e) => e.e === "tell").map((e) => (e as { d: unknown }).d)).toEqual([{ hand: [1, 2] }, "everyone"]);
    expect(b.events.filter((e) => e.e === "tell").map((e) => (e as { d: unknown }).d)).toEqual(["everyone"]);
    expect(() => r.h.send("x".repeat(9000))).toThrow("over 8 KB");
    expect(() => r.h.send(1, "nobody")).toThrow("isn't here");
    r.h.layout({ pick: [{ id: "1", x: 0.2, y: 0.8 }] }, a.g.id);
    await until(() => a.events.some((e) => e.e === "layout" && !!e.layout.pick));
    expect(b.events.filter((e) => e.e === "layout")).toHaveLength(1); // only the opening one
  });
  it("closing the room tells everyone", async () => {
    const r = await room();
    const p = await r.player("Sam");
    await until(() => r.h.asking().length);
    await r.h.approve(p.g.id);
    await until(() => p.events.some((e) => e.e === "open"));
    r.h.close();
    await until(() => p.events.some((e) => e.e === "end"));
    expect(p.events.at(-1)).toEqual({ e: "end", why: "The host closed the room" });
  });
  it("a round trip answers with the sender's own clock", async () => {
    const r = await room();
    const p = await r.player("Sam");
    await until(() => r.h.asking().length);
    await r.h.approve(p.g.id);
    await until(() => p.events.some((e) => e.e === "open"));
    p.g.send({ k: "ping" });
    await until(() => p.events.some((e) => e.e === "rtt"));
    expect((p.events.find((e) => e.e === "rtt") as { ms: number }).ms).toBeLessThan(100);
  });
});

describe("the shell's side: the game's bridge, events and the host bar", () => {
  const backendOf = (relay = "https://relay.test") => {
    const { mail } = fakeMail(), events: Record<string, unknown>[] = [], bars: (LiveUi | null)[] = [];
    const ctl = liveFor({ relay, name: "Mac", rtc, ask: async () => false, mail: () => mail, emit: (e) => events.push(e), ui: (s) => bars.push(s) });
    return { ctl, mail, events, bars, call: bridge({ live: ctl.live }) };
  };
  const op = (id: number, o: object) => ({ utopia: 1, id, ...o });
  it("hosting answers a code and a link, shows the bar, and lets a controller in only on approval; input reaches the game as an event", async () => {
    const { ctl, mail, events, bars, call } = backendOf();
    const r = await call(op(1, { op: "live.host", layout: { title: "Hi", buttons: [{ id: "go", label: "Go" }] } }));
    const { code, link } = (r as { value: { code: string; link: string } }).value;
    expect(code).toMatch(/^\w{4}-\w{4}-\w{4}$/);
    expect(link).toMatch(/^utopia-invite:/); // the one invite (ADR 0044); the old code and link still open (below)
    expect(read(link)).toMatchObject({ session: code.replace(/-/g, ""), relay: "https://relay.test", transport: "realtime" });
    const guest = await join({ mail, rtc, code: read(link).session, name: "Pia", on: () => undefined, clock: () => Date.now() });
    await until(() => bars.at(-1)?.asks.length);
    expect(bars.at(-1)).toMatchObject({ code, asks: [{ name: "Pia" }], players: [] });
    ctl.approve(guest.id);
    await until(() => events.some((e) => e.e === "join"));
    expect(events[0]).toMatchObject({ e: "join", player: { name: "Pia", seat: 0 } });
    expect(bars.at(-1)?.players).toHaveLength(1);
    guest.send({ k: "btn", id: "go", d: 1 });
    await until(() => events.some((e) => e.e === "input"));
    expect(events.at(-1)).toMatchObject({ e: "input", from: { name: "Pia" }, m: { k: "btn", id: "go", d: 1 } });
    expect(await call(op(2, { op: "live.players" }))).toMatchObject({ value: [{ name: "Pia" }] });
    expect(await call(op(3, { op: "live.send", data: { hand: 1 }, to: guest.id }))).toEqual({ utopia: 1, id: 3, value: null });
    expect(await call(op(4, { op: "live.layout", layout: { tap: true } }))).toEqual({ utopia: 1, id: 4, value: null });
    expect(await call(op(5, { op: "live.close" }))).toEqual({ utopia: 1, id: 5, value: null });
    expect(bars.at(-1)).toBeNull();
  });
  it("says plainly what is missing: a relay, WebRTC, a room, the other parts of the bridge", async () => {
    expect(await backendOf("").call(op(1, { op: "live.host" }))).toMatchObject({ error: "Playing together needs a relay: set up Sync in Settings first" });
    const none = liveFor({ relay: "https://r", name: "x", ask: async () => false, mail: () => fakeMail().mail, emit: () => undefined, ui: () => undefined });
    expect(await bridge({ live: none.live })(op(1, { op: "live.host" }))).toMatchObject({ error: "This device can't play live: it has no WebRTC" });
    expect(await backendOf().call(op(2, { op: "live.send", data: 1 }))).toMatchObject({ error: "You aren't hosting" });
    expect(await backendOf().call(op(3, { op: "save", data: 1 }))).toMatchObject({ error: "Not available here" }); // the frame's bridge holds only live
    expect(await bridge({ save() {} })(op(4, { op: "live.players" }))).toMatchObject({ error: "Not available here" });
  });
  it("refuses a bad layout and a flood", async () => {
    const { call } = backendOf();
    expect(await call(op(1, { op: "live.layout", layout: { buttons: Array.from({ length: 9 }, (_, i) => ({ id: `b${i}`, label: "x" })) } }))).toMatchObject({ error: "Bad message" });
    expect(await call(op(2, { op: "live.host", max: 99 }))).toMatchObject({ error: "Bad message" });
    const slow = bridge({ live: backendOf().ctl.live }, 30, () => 0);
    const answers = await Promise.all(Array.from({ length: 600 }, (_, i) => slow(op(i, { op: "live.players" }))));
    expect(answers.filter((a) => (a as { error?: string }).error === "Too many messages: slow down").length).toBe(600 - LIVE_RATE * 2); // a burst of twice the live rate
  });
  it("a game can be a player in another's room", async () => {
    const a = backendOf();
    const { value } = (await a.call(op(1, { op: "live.host" }))) as { value: { link: string } };
    const bEvents: Record<string, unknown>[] = [];
    const player = liveFor({ relay: "https://relay.test", name: "Bo", rtc, ask: async () => true, mail: () => a.mail, emit: (e) => bEvents.push(e), ui: () => undefined });
    await player.live.join(value.link);
    await until(() => a.bars.at(-1)?.asks.length);
    a.ctl.approve(a.bars.at(-1)!.asks[0].id);
    await until(() => bEvents.some((e) => e.e === "layout"));
    expect(player.live.input({ k: "btn", id: "a", d: 1 })).toBe(true);
    await until(() => a.events.some((e) => e.e === "input"));
    expect(a.events.at(-1)).toMatchObject({ from: { name: "Bo" } });
    await expect(player.live.join("nonsense")).rejects.toThrow("That isn't a live game code");
  });
  it("a game reaches no address by joining until the person says yes to it, and never one with text in it", async () => {
    let say!: (yes: boolean) => void;
    const mail = vi.fn(() => fakeMail().mail), ask = vi.fn(() => new Promise<boolean>((ok) => { say = ok; }));
    const { live } = liveFor({ relay: "https://relay.test", name: "Bo", rtc, ask, mail, emit: () => undefined, ui: () => undefined });
    for (const bad of ["https://a.example/x?d=my-secret", "https://a.example/my-secret", "https://my-secret@a.example"]) await expect(live.join(`utopia-live:${bad}#ABCD-EFGH-JKMN`)).rejects.toThrow("That isn't a live game code");
    expect(ask).not.toHaveBeenCalled();
    const no = live.join("utopia-live:https://a.example#ABCD-EFGH-JKMN");
    expect(ask).toHaveBeenCalledWith("a.example");
    await expect(live.join("ABCD-EFGH-JKMN")).rejects.toThrow(/already/); // one question at a time
    say(false);
    await expect(no).rejects.toThrow("Not joined");
    expect(mail).not.toHaveBeenCalled();
    const yes = live.join("utopia-live:https://a.example#ABCD-EFGH-JKMN").catch(() => undefined); // nobody hosts there
    say(true);
    await until(() => mail.mock.calls.length);
    expect(mail).toHaveBeenCalledWith("https://a.example", "ABCDEFGHJKMN");
    live.close();
    void yes;
  });
});

describe("the mailbox goes away in the middle of a game", () => {
  it("connected players stay and keep playing, and the room is made again for newcomers", async () => {
    const { mail } = fakeMail(), code = newLiveCode(), hostEvents: HostEvent[] = [];
    let down = false, made = 0;
    const gone = () => { if (down) throw new MailError("No game is waiting under that code", true); };
    const flaky: Mail = { make: async () => { down = false; made++; await mail.make(); }, post: async (...a) => (gone(), mail.post(...a)), poll: async (...a) => (gone(), mail.poll(...a)) };
    const h = await host({ mail: flaky, rtc, code, on: (e) => hostEvents.push(e) });
    const events: GuestEvent[] = [], g = await join({ mail: flaky, rtc, code, name: "Ann", on: (e) => events.push(e) });
    await until(() => h.asking().length);
    await h.approve(g.id);
    await until(() => h.players().length);
    down = true;
    for (let i = 0; i < 400 && made < 2; i++) await wait(5);
    expect(made).toBe(2);
    expect(h.players()).toHaveLength(1);
    expect(events.some((e) => e.e === "end")).toBe(false);
    expect(g.send({ k: "btn", id: "a", d: 1 })).toBe(true);
    await until(() => hostEvents.some((e) => e.e === "input"));
    const late = await join({ mail: flaky, rtc, code, name: "Bo", on: () => undefined });
    await until(() => h.asking().some((a) => a.id === late.id));
    h.close();
  });
  it("NET-17: the channel keeps messages in order, so a layout or roster never arrives before an older one", () => {
    expect(dcInits.length).toBeGreaterThan(0);
    expect(dcInits.filter((i) => i?.ordered === false)).toEqual([]);
  });
});

describe("one seat, one device", () => {
  it("an answer from someone who only has the code changes nothing: the seat takes the one sealed to it", async () => {
    const r = await room();
    const p = await r.player("Sam");
    await until(() => r.hostEvents.some((e) => e.e === "ask"));
    await r.h.approve(p.g.id);
    await until(() => r.h.players().length === 1);
    const answer = (sdp: string) => r.mail.post("h", p.g.id, seal(sha256(utf8(`utopia-live/key/${r.code}`)), { k: "answer", sdp }));
    for (const sdp of ["a", "b"]) await answer(sdp);
    await wait(40);
    expect(r.h.players()).toHaveLength(1);
  });
  const keyOf = (code: string) => sha256(utf8(`utopia-live/key/${code}`));
  it("a request without a key of its own is told to update, and nobody is asked about it", async () => {
    const r = await room();
    await r.mail.post("h", "0123456789abcdef", seal(keyOf(r.code), { k: "hello", name: "Sam" }));
    await until(() => r.seen.length > 1);
    await wait(40);
    expect(r.hostEvents.filter((e) => e.e === "ask")).toEqual([]);
    expect((await r.mail.poll("0123456789abcdef", 0)).map((l) => l.from)).toEqual(["h"]);
  });
  it("an offer that isn't sealed to this player is refused, and no connection begins", async () => {
    const r = await room(), p = await r.player("Sam");
    await r.mail.post(p.g.id, "h", seal(keyOf(r.code), { k: "offer", sdp: "1" }));
    await until(() => p.events.some((e) => e.e === "end"));
    await wait(40);
    expect(p.events.map((e) => e.e)).toEqual(["wait", "end"]);
  });
});
