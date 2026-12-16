// L61 acceptance (ADR 0072): what the showcase apps do with the one scene format.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Ajv2020 } from "ajv/dist/2020.js";
import { arConfig, arScene, audioSources, floorMap, flat2d, physicsHints, pins, spatialAudio, toImages, toNodes, validateScene, withFindArrow, withPin, worldPoses, type AudioLike, type Pose, type SceneDoc } from "../packages/scene";
import { quatYaw, rotate } from "../packages/scene/math";

const at = (position: [number, number, number], yaw = 0): Pose => ({ position, rotation: quatYaw(yaw), scale: [1, 1, 1] });
const room: SceneDoc = { version: 1, mode: "ar", anchors: [{ id: "world", kind: "world" }], entities: [] };

describe("scene format", () => {
  it("the spec's own schema compiles and a bad scene says why", () => {
    new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync("spec/v3/scene.schema.json", "utf8")));
    const bad = validateScene({ version: 1, mode: "ar", entities: [{ id: "a", kind: "model", asset: "nope", parent: "ghost" }, { id: "a", kind: "group" }] });
    expect(bad.ok).toBe(false);
    expect(bad.errors.join("|")).toMatch(/used twice.*ghost.*nope|ghost.*nope.*used twice|used twice/s);
    expect(validateScene({ version: 1, mode: "vr" }).ok).toBe(false);
  });

  it("Home object finder: pins persist across a save and reload, and keep their place", () => {
    let d = withPin(room, { id: "keys", label: "Keys", position: [1, 0.8, -2], key: "home" });
    d = withPin(d, { id: "wallet", label: "Wallet", position: [-1, 0.5, 0.5] });
    const back: SceneDoc = JSON.parse(JSON.stringify(d));
    expect(validateScene(back)).toEqual({ ok: true, errors: [] });
    expect(back.persist).toEqual({ key: "home", scope: "device" });
    expect(pins(back).map((p) => [p.label, p.position])).toEqual([["Keys", [1, 0.8, -2]], ["Wallet", [-1, 0.5, 0.5]]]);
    expect(pins(withPin(back, { id: "keys", label: "Keys", position: [3, 0, 0] })).find((p) => p.id === "keys")!.position).toEqual([3, 0, 0]);
  });

  it("a tag follows a tracked object: the viewer reports a new pose and the tag moves with it", () => {
    const d: SceneDoc = { version: 1, mode: "ar", assets: [{ id: "pic", type: "image", uri: "file:///mug.png" }], anchors: [{ id: "mug", kind: "image", image: "pic", transform: { scale: 0.09 } }], entities: [{ id: "tag", kind: "text", text: "Mug", parent: "mug", transform: { position: [0, 0.1, 0] } }] };
    expect(validateScene(d).ok).toBe(true);
    expect(worldPoses(d).tag.position).toEqual([0, 0.1, 0]);
    expect(worldPoses(d, { mug: at([2, 1, -1], Math.PI / 2) }).tag.position.map((n) => Math.round(n * 1e6) / 1e6)).toEqual([2, 1.1, -1]);
    expect(toImages(d)).toEqual([{ id: "mug", src: "file:///mug.png", width: 0.09 }]);
    const [n] = toNodes(d, { mug: at([2, 1, -1], Math.PI / 2) });
    expect(n).toMatchObject({ id: "tag", kind: "text", anchor: "image:mug" });
    n.position!.forEach((v, i) => expect(v).toBeCloseTo([0, 0.1, 0][i], 6)); // relative to the picture: the native view puts the node on it
  });

  it("find: an AR arrow points at the object and says how far; the floor map shows it and you", () => {
    const d = withPin(room, { id: "keys", label: "Keys", position: [3, 0, -4] });
    const cam = at([0, 1.5, 0]);
    const f = withFindArrow(d, cam, "keys"), arrow = f.entities.find((e) => e.id === "find-arrow")!, label = f.entities.find((e) => e.id === "find-arrow-label")!;
    expect(validateScene(f).ok).toBe(true);
    expect(label.text).toBe("5.2 m"); // 3 right, 1.5 down, 4 ahead
    const again = withFindArrow(f, at([0, 1.5, 0], 0.1), "keys");
    expect(again.entities.filter((e) => e.id === "find-arrow")).toHaveLength(1);
    // the arrow's up axis (cone tip) points at the target
    const tip = rotate(arrow.transform!.rotation!, [0, 1, 0]), want = [3 - arrow.transform!.position![0], -arrow.transform!.position![1] + 0, -4 - arrow.transform!.position![2]];
    const dir = tip.map((n) => n / Math.hypot(...tip)), w = want.map((n) => n / Math.hypot(...want));
    dir.forEach((n, i) => expect(n).toBeCloseTo(w[i], 5));
    const map = floorMap(d, { you: cam });
    expect(validateScene(map).ok).toBe(true);
    expect(map.entities.map((e) => e.id)).toEqual(expect.arrayContaining(["map-floor", "map-keys", "map-you"]));
    const keys = worldPoses(map)["map-keys"];
    expect(keys.position[0]).toBeGreaterThan(0); expect(keys.position[2]).toBeLessThan(0);
  });

  it("Echo game: sound gets louder and pans as you turn and walk; the web viewer wires panners", () => {
    const d: SceneDoc = { version: 1, mode: "ar", environment: { background: "#000000", lighting: "none" }, assets: [{ id: "ping", type: "audio", uri: "file:///ping.wav" }], anchors: [{ id: "world", kind: "world" }],
      entities: [{ id: "bell", kind: "audio", asset: "ping", parent: "world", transform: { position: [4, 0, 0] }, components: { audio: { loop: true, refDistance: 1, maxDistance: 10 } } }] };
    expect(validateScene(d).ok).toBe(true);
    const far = audioSources(d, at([0, 0, 0]))[0], near = audioSources(d, at([3, 0, 0]))[0];
    expect(near.gain).toBeGreaterThan(far.gain);
    expect(far.pan).toBeCloseTo(1, 5); // to the listener's right (facing -z)
    expect(audioSources(d, at([0, 0, 0], -Math.PI / 2))[0].pan).toBeCloseTo(0, 5); // facing it: centred
    expect(audioSources(d, at([-20, 0, 0]))[0].gain).toBe(0);
    const log: string[] = [], v = () => ({ value: 0 });
    const ctx: AudioLike = {
      createPanner: () => ({ positionX: v(), positionY: v(), positionZ: v(), refDistance: 0, maxDistance: 0, rolloffFactor: 0, distanceModel: "", panningModel: "", connect: () => log.push("pan>out"), disconnect: () => log.push("pan off") }),
      createGain: () => ({ gain: v(), connect: () => log.push("gain>pan") }), createBufferSource: () => ({ buffer: null, loop: false, connect: () => log.push("src>gain"), start: () => log.push("start"), stop: () => log.push("stop") }),
      destination: {}, listener: { positionX: v(), positionY: v(), positionZ: v(), forwardX: v(), forwardY: v(), forwardZ: v(), upX: v(), upY: v(), upZ: v() },
    };
    const s = spatialAudio(ctx, d, { ping: {} });
    s.update(at([1, 0, 0]));
    expect(s.ids).toEqual(["bell"]); expect(ctx.listener.positionX.value).toBe(1); expect(ctx.listener.forwardZ.value).toBeCloseTo(-1);
    s.stop(); expect(log).toContain("stop");
  });

  it("AR sports and Party game: physics hints and every viewer's view of one scene", () => {
    const d: SceneDoc = { version: 1, mode: "ar", environment: { physics: true }, anchors: [{ id: "court", kind: "plane", plane: "horizontal" }, { id: "wall", kind: "plane", plane: "vertical" }, { id: "spot", kind: "geo" }],
      entities: [
        { id: "floor", kind: "shape", shape: "plane", parent: "court", transform: { scale: [4, 1, 6] }, components: { physics: { body: "static" } } },
        { id: "ball", kind: "shape", shape: "sphere", parent: "court", transform: { position: [0, 1, 0], scale: 0.12 }, material: { color: "#ff8800" }, components: { physics: { body: "dynamic", mass: 0.6, restitution: 0.8 } } },
      ], interactions: [{ entity: "ball", trigger: "grab", action: { builtin: "set", args: { held: true } } }] };
    expect(validateScene(d).ok).toBe(true);
    expect(physicsHints(d).map((b) => [b.id, b.body, b.mass, b.restitution])).toEqual([["floor", "static", 0, 0.3], ["ball", "dynamic", 0.6, 0.8]]);
    expect(physicsHints({ ...d, environment: {} })).toEqual([]);
    expect(arConfig(d)).toMatchObject({ planes: "both", fallbacks: ["spot"] });
    expect(toNodes(d).map((n) => [n.id, n.kind])).toEqual([["floor", "plane"], ["ball", "sphere"]]);
    expect(flat2d(d).find((f) => f.id === "ball")).toMatchObject({ kind: "circle", color: "#ff8800" });
  });

  it("native viewers: an image anchor's width sizes the picture; sounds, bodies and persist follow their anchor", () => {
    const d: SceneDoc = { version: 1, mode: "ar", environment: { physics: true }, persist: { key: "echo", scope: "workspace" },
      assets: [{ id: "pic", type: "image", uri: "file:///p.png" }, { id: "ping", type: "audio", uri: "file:///ping.wav" }],
      anchors: [{ id: "world", kind: "world" }, { id: "board", kind: "image", image: "pic", width: 0.3, transform: { scale: 0.09 } }],
      entities: [{ id: "bell", kind: "audio", asset: "ping", parent: "board", transform: { position: [0, 0.2, 0] }, components: { audio: { loop: true, maxDistance: 8 } } },
        { id: "ball", kind: "shape", shape: "sphere", parent: "world", transform: { position: [0, 1, -1], scale: 0.1 }, components: { physics: { body: "dynamic", mass: 2 } } }] };
    expect(validateScene(d).ok).toBe(true);
    expect(toImages(d)).toEqual([{ id: "board", src: "file:///p.png", width: 0.3 }]); // width wins over transform.scale
    const s = arScene(d, { board: at([2, 0, 0]) });
    expect(s.audio).toEqual([{ id: "bell", anchor: "image:board", uri: "file:///ping.wav", position: [0, 0.2, 0], spatial: true, loop: true, volume: 1, refDistance: 1, maxDistance: 8, rolloff: 1 }]);
    expect(s.bodies).toEqual([{ id: "ball", anchor: "world", body: "dynamic", shape: "sphere", mass: 2, restitution: 0.3, friction: 0.5, position: [0, 1, -1], size: [0.1, 0.1, 0.1] }]);
    expect(s.persist).toEqual({ key: "echo", scope: "workspace" });
    expect(JSON.parse(readFileSync("modules/utopia-ar/smoke/scene.fixture.json", "utf8"))).toEqual(JSON.parse(JSON.stringify(s))); // what the native smoke decodes is what the adapter writes
    expect(arScene({ ...d, environment: {}, persist: undefined }).bodies).toEqual([]);
    expect(arScene({ ...d, persist: undefined })).not.toHaveProperty("persist");
  });
});
