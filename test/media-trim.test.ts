import { describe, expect, it } from "vitest";
import { mediaRender, mediaTrim, trimWav } from "@utopia/capabilities/media/ops";

function wav(seconds: number, rate = 8000): Uint8Array {
  const n = seconds * rate * 2, b = new Uint8Array(44 + n), v = new DataView(b.buffer), s = (o: number, t: string) => b.set(new TextEncoder().encode(t), o);
  s(0, "RIFF"); v.setUint32(4, 36 + n, true); s(8, "WAVE"); s(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b[44 + i] = i % 251;
  return b;
}
describe("media.trim / media.render", () => {
  it("trims WAV to the requested span", () => {
    const out = trimWav(wav(4), 1, 3), v = new DataView(out.buffer);
    expect(v.getUint32(40, true)).toBe(2 * 8000 * 2);
    expect(v.getUint32(4, true)).toBe(out.length - 8);
    expect(out[44]).toBe((8000 * 2) % 251);
  });
  it("clamps past the end and rejects non-WAV", () => {
    expect(new DataView(trimWav(wav(1), 0.5, 99).buffer).getUint32(40, true)).toBe(8000);
    expect(() => trimWav(new Uint8Array(20), 0, 1)).toThrow("not a WAV");
  });
  it("answers typed errors", async () => {
    expect(await mediaTrim({ src: "a", from: 1, to: 1 }, {})).toMatchObject({ error: "invalid" });
    expect(await mediaTrim({ src: "a", from: 0, to: 1 }, {})).toEqual({ error: "unsupported", op: "media.trim" });
    expect(await mediaRender({ src: "a", to: "gif" }, {})).toMatchObject({ error: "invalid" });
    expect(await mediaRender({ src: "a", to: "mp4" }, { render: async (a) => `${a.src}.mp4` })).toEqual({ uri: "a.mp4" });
  });
});
it("a WAV with a longer header chunk is a valid file once trimmed", () => {
  const b = new Uint8Array(12 + 8 + 18 + 8 + 8000), v = new DataView(b.buffer), w = (o: number, t: string) => b.set(new TextEncoder().encode(t), o);
  w(0, "RIFF"); v.setUint32(4, b.length - 8, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 18, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(38, "data"); v.setUint32(42, 8000, true);
  const o = trimWav(b, 0, 0.5);
  expect([new DataView(o.buffer).getUint32(16, true), trimWav(o, 0, 0.25).length]).toEqual([16, 44 + 2000]);
});
