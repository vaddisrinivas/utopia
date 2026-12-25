// @no-shell
import { qrCollector, qrFrames } from "@utopia/blocks/qr";

describe("QR frames", () => {
  it("short text is one plain code", () => {
    expect(qrFrames("utopia:/open#zabc")).toEqual(["utopia:/open#zabc"]);
    expect(qrCollector()("hello").done).toBe("hello");
  });
  it("long text loops as frames and reassembles in any order, ignoring repeats and stale loops", () => {
    const text = "x".repeat(500) + "y".repeat(3000) + "z";
    const frames = qrFrames(text), take = qrCollector();
    expect(frames.length).toBe(5);
    take(qrFrames("q".repeat(2000))[0]); // a frame from another loop
    let out: string | undefined;
    for (const f of [frames[3], frames[0], frames[3], frames[4], frames[1], frames[2]]) out = take(f).done ?? out;
    expect(out).toBe(text);
  });
});
