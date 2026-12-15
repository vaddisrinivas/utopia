// The scene as a USDZ built on the device for AR Quick Look (ADR 0049): bytes are a zip with a usda, cached by scene, capped, with plain errors.
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { anchorsOf, partsOf, sceneFile, hashOf } from "../packages/native/sceneExport";

// node has no FileReader (browsers and React Native do); GLTFExporter reads its blobs with one
class Reader { result: unknown; onloadend: (() => void) | null = null; onload: (() => void) | null = null; readAsArrayBuffer(b: Blob) { void b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); this.onload?.(); }); } }
(globalThis as { FileReader?: unknown }).FileReader ??= Reader;
const scene = (color = "#ff0000") => {
  const root = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.3), new THREE.MeshStandardMaterial({ color }));
  root.add(m); root.position.set(5, 0, 5); root.rotation.y = 1; // placed and spun in the view: the export is at the origin
  return root;
};
describe("sceneFile", () => {
  it("builds a USDZ zip with the usda inside", async () => {
    const b = await sceneFile(scene(), "usdz", "t-basic");
    expect(b.byteLength).toBeGreaterThan(200);
    expect(String.fromCharCode(...b.subarray(0, 2))).toBe("PK");
    expect(Buffer.from(b).toString("latin1")).toMatch(/\.usda/);
  });
  it("builds a glb for Android's native viewer", async () => {
    const b = await sceneFile(scene(), "glb", "t-glb");
    expect(Buffer.from(b.subarray(0, 4)).toString()).toBe("glTF");
  });
  it("is cached by the scene's hash, and the hash follows the scene", async () => {
    const a = sceneFile(scene(), "usdz", "t-cache");
    expect(sceneFile(scene("#00ff00"), "usdz", "t-cache")).toBe(a);
    expect(hashOf([{ id: "a" }])).toBe(hashOf([{ id: "a" }]));
    expect(hashOf([{ id: "a" }])).not.toBe(hashOf([{ id: "b" }]));
  });
  it("says plainly when it is empty or too big, and doesn't remember the failure", async () => {
    await expect(sceneFile(new THREE.Group(), "usdz", "t-empty")).rejects.toThrow(/nothing in this scene/);
    await expect(sceneFile(scene(), "usdz", "t-big", 100)).rejects.toThrow(/limit is 0 MB/);
    await expect(sceneFile(scene(), "usdz", "t-big")).resolves.toBeTruthy();
  });
});

describe("one file per AR anchor", () => {
  const two = () => {
    const root = new THREE.Group();
    for (const [id, anchor] of [["sofa", undefined], ["lamp", undefined], ["note", "image:poster"]] as const) {
      const g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial());
      g.userData = { id, anchor }; g.add(m); root.add(g);
    }
    return root;
  };
  it("finds the anchors and the nodes each one places", () => {
    expect(anchorsOf(two())).toEqual(["plane", "image:poster"]);
    expect(partsOf(two(), "plane").map((o) => o.userData.id)).toEqual(["sofa", "lamp"]);
  });
  it("names each node n<i> in its file, so a native tap can say which one", async () => {
    const text = Buffer.from(await sceneFile(two(), "glb", "t-anchor", undefined, "plane")).toString("latin1");
    expect(text).toMatch(/"name":"n0"/);
    expect(text).toMatch(/"name":"n1"/);
    expect(text).not.toMatch(/"name":"n2"/);
  });
});
