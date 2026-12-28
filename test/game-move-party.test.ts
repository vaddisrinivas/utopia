// Move's hit burst stays on its ring in a turned AR stage; Party's end screen names everyone on top.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { winners } from "../games/party/src/rules.js";

vi.mock("three", async (orig) => {
  const real = await orig<typeof import("three")>();
  return { ...real, WebGLRenderer: class { xr = { getController: () => new real.Group(), isPresenting: false }; domElement = {}; setPixelRatio() {} setSize() {} } };
});

it("the burst of a hit appears at the ring, however the stage stands in the room", async () => {
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) });
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  vi.stubGlobal("devicePixelRatio", 1);
  const { createScene } = await import("../games/move/src/scene.js");
  const R = JSON.parse(readFileSync("games/move/games/jabline.move.json", "utf8"));
  const s = createScene({ appendChild() {} }, R, { travel: 2, notes: [], bars: [] });
  s.world.position.set(1, 1, -2);
  s.world.rotation.y = Math.PI / 2;
  s.world.scale.setScalar(0.3);
  s.burst(R.lanes[0].id);
  const ring = s.world.children.filter((m) => (m as THREE.Mesh).geometry?.type === "RingGeometry"), burst = ring.at(-1)!, lane = ring[0]!; // the lanes' rings come first, the hit's is added last
  expect(burst.getWorldPosition(new THREE.Vector3()).distanceTo(lane.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-6);
  vi.unstubAllGlobals();
});

it("everyone with the most points wins", () => {
  const rows = [{ id: "a", name: "Ann", pts: 5 }, { id: "b", name: "Bo", pts: 5 }, { id: "c", name: "Cy", pts: 1 }];
  expect(winners(rows).map((r: { name: string }) => r.name)).toEqual(["Ann", "Bo"]);
});
