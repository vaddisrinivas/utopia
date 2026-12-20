// Calls (K11): a full mesh of up to 4 people over the platform's RTCPeerConnection (browser, or react-native-webrtc, which has the same API; passed in, so tests use a fake).
// Signalling goes through `send` (the relay, packages/net/signal.ts). The peer with the lower id makes the offer, so two peers never offer at once.
import { MAX_PEERS, type SignalMsg } from "./signal";

export type RtcCtor = new (cfg?: RTCConfiguration) => RTCPeerConnection;
export type MeshOptions = {
  self: string; room: string; rtc: RtcCtor; send: (m: SignalMsg) => void;
  /** STUN/TURN servers; none works on one network only. */
  ice?: RTCIceServer[];
  onMessage?: (from: string, data: string) => void;
  onPeer?: (id: string, state: "open" | "closed") => void;
};
type Link = { pc: RTCPeerConnection; dc?: RTCDataChannel; open: boolean; early: unknown[] };

export function createMesh(o: MeshOptions) {
  const links = new Map<string, Link>();
  const out = (to: string, m: { kind: "offer" | "answer"; sdp: string } | { kind: "ice"; candidate: unknown } | { kind: "bye" }) => o.send({ v: 1, room: o.room, from: o.self, to, ...m } as SignalMsg);
  const attach = (id: string, l: Link, dc: RTCDataChannel) => {
    l.dc = dc;
    dc.onopen = () => { l.open = true; o.onPeer?.(id, "open"); };
    dc.onmessage = (e) => o.onMessage?.(id, String(e.data));
  };
  const drop = (id: string) => { const l = links.get(id); if (!l) return; links.delete(id); l.pc.close(); if (l.open) o.onPeer?.(id, "closed"); };
  const link = (id: string): Link | null => {
    const have = links.get(id); if (have) return have;
    if (links.size >= MAX_PEERS - 1) return null;
    const pc = new o.rtc({ iceServers: o.ice ?? [] }), l: Link = { pc, open: false, early: [] };
    links.set(id, l);
    pc.onicecandidate = (e) => { if (e.candidate) out(id, { kind: "ice", candidate: e.candidate }); };
    pc.ondatachannel = (e) => attach(id, l, e.channel);
    return l;
  };
  const offer = async (id: string, l: Link) => {
    attach(id, l, l.pc.createDataChannel("call", { ordered: true }));
    await l.pc.setLocalDescription(await l.pc.createOffer());
    out(id, { kind: "offer", sdp: l.pc.localDescription?.sdp ?? (await l.pc.createOffer()).sdp ?? "" });
  };
  return {
    /** Start links to these people (only the lower id offers; the other waits for the offer). */
    join(peers: string[]) {
      const fresh = peers.filter((p) => p !== o.self && !links.has(p));
      if (links.size + fresh.length > MAX_PEERS - 1) throw new Error(`a call holds at most ${MAX_PEERS} people`);
      for (const p of fresh) { const l = link(p); if (l && o.self < p) void offer(p, l); }
    },
    /** Feed one signal from the relay. Signals for another room or person, and any past the cap, are ignored. */
    async onSignal(m: SignalMsg) {
      if (m.room !== o.room || m.to !== o.self) return;
      if (m.kind === "bye") return drop(m.from);
      const l = link(m.from); if (!l) return;
      if (m.kind === "ice") { if (l.pc.remoteDescription) await l.pc.addIceCandidate(m.candidate as RTCIceCandidateInit); else l.early.push(m.candidate); return; }
      await l.pc.setRemoteDescription({ type: m.kind, sdp: m.sdp });
      for (const c of l.early.splice(0)) await l.pc.addIceCandidate(c as RTCIceCandidateInit);
      if (m.kind === "offer") {
        await l.pc.setLocalDescription(await l.pc.createAnswer());
        out(m.from, { kind: "answer", sdp: l.pc.localDescription?.sdp ?? "" });
      }
    },
    connected: (): string[] => [...links].filter(([, l]) => l.open).map(([id]) => id).sort(),
    send(to: string, data: string) { const l = links.get(to); if (l?.open && l.dc) l.dc.send(data); },
    broadcast(data: string) { for (const l of links.values()) if (l.open && l.dc) l.dc.send(data); },
    /** Tell everyone and close every link. */
    leave() { for (const id of [...links.keys()]) { out(id, { kind: "bye" }); drop(id); } },
  };
}
