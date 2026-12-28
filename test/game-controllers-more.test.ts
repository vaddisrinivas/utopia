// The smaller engines' controllers: Move's menu, Stack's versus guest, the XR buttons, and what one player writes to a room.
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { engine, QUIET } from "./helpers/engine";

const any = "const any = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : any()), apply: () => any() });";
const bridge = { "bridge.js": "export const me = { id: 'me', name: 'Me' }; export const ok = (p) => p.catch(() => null); export const bridge = () => window.__br;" };
const br = (extra = {}) => ({ load: async () => null, save: async () => {}, put: vi.fn(), leave() {}, score: async () => {}, scores: async () => [], ...extra });
const settle = () => new Promise((r) => setTimeout(r, 30));

it("Move: tapping the chosen difficulty keeps the paused session; another one starts over and says so", async () => {
  const w = await engine("move", { ...QUIET, ...bridge, "scene.js": `${any} export const createScene = any;`, "view2d.js": `${any} export const createView2D = any;` }, { __br: br() });
  const eng = w.__eng, click = (s: string) => w.document.querySelector<HTMLElement>(s)!.click();
  eng.start();
  eng.menu();
  click(`[data-l="${eng.level()}"]`);
  expect(w.document.querySelector('[data-a="play"]')!.textContent).toBe("Resume");
  click(`[data-l]:not([data-l="${eng.level()}"])`);
  expect(w.document.querySelector('[data-a="play"]')!.textContent).toBe("Start");
});

it("Stack: a guest who is not let in yet asks again when the room changes", async () => {
  let room!: (s: unknown) => void;
  const b = br({ join: async (_: string, f: typeof room) => void (room = f) });
  const w = await engine("stack", { ...QUIET, ...bridge, "view2d.js": `${any} export const createView2D = any; export const drawMini = () => {}; export const drawRows = () => {};`, "view3d.js": `${any} export const createView3D = any;` }, { __br: b }, "?game=rubble-race");
  w.__eng.menu();
  w.document.querySelector<HTMLInputElement>("#invite")!.value = "invite";
  w.document.querySelector<HTMLElement>('[data-a="join"]')!.click();
  await settle();
  expect(b.put).toHaveBeenCalledTimes(1); // refused until the host lets the guest in: nothing of ours is in the room
  room({ host: { name: "H", host: true, state: "lobby" } });
  expect(b.put).toHaveBeenCalledTimes(2);
  room({ host: { name: "H", host: true, state: "lobby" }, me: { name: "Me", ready: true } });
  expect(b.put).toHaveBeenCalledTimes(2);
});

it("VR and AR buttons of a scene that is gone go with it", async () => {
  const { setupXR } = await import("../games/shared/xr.js");
  const slot: { nodes: any[]; append(n: any): void } = { nodes: [], append(n) { n.remove = () => void this.nodes.splice(this.nodes.indexOf(n), 1); this.nodes.push(n); } };
  const el = (): any => ({ dataset: {}, classList: { add() {}, remove() {} }, append() {}, addEventListener() {}, remove() {}, querySelector: () => el(), querySelectorAll: () => [] });
  vi.stubGlobal("document", { createElement: el, body: { append() {}, appendChild() {} } });
  vi.stubGlobal("navigator", { userAgent: "", maxTouchPoints: 0, xr: { isSessionSupported: async () => true } });
  vi.stubGlobal("window", {});
  vi.stubGlobal("addEventListener", () => {});
  const renderer = { xr: { getController: () => new THREE.Group(), addEventListener() {}, setReferenceSpaceType() {}, isPresenting: false }, domElement: el() };
  const make = () => setupXR({ renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), world: new THREE.Group(), size: 1, metres: 1, vr: true, slot, buttons: [] });
  const one = make();
  await settle();
  one.dispose();
  const late = make();
  late.dispose(); // before the browser answered
  make();
  await settle();
  expect(slot.nodes).toHaveLength(2);
  vi.unstubAllGlobals();
});

it("Tap: Move does nothing on a phone that can't find surfaces, rather than hide the game for good", async () => {
  const { setupXR } = await import("../games/tap/src/xr.js");
  const clicks: Record<string, () => void> = {};
  const button = (a: string): any => ({ dataset: { a }, classList: { remove() {}, toggle() {} }, addEventListener: (_: string, f: () => void) => void (clicks[a] = f) });
  const el = (): any => ({ classList: { toggle() {} }, append() {}, addEventListener() {}, querySelector: button, querySelectorAll: () => ["move", "exit"].map(button) });
  vi.stubGlobal("document", { createElement: el, body: el() });
  const session = { addEventListener() {}, requestReferenceSpace: async () => ({}), requestHitTestSource: async () => Promise.reject(new Error("no hit test")) };
  vi.stubGlobal("navigator", { userAgent: "", xr: { requestSession: async () => session } });
  const renderer = { xr: { getController: () => new THREE.Group(), setReferenceSpaceType() {}, setSession: async () => {} } };
  const world = new THREE.Group();
  const xr = setupXR({ v3: { renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), world }, root: el(), region: () => ({ w: 1, h: 1 }), inputKind: () => "tap", release() {}, changed() {} });
  await xr.start("ar");
  clicks.move!();
  expect(world.visible).toBe(true);
  vi.unstubAllGlobals();
});

it("a player writes their own part over what the room holds now, not over an old copy", async () => {
  let state: Record<string, unknown> = { other: 1 };
  const room = { join: async () => {}, get: async () => ({ state }), set: async (s: typeof state) => void (state = s), leave: async () => {}, subscribe: (f: (r: unknown) => void) => (f({ state }), () => {}) };
  vi.stubGlobal("window", { utopia: { room }, parent: {} });
  vi.stubGlobal("location", { search: "" });
  const { bridge: real, me } = await import("../games/shared/bridge.js");
  const b = real("x");
  await b.join("i", () => {});
  state = { other: 2 }; // the other player moved; the subscription has not looked yet
  await b.put("mine");
  expect(state).toEqual({ other: 2, [me.id]: "mine" });
  vi.unstubAllGlobals();
});
