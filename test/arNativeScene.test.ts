import { describe, expect, it } from "vitest";
import { arSceneJson } from "@utopia/kit/components/arNative";
import type { SceneDoc } from "@utopia/scene";

// An AR scene with a pin kept at the session origin, a sound and a ball (the fitness form-check / home finder shape).
const doc: SceneDoc = {
  version: 1, mode: "ar", persist: { key: "home-pins" }, environment: { physics: true },
  assets: [{ id: "ding", type: "audio", uri: "https://example.com/ding.mp3" }],
  anchors: [{ id: "origin", kind: "world" }],
  entities: [
    { id: "pin", kind: "shape", shape: "sphere", parent: "origin", components: { pin: { label: "keys" }, physics: { body: "dynamic" } } },
    { id: "snd", kind: "audio", asset: "ding", parent: "origin" },
  ],
};

describe("the scene string the native AR view gets", () => {
  it("carries sounds, bodies and the persist key for an app with a scene", () => {
    const s = JSON.parse(arSceneJson(doc));
    expect(s.persist).toEqual({ key: "home-pins", scope: "device" });
    expect(s.audio).toHaveLength(1);
    expect(s.bodies).toHaveLength(1);
    expect(s.audio[0].anchor).toBe("world");
  });
  it("is still valid, empty JSON without one", () => expect(JSON.parse(arSceneJson())).toEqual({ audio: [], bodies: [] }));
});

describe("AR physics gravity and kept poses (ADR 0086)", () => {
  it("adds gravity when bodies exist, default earth", () => expect(JSON.parse(arSceneJson(doc)).gravity).toEqual([0, -9.81, 0]));
  it("uses the given gravity", () => expect(JSON.parse(arSceneJson(doc, { gravity: [0, -1.6, 0] })).gravity).toEqual([0, -1.6, 0]));
  it("restores a kept pose over the authored one", () => expect(JSON.parse(arSceneJson(doc, { poses: { pin: [1, 2, 3] } })).bodies[0].position).toEqual([1, 2, 3]));
  it("has no gravity without bodies", () => expect(JSON.parse(arSceneJson()).gravity).toBeUndefined());
});
