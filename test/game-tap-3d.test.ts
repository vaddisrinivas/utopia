// Tap's 3D renderer (games/tap/src/view3d.js) with a stand-in for the graphics card: the AR window, and shapes that are kept.
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { box, ring } from "../games/tap/src/kit.js";
import { view3d } from "../games/tap/src/view3d.js";

vi.mock("three", async (orig) => ({ ...(await orig<typeof import("three")>()), WebGLRenderer: class { xr = {}; shadowMap = {}; setClearColor() {} setPixelRatio() {} setSize() {} render() {} } }));
const theme = { dark: true, sky: ["#101020", "#202040"], ground: "#303030", accent: "#ff8800", colors: ["#ff0000", "#00ff00"], ink: "#ffffff" };
const frame = { cam: { w: 4, h: 6, t: [0, 2, 0], dir: [0, 0, 1] } };
const meshes = (v: ReturnType<typeof view3d>) => v.pivot.children.filter((m: THREE.Object3D) => (m as THREE.Mesh).isMesh && m.visible) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];

it("in AR the world is cut to the game's window, and only there", () => {
  const v = view3d({}), draw = () => v.draw(frame, [box(0, 2, 0, 40, 1, 1, 0)], theme);
  draw();
  expect(meshes(v)[0]!.material.clippingPlanes).toBeNull();
  v.xr = true;
  v.world.position.set(1, 1, -2);
  draw();
  const planes = meshes(v)[0]!.material.clippingPlanes!, inside = (x: number, y: number) => planes.every((p) => p.distanceToPoint(v.pivot.localToWorld(new THREE.Vector3(x, y, 0))) >= 0);
  expect(v.renderer.localClippingEnabled).toBe(true); // without it three.js ignores the planes
  expect([inside(0, 2), inside(1.9, 4.9), inside(2.1, 2), inside(-2.1, 2), inside(0, 5.1), inside(0, -1.1)]).toEqual([true, true, false, false, false, false]);
});
it("a ring that grows frame by frame uses a handful of shapes, not one a frame", () => {
  const v = view3d({}), seen = new Set<unknown>();
  for (let i = 0; i < 200; i++) { v.draw(frame, [ring(0, 2, 0, 1 + i / 1000, 0.1, 0)], theme); seen.add(meshes(v)[0]!.geometry); }
  expect(seen.size).toBeLessThanOrEqual(4);
});
