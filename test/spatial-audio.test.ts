import { describe, expect, it } from "vitest";
import { nativeAudioFrame, spatialAudio } from "../packages/scene/audio";
import { NativeAudioFrame } from "../packages/capabilities/audio3d";
import type { SceneDoc } from "../packages/scene";

const doc: SceneDoc = { version: 1, mode: "3d", anchors: [{ id: "w", kind: "world" }], entities: [
  { id: "r", kind: "audio", asset: "a.wav", parent: "w", transform: { position: [4, 0, 0] } },
  { id: "amb", kind: "audio", asset: "b.wav", parent: "w", components: { audio: { spatial: false, volume: 0.5, loop: true } } },
  { id: "far", kind: "audio", asset: "c.wav", parent: "w", transform: { position: [100, 0, 0] } },
] };
const here = { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number] };

describe("native spatial audio frame", () => {
  it("carries pan, gain and position per voice and validates", () => {
    const f = nativeAudioFrame(doc, here);
    expect(NativeAudioFrame.parse(f)).toEqual(f);
    const r = f.voices.find((v: { id: string }) => v.id === "r")!;
    expect(r.pan).toBeCloseTo(1); expect(r.gain).toBeGreaterThan(0); expect(r.gain).toBeLessThan(1); expect(r.position[0]).toBe(4);
    expect(f.voices.find((v: { id: string }) => v.id === "amb")).toMatchObject({ pan: 0, gain: 0.5, loop: true, spatial: false });
    expect(f.voices.find((v: { id: string }) => v.id === "far")!.gain).toBe(0);
    expect(f.listener.forward).toEqual([0, 0, -1]);
  });
  it("update ignores a source missing from poses", () => {
    const ctx: any = { createPanner: () => ({ positionX: {}, positionY: {}, positionZ: {}, connect() {}, disconnect() {} }), createGain: () => ({ gain: {}, connect() {} }), createBufferSource: () => ({ connect() {}, start() {}, stop() {} }), destination: {}, listener: Object.fromEntries(["positionX","positionY","positionZ","forwardX","forwardY","forwardZ","upX","upY","upZ"].map((k) => [k, {}])) };
    const a = spatialAudio(ctx, doc, { "a.wav": 1 });
    expect(() => a.update(here, {} as any)).not.toThrow();
  });
});
