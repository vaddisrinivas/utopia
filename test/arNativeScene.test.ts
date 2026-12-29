import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { arSceneJson } from "../src/parts/ar/screen";
import { arSounds } from "@utopia/native/sceneExport";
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

describe("a sound from a web address", () => {
  const web = arSceneJson(doc);
  it("is handed to the native view as a file, which is all an iPhone plays", async () => {
    const save = vi.fn(async (name: string) => `file:///cache/${name}`);
    const s = JSON.parse(await arSounds(web, async () => new Response(new Uint8Array([1])), save));
    expect(s.audio[0].uri).toMatch(/^file:\/\/\/cache\/ar-sound-.+\.mp3$/);
    expect(s.bodies).toHaveLength(1);
  });
  it("that can't be kept (no room) doesn't either", async () => expect(await arSounds(web, async () => new Response(new Uint8Array([1])), async () => { throw new Error("ENOSPC"); })).toBe(web));
  it("that can't be fetched doesn't stop the scene", async () => expect(await arSounds(web, async () => { throw new Error("offline"); }, vi.fn())).toBe(web));
});

describe("what the native AR sources do with a scene", () => {
  const src = (f: string) => readFileSync(`modules/utopia-ar/${f}`, "utf8"), K = "android/src/main/java/expo/modules/utopiaar/";
  it("an iPhone reads the scene's gravity", () => { expect(src("ios/ArScene.swift")).toContain("forKey: .gravity"); expect(src("ios/UtopiaArView.swift")).toContain("ArPhysics.gravity(self.spec.gravity, on: parent)"); });
  it("Android lets a thing fall only once it is in the room, and no table above it is its floor", () => {
    expect(src(`${K}UtopiaArView.kt`)).toContain("p.step(dt) { it in bodyNodes }");
    expect(src(`${K}ArPhysics.kt`)).toMatch(/if \(it <= y\) floor = maxOf\(floor, it\)/);
  });
  it("Android saves the room on the thread that draws it", () => expect(src(`${K}UtopiaArModule.kt`)).toContain("saveWorld() ?: false }.runOnQueue(Queues.MAIN)"));
  it("the iPhone's room lets go of its sounds before the next scene brings its own", () => expect(readFileSync("modules/utopia-ar/ios/ArSpatialAudio.swift", "utf8")).toMatch(/engine\.stop\(\)\s*players\.values\.forEach\(engine\.detach\)[^\n]*\n\s*players = \[:\]; sources = \[:\]/));
  it("Android asks again while the phone's AR support is still being looked up", () => expect(src(`${K}UtopiaArModule.kt`)).toContain("if (!found.isTransient) break"));
});

describe("AR physics gravity and kept poses (ADR 0086)", () => {
  it("adds gravity when bodies exist, default earth", () => expect(JSON.parse(arSceneJson(doc)).gravity).toEqual([0, -9.81, 0]));
  it("uses the given gravity", () => expect(JSON.parse(arSceneJson(doc, { gravity: [0, -1.6, 0] })).gravity).toEqual([0, -1.6, 0]));
  it("restores a kept pose over the authored one", () => expect(JSON.parse(arSceneJson(doc, { poses: { pin: [1, 2, 3] } })).bodies[0].position).toEqual([1, 2, 3]));
  it("has no gravity without bodies", () => expect(JSON.parse(arSceneJson()).gravity).toBeUndefined());
});
