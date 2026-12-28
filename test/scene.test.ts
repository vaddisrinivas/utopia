// L61 acceptance (ADR 0072): what the showcase apps do with the one scene format.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Ajv2020 } from "ajv/dist/2020.js";
import { arScene, validateScene, worldPoses, type Pose, type SceneDoc } from "@utopia/scene";

const at = (position: [number, number, number], yaw = 0): Pose => ({ position, rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], scale: [1, 1, 1] });

describe("scene format", () => {
  it("the spec's own schema compiles and a bad scene says why", () => {
    new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync("spec/v3/scene.schema.json", "utf8")));
    const bad = validateScene({ version: 1, mode: "ar", entities: [{ id: "a", kind: "model", asset: "nope", parent: "ghost" }, { id: "a", kind: "group" }] });
    expect(bad.ok).toBe(false);
    expect(bad.errors.join("|")).toMatch(/used twice.*ghost.*nope|ghost.*nope.*used twice|used twice/s);
    expect(validateScene({ version: 1, mode: "vr" }).ok).toBe(false);
  });

  it("a tag follows a tracked object: the viewer reports a new pose and the tag moves with it", () => {
    const d: SceneDoc = { version: 1, mode: "ar", assets: [{ id: "pic", type: "image", uri: "file:///mug.png" }], anchors: [{ id: "mug", kind: "image", image: "pic", transform: { scale: 0.09 } }], entities: [{ id: "tag", kind: "text", text: "Mug", parent: "mug", transform: { position: [0, 0.1, 0] } }] };
    expect(validateScene(d).ok).toBe(true);
    expect(worldPoses(d).tag.position).toEqual([0, 0.1, 0]);
    expect(worldPoses(d, { mug: at([2, 1, -1], Math.PI / 2) }).tag.position.map((n) => Math.round(n * 1e6) / 1e6)).toEqual([2, 1.1, -1]);
  });

  it("native viewers: sounds, bodies and persist follow their anchor", () => {
    const d: SceneDoc = { version: 1, mode: "ar", environment: { physics: true }, persist: { key: "echo", scope: "workspace" },
      assets: [{ id: "pic", type: "image", uri: "file:///p.png" }, { id: "ping", type: "audio", uri: "file:///ping.wav" }],
      anchors: [{ id: "world", kind: "world" }, { id: "board", kind: "image", image: "pic", width: 0.3, transform: { scale: 0.09 } }],
      entities: [{ id: "bell", kind: "audio", asset: "ping", parent: "board", transform: { position: [0, 0.2, 0] }, components: { audio: { loop: true, maxDistance: 8 } } },
        { id: "ball", kind: "shape", shape: "sphere", parent: "world", transform: { position: [0, 1, -1], scale: 0.1 }, components: { physics: { body: "dynamic", mass: 2 } } }] };
    expect(validateScene(d).ok).toBe(true);
    const s = arScene(d, { board: at([2, 0, 0]) });
    expect(s.audio).toEqual([{ id: "bell", anchor: "image:board", uri: "file:///ping.wav", position: [0, 0.2, 0], spatial: true, loop: true, volume: 1, refDistance: 1, maxDistance: 8, rolloff: 1 }]);
    expect(s.bodies).toEqual([{ id: "ball", anchor: "world", body: "dynamic", shape: "sphere", mass: 2, restitution: 0.3, friction: 0.5, position: [0, 1, -1], size: [0.1, 0.1, 0.1] }]);
    expect(s.persist).toEqual({ key: "echo", scope: "workspace" });
    expect(JSON.parse(readFileSync("modules/utopia-ar/smoke/scene.fixture.json", "utf8"))).toEqual(JSON.parse(JSON.stringify(s))); // what the native smoke decodes is what the adapter writes
    expect(arScene({ ...d, environment: {}, persist: undefined }).bodies).toEqual([]);
    expect(arScene({ ...d, persist: undefined })).not.toHaveProperty("persist");
  });
});
