// @vitest-environment jsdom
// AR and VR in the shared engines (games/shared/xr.js) and Board (games/board/src/ar.js), with a stand-in for the phone: no surface to find, a scene that goes, gaze.
import * as THREE from "three";
import { beforeEach, expect, it, vi } from "vitest";
import { setupAR } from "../games/board/src/ar.js";
import { setupXR } from "../games/shared/xr.js";

type Opts = { surfaces?: boolean; blend?: string };
/** A renderer whose `xr` runs one session, like three's: it says when a session starts and ends. */
function phone({ surfaces = false, blend = "alpha-blend" }: Opts = {}) {
  const heard: (() => void)[] = [];
  const session = { environmentBlendMode: blend, requestReferenceSpace: async () => ({}), requestHitTestSource: async () => { if (!surfaces) throw new Error("no hit test"); return { cancel() {} }; }, addEventListener: (_: string, f: () => void) => void heard.push(f), end: vi.fn(async () => { now = null; heard.forEach((f) => f()); xr.dispatchEvent({ type: "sessionend" } as never); }) };
  let now: typeof session | null = null;
  const pads = [new THREE.Group(), new THREE.Group()], cam = new THREE.PerspectiveCamera();
  const xr = Object.assign(new THREE.EventDispatcher(), { getController: (i: number) => pads[i], getCamera: () => cam, getSession: () => now, setReferenceSpaceType() {}, async setSession(s: typeof session) { now = s; xr.dispatchEvent({ type: "sessionstart" } as never); } });
  Object.defineProperty(navigator, "xr", { configurable: true, value: { isSessionSupported: async () => true, requestSession: async () => session } });
  return { renderer: { xr }, session, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), world: new THREE.Group() };
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const press = (sel: string) => document.querySelector<HTMLElement>(sel)!.click();
async function shared(kind: "ar" | "vr", o: Opts = {}, extra: object = {}) {
  const p = phone(o), slot = document.body.appendChild(document.createElement("div"));
  const xr = setupXR({ ...p, size: 1, metres: 1, vr: "table", gaze: true, slot, ...extra });
  await settle();
  press(`[data-xr=${kind}]`);
  await settle();
  return { ...p, xr };
}
beforeEach(() => { document.body.innerHTML = '<div id="ui"></div><button id="btn-ar"></button><button id="btn-vr"></button>'; });

it("Build, Move and Stack: Move does nothing on a phone that can't find surfaces, and picks the game up on one that can", async () => {
  const none = await shared("ar");
  press("[data-a=move]");
  expect(none.world.visible).toBe(true);
  document.body.innerHTML = "";
  const some = await shared("ar", { surfaces: true });
  some.world.visible = true;
  press("[data-a=move]");
  expect(some.world.visible).toBe(false);
});
it("Board: Move does nothing on a phone that can't find surfaces", async () => {
  const p = phone();
  setupAR({ ...p, state: { cols: 8, rows: 8 }, hooks: new Set(), controls: {}, resize() {} }, {});
  press("#btn-ar");
  await settle();
  press("[data-a=move]");
  expect(p.world.visible).toBe(true);
});
it("a scene that goes during AR ends the session, and tells its game once", async () => {
  const onSession = vi.fn(), { xr, session } = await shared("ar", {}, { onSession });
  xr.dispose();
  await settle();
  expect(session.end).toHaveBeenCalledTimes(1);
  expect(onSession.mock.calls).toEqual([["ar", true], ["ar", false]]);
});
it("Board: the gaze dot shows in Cardboard VR and goes with the session", async () => {
  const p = phone({ blend: "opaque" }), hooks = new Set<(dt: number, t: number) => void>();
  setupAR({ ...p, state: { cols: 8, rows: 8 }, hooks, controls: {}, resize() {}, rayCell: () => -1 }, {});
  const dot = p.camera.children[0]!, draw = () => hooks.forEach((f) => f(0, 0));
  press("#btn-vr");
  await settle();
  draw();
  expect(dot.visible).toBe(true);
  await p.session.end();
  draw();
  expect(dot.visible).toBe(false);
});
