import { describe, expect, it } from "vitest";
import { natives } from "@utopia/native/registry";
import { wireMedia } from "@utopia/native/mediaNative";
import { createMetrics } from "@utopia/device/metrics";
import { newShare } from "@utopia/runtime/session/shared";

const wav = () => { const n = 16000, b = new Uint8Array(44 + n), v = new DataView(b.buffer), s = (o: number, t: string) => b.set(new TextEncoder().encode(t), o);
  s(0, "RIFF"); v.setUint32(4, 36 + n, true); s(8, "WAVE"); s(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n, true); return b; };
describe("WR3 wiring", () => {
  it("media.trim through the registry trims a wav, others are unsupported", async () => {
    const out: Uint8Array[] = [];
    wireMedia({ read: async () => wav(), write: async (_n, b) => { out.push(b); return "file:///o.wav"; } });
    const run = (args: object) => natives.get("media.trim")!.run!({ kind: "media.trim", args, a: args as never, text: "", web: false, app: "x" });
    expect(await run({ src: "a.wav", from: 0, to: 0.5 })).toEqual({ uri: "file:///o.wav" });
    expect(new DataView(out[0].buffer).getUint32(40, true)).toBe(8000);
    expect(await run({ src: "a.mp4", from: 0, to: 1 })).toEqual({ error: "unsupported", op: "media.trim" });
    expect(await natives.get("media.render")!.run!({ args: { src: "a.wav", to: "mp4" } } as never)).toEqual({ error: "unsupported", op: "media.render" });
  });
  it("blank relay still yields a share (default relay)", () => { expect(newShare("", "app").relay).toBe("nostr"); });
  it("counters only count when opted in", () => {
    const m = new Map<string, string>(), kv = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
    const c = createMetrics(kv); c.count("app.open"); expect(c.export().counts).toEqual({}); c.enable(true); c.count("app.open"); expect(c.export().counts).toEqual({ "app.open": 1 });
  });
});
