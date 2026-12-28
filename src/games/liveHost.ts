// The shell's side of "play together live" (docs/decisions/0032-play-together-live.md): it holds the host's room or the game's own place in another room, turns what happens
// into events for the sealed game (`{ utopia: 1, live: { e, … } }`) and into the state the host bar shows. The game itself has no network: it only calls `Backend["live"]`.
import { host as startHost, httpMail, join as joinRoom, type Guest, type GuestEvent, type Host, type HostEvent, type Player, type Mail, type Rtc } from "@utopia/sync/live";
import { make, newLiveCode, read, showCode } from "@utopia/runtime/session/invite";
import { keygen } from "@utopia/spec/sign";
import { carrier } from "@utopia/runtime/session/carrier";
import type { Backend } from "./bridge";

/** What the host bar shows: the code and link to share, who is asking, who is in, and the last thing that went wrong. */
export type LiveUi = { code: string; link: string; asks: { id: string; name: string }[]; players: Player[]; note: string };
export type LiveOptions = {
  relay: string; name: string;
  /** A STUN server the person added themselves ("stun:host:port"); none by default. */
  stun?: string;
  /** Events for the game. */
  emit(event: Record<string, unknown>): void;
  /** Asks the person, outside the frame, before the game's join reaches `host` ("": the public relays). */
  ask(host: string): Promise<boolean>;
  /** The host bar's state, or null when no room is open. */
  ui(s: LiveUi | null): void;
  rtc?: Rtc;
  /** Where the letters go (tests); the relay's /signal by default. */
  mail?: (relay: string, code: string) => Mail;
};

/** A live room's code and relay from a link or a typed code (old or new), or null. */
const live_ = (t: string) => { try { const i = read(t); return i.transport === LIVE ? { code: i.session, relay: i.relay ?? "" } : null; } catch { return null; } };
const LIVE = "realtime" as const; // a live room declares the realtime need; carrier() says whether this device can carry it
const NO_RELAY = "Playing together needs a relay: set up Sync in Settings first";
const NO_RTC = "This device can't play live: it has no WebRTC";
const ice = (stun?: string): RTCIceServer[] => (stun && /^stuns?:[\w.:[\]-]+$/.test(stun) ? [{ urls: stun }] : []);

export function liveFor(o: LiveOptions) {
  let h: Host | undefined, g: Guest | undefined, base: Pick<LiveUi, "code" | "link"> | undefined, note = "", asking = false, gen = 0;
  const rtc = (): Rtc => { const r = o.rtc ?? (globalThis as { RTCPeerConnection?: Rtc }).RTCPeerConnection; if (!r) throw new Error(NO_RTC); return r; };
  const show = () => o.ui(h && base ? { ...base, asks: h.asking(), players: h.players(), note } : null);
  const stop = () => { gen++; h?.close(); g?.close(); h = g = base = undefined; note = ""; show(); };
  /** A game names the relay it joins through, so nothing goes there before the person says yes. */
  const may = async (relay: string) => {
    if (asking) throw new Error("A join is already waiting for an answer");
    asking = true;
    try { if (!(await o.ask(relay.replace(/^nostr:?/, "").split(",").map((r) => { try { return new URL(r).host; } catch { return r; } }).join(", ")))) throw new Error("Not joined"); } finally { asking = false; }
  };
  /** A room that opened after the game was left, or another was asked for, is closed at once. */
  const still = <T extends { close(): void }>(mine: number, room: T): T => { if (mine !== gen) { room.close(); throw new Error("You aren't hosting"); } return room; };
  const live: NonNullable<Backend["live"]> = {
    async host({ layout, max }) {
      const c = carrier(LIVE, { relay: !!o.relay, rtc: !!(o.rtc ?? (globalThis as { RTCPeerConnection?: Rtc }).RTCPeerConnection) });
      if (!c.carrier) throw new Error(o.relay ? NO_RTC : NO_RELAY);
      stop();
      const code = newLiveCode(), r = rtc(), mine = gen;
      const room = await startHost({
        mail: (o.mail ?? httpMail)(o.relay, code), rtc: r, code, layout, max, ice: ice(o.stun),
        on(e: HostEvent) {
          if (e.e === "fail") note = `${e.name}: ${e.why}`;
          if (e.e === "join" || e.e === "leave") note = "";
          if (e.e === "input") return o.emit({ e: "input", from: e.from, m: e.m });
          if (e.e === "join") o.emit({ e: "join", player: e.player });
          if (e.e === "leave") o.emit({ e: "leave", player: e.player, why: e.why });
          show();
        },
      });
      h = still(mine, room);
      base = { code: showCode(code), link: make({ secret: keygen().secret, session: code, app: "live", role: "player", transport: LIVE, relay: o.relay, code, ttl: 6 * 36e5 }).text };
      show();
      return { ...base };
    },
    async join(text) {
      const l = live_(text), relay = l?.relay || o.relay;
      if (!l || (relay !== o.relay && !/^https?:\/\/[^/?#@\s]+\/?$/i.test(relay))) throw new Error("That isn't a live game code"); // an address only: a path or a name in it could carry the game's own text
      if (!relay) throw new Error(NO_RELAY);
      await may(relay);
      stop();
      const mine = gen;
      g = still(mine, await joinRoom({ mail: (o.mail ?? httpMail)(relay, l.code), rtc: rtc(), code: l.code, name: o.name, ice: ice(o.stun), on: (e: GuestEvent) => o.emit({ ...e }) }));
    },
    input: (m) => !!g?.send(m as never),
    layout(l, to) { if (!h) throw new Error("You aren't hosting"); h.layout(l, to); },
    send(d, to) { if (!h) throw new Error("You aren't hosting"); h.send(d, to); },
    players: () => h?.players() ?? [],
    close: stop,
  };
  return { live, may, approve: (id: string) => { void h?.approve(id).catch(() => undefined); show(); }, deny: (id: string) => (h?.deny(id), show()), kick: (id: string) => (h?.kick(id), show()), end: stop };
}
