// Play-together introductions: offer and answer are sealed to the joiner's key.
import { describe, expect, it } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { host, join, type Letter, type Mail } from "@utopia/sync/live";
import { open, seal } from "@utopia/runtime/session/sync";
import { utf8 } from "@utopia/util/bytes";

const CODE = "ABCDEFGHJKMN", until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); expect(ok()).toBe(true); };
function fakeMail() {
  const boxes = new Map<string, Letter[]>(), seen: string[] = [];
  const mail: Mail = {
    make: async () => undefined,
    post: async (box, from, blob) => { seen.push(blob); (boxes.get(box) ?? boxes.set(box, []).get(box)!).push({ n: seen.length, from, blob }); },
    poll: async (box, after) => { await new Promise((r) => setTimeout(r, 2)); return (boxes.get(box) ?? []).filter((l) => l.n > after); },
  };
  return { mail, seen };
}
const set: string[] = [];
class FakePC {
  iceGatheringState = "complete"; connectionState = "new"; remoteDescription: unknown = null; localDescription: unknown = null;
  createDataChannel() { return { readyState: "connecting", close() {}, send() {} }; }
  async createOffer() { return { type: "offer", sdp: "OFFER-SDP" }; }
  async createAnswer() { return { type: "answer", sdp: "ANSWER-SDP" }; }
  async setLocalDescription(d: unknown) { this.localDescription = d; }
  async setRemoteDescription(d: { sdp: string }) { this.remoteDescription = d; set.push(d.sdp); }
  addEventListener() {} close() {}
}
const rtc = FakePC as never;
/** What a holder of the code alone reads in every letter. */
const readable = (seen: string[]) => JSON.stringify(seen.map((b) => open(sha256(utf8(`utopia-live/key/${CODE}`)), b)));

async function meet(h: typeof host, g: typeof join) {
  set.length = 0;
  const { mail, seen } = fakeMail(), asks: string[] = [];
  const room = await h({ mail, rtc, code: CODE, on: (e) => e.e === "ask" && asks.push(e.id) });
  const guest = await g({ mail, rtc, code: CODE, name: "Sam", on: () => undefined });
  await until(() => asks.length === 1);
  await room.approve(asks[0]);
  await until(() => set.includes("OFFER-SDP") && set.includes("ANSWER-SDP"));
  guest.close(); room.close();
  return readable(seen);
}

describe("introductions", () => {
  it("between two new devices the code alone reads neither offer nor answer", async () => {
    const all = await meet(host, join);
    expect(all).not.toMatch(/OFFER-SDP|ANSWER-SDP/);
  });
  it("an answer sealed only with the code is not used for a new joiner, even when it comes first", async () => {
    set.length = 0;
    const { mail } = fakeMail(), asks: string[] = [];
    const room = await host({ mail, rtc, code: CODE, on: (e) => e.e === "ask" && asks.push(e.id) });
    const guest = await join({ mail, rtc, code: CODE, name: "Sam", on: () => undefined });
    await until(() => asks.length === 1);
    await room.approve(asks[0]);
    await mail.post("h", asks[0], seal(sha256(utf8(`utopia-live/key/${CODE}`)), { k: "answer", sdp: "OTHER" }));
    await until(() => set.includes("ANSWER-SDP"));
    expect(set).not.toContain("OTHER");
    guest.close(); room.close();
  });
  it.each(["while it waits", "after it was refused"])("a later hello without a key never turns a seat back to the plain offer (%s)", async (when) => {
    set.length = 0;
    const { mail, seen } = fakeMail(), asks: string[] = [], codeKey = sha256(utf8(`utopia-live/key/${CODE}`));
    const room = await host({ mail, rtc, code: CODE, on: (e) => e.e === "ask" && asks.push(e.id) });
    const guest = await join({ mail, rtc, code: CODE, name: "Sam", on: () => undefined });
    await until(() => asks.length === 1);
    if (when === "after it was refused") await room.deny(asks[0]);
    await mail.post("h", asks[0], seal(codeKey, { k: "hello", name: "Sam" }));
    await new Promise((r) => setTimeout(r, 40));
    seen.length = 0;
    await room.approve(asks[0]);
    await until(() => seen.length > 0);
    expect(readable(seen)).not.toContain("OFFER-SDP");
    guest.close(); room.close();
  });
  it("a guest or a screen with an older Utopia is told apart and not let in with the plain offer", async () => {
    const { mail, seen } = fakeMail(), ends: string[] = [], asks: string[] = [], codeKey = sha256(utf8(`utopia-live/key/${CODE}`));
    const room = await host({ mail, rtc, code: CODE, on: (e) => e.e === "ask" && asks.push(e.id) });
    await mail.post("h", "0123456789abcdef", seal(codeKey, { k: "hello", name: "Sam" }));
    await until(() => readable(seen).includes("Update Utopia"));
    expect(asks).toEqual([]);
    room.close();
    const other = fakeMail().mail, guest = await join({ mail: other, rtc, code: CODE, name: "Sam", on: (e) => e.e === "end" && ends.push(e.why) });
    await other.post(guest.id, "h", seal(codeKey, { k: "offer", sdp: "PLAIN" }));
    await until(() => ends.length > 0);
    expect(ends[0]).toMatch(/older Utopia/);
    expect(set).not.toContain("PLAIN");
  });
});
