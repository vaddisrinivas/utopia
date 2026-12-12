// The shell's side of "play together live" (docs/decisions/0032-play-together-live.md): it holds the host's room or the game's own place in another room, turns what happens
// into events for the sealed game (`{ utopia: 1, live: { e, … } }`) and into the state the host bar shows. The game itself has no network: it only calls `Backend["live"]`.
import { host as startHost, httpMail, join as joinRoom, liveLink, newLiveCode, parseLive, showCode, type Guest, type GuestEvent, type Host, type HostEvent, type Player, type Mail, type Rtc } from "../utopia/live";
import type { Backend } from "./bridge";

/** What the host bar shows: the code and link to share, who is asking, who is in, and the last thing that went wrong. */
export type LiveUi = { code: string; link: string; asks: { id: string; name: string }[]; players: Player[]; note: string };
export type LiveOptions = {
  relay: string; name: string;
  /** A STUN server the person added themselves ("stun:host:port"); none by default. */
  stun?: string;
  /** Events for the game. */
  emit(event: Record<string, unknown>): void;
  /** The host bar's state, or null when no room is open. */
  ui(s: LiveUi | null): void;
  rtc?: Rtc;
  /** Where the letters go (tests); the relay's /signal by default. */
  mail?: (relay: string, code: string) => Mail;
};

const NO_RELAY = "Playing together needs a relay: set up Sync in Settings first";
const NO_RTC = "This device can't play live: it has no WebRTC";
const ice = (stun?: string): RTCIceServer[] => (stun && /^stuns?:[\w.:[\]-]+$/.test(stun) ? [{ urls: stun }] : []);

export function liveFor(o: LiveOptions) {
  let h: Host | undefined, g: Guest | undefined, base: Pick<LiveUi, "code" | "link"> | undefined, note = "";
  const rtc = (): Rtc => { const r = o.rtc ?? (globalThis as { RTCPeerConnection?: Rtc }).RTCPeerConnection; if (!r) throw new Error(NO_RTC); return r; };
  const show = () => o.ui(h && base ? { ...base, asks: h.asking(), players: h.players(), note } : null);
  const stop = () => { h?.close(); g?.close(); h = g = base = undefined; note = ""; show(); };
  const live: NonNullable<Backend["live"]> = {
    async host({ layout, max }) {
      if (!o.relay) throw new Error(NO_RELAY);
      stop();
      const code = newLiveCode(), r = rtc();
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
      h = room;
      base = { code: showCode(code), link: liveLink(o.relay, code) };
      show();
      return { ...base };
    },
    async join(text) {
      const l = parseLive(text), relay = l?.relay || o.relay;
      if (!l) throw new Error("That isn't a live game code");
      if (!relay) throw new Error(NO_RELAY);
      stop();
      g = await joinRoom({ mail: (o.mail ?? httpMail)(relay, l.code), rtc: rtc(), code: l.code, name: o.name, ice: ice(o.stun), on: (e: GuestEvent) => o.emit({ ...e }) });
    },
    input: (m) => !!g?.send(m as never),
    layout(l, to) { if (!h) throw new Error("You aren't hosting"); h.layout(l, to); },
    send(d, to) { if (!h) throw new Error("You aren't hosting"); h.send(d, to); },
    players: () => h?.players() ?? [],
    close: stop,
  };
  return { live, approve: (id: string) => { void h?.approve(id).catch(() => undefined); show(); }, deny: (id: string) => (h?.deny(id), show()), kick: (id: string) => (h?.kick(id), show()), end: stop };
}
