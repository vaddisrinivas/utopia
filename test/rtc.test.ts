import { describe, expect, it } from "vitest";
import { createMesh, type RtcCtor } from "../packages/net/rtc";
import { MAX_PEERS, parseSignal, type SignalMsg } from "../packages/net/signal";
import manifest from "../packages/capabilities/rtc/manifest";

// Loopback fake of RTCPeerConnection: connects two instances through a shared table, no network.
const pcs = new Map<string, FakePc>();
let n = 0;
class FakePc {
  id = `pc${n++}`; local = ""; remote?: FakePc; ice = 0; dcs: FakeDc[] = [];
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  ondatachannel: ((e: { channel: FakeDc }) => void) | null = null;
  constructor() { pcs.set(this.id, this); }
  createDataChannel() { const d = new FakeDc(); this.dcs.push(d); return d; }
  async createOffer() { return { type: "offer", sdp: this.id }; }
  async createAnswer() { return { type: "answer", sdp: this.id }; }
  async setLocalDescription(d: { sdp: string }) { this.local = d.sdp; queueMicrotask(() => this.onicecandidate?.({ candidate: { c: this.id } })); }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remote = pcs.get(d.sdp);
    if (d.type === "offer" && this.remote) { const mine = new FakeDc(), theirs = this.remote.dcs[0]; mine.peer = theirs; theirs.peer = mine; this.ondatachannel?.({ channel: mine }); theirs.open(); mine.open(); }
  }
  async addIceCandidate() { this.ice++; }
  close() {}
}
class FakeDc { peer?: FakeDc; onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; readyState = "connecting";
  open() { this.readyState = "open"; this.onopen?.(); }
  send(s: string) { this.peer?.onmessage?.({ data: s }); } close() {} }

const wire = (ids: string[]) => {
  const meshes: Record<string, ReturnType<typeof createMesh>> = {}, got: Record<string, string[]> = {};
  for (const id of ids) {
    got[id] = [];
    meshes[id] = createMesh({ self: id, room: "r", rtc: FakePc as unknown as RtcCtor, send: (m: SignalMsg) => queueMicrotask(() => meshes[m.to]?.onSignal(m)), onMessage: (from, d) => got[id].push(`${from}:${d}`) });
  }
  return { meshes, got };
};
const settle = () => new Promise((r) => setTimeout(r, 10));

describe("signalling", () => {
  it("parses only v1 signals", () => {
    expect(parseSignal({ v: 1, room: "r", from: "a", to: "b", kind: "bye" })?.kind).toBe("bye");
    expect(parseSignal(JSON.stringify({ v: 2, room: "r", from: "a", to: "b", kind: "bye" }))).toBeNull();
    expect(parseSignal("nope")).toBeNull();
  });
});
describe("mesh", () => {
  it("two peers negotiate over signalling and exchange a data channel message", async () => {
    const { meshes, got } = wire(["a", "b"]);
    meshes.a.join(["b"]); meshes.b.join(["a"]);
    await settle();
    expect(meshes.a.connected()).toEqual(["b"]);
    meshes.a.broadcast("hi"); meshes.b.broadcast("yo");
    expect(got.b).toEqual(["a:hi"]); expect(got.a).toEqual(["b:yo"]);
  });
  it("four peers form a full mesh; a fifth is refused", async () => {
    const { meshes } = wire(["a", "b", "c", "d", "e"]);
    const ids = ["a", "b", "c", "d"];
    for (const id of ids) meshes[id].join(ids.filter((x) => x !== id));
    await settle();
    for (const id of ids) expect(meshes[id].connected().length).toBe(MAX_PEERS - 1);
    expect(() => meshes.a.join(["e"])).toThrow(/at most 4/);
  });
  it("bye closes the link", async () => {
    const { meshes } = wire(["a", "b"]);
    meshes.a.join(["b"]); meshes.b.join(["a"]); await settle();
    meshes.a.leave(); await settle();
    expect(meshes.b.connected()).toEqual([]);
  });
});
describe("manifest", () => {
  it("registers the rtc capability with a permission and a fallback", () => {
    expect(manifest.name).toBe("rtc"); expect(manifest.permissions?.rtc).toBeTruthy(); expect(manifest.fallback.length).toBeGreaterThan(0);
  });
});
