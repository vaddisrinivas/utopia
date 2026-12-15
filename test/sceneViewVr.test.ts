// @vitest-environment jsdom
// Scene3D's system AR viewer ("View in your room") and VR: the checks, what opens where (and the plain notes where nothing can), the 25 MB cap, and the targets a VR scene gets.
import { describe, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "../packages/runtime/package";
import { MAX_MODEL_BYTES, NO_VIEWER, openInRoom, parseScene, roomView, sceneProblems, srcBlocked, vrNote } from "../packages/blocks/scene3d";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));

const HOSTS = ["models.example.com"], GLB = "https://models.example.com/a.glb", USDZ = "https://models.example.com/a.usdz";
const model = (extra: object = {}) => ({ id: "m", kind: "model", src: GLB, ...extra });
const scene = (extra: object = {}, nodes: object[] = [model({ usdz: USDZ })]) => ({ id: "s", nodes, ...extra });
const screen = (...components: object[]) => ({ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Column", children: components.map((_, i) => `c${i}`) }, ...components.map((c, i) => ({ ...c, id: `c${i}` }))] } });
const pkg = (components: object[]) => ({ name: "p", description: "p", utopia: { v: 1, id: "p" }, messages: [screen(...components)] }) as unknown as UtopiaPackage;

describe("scene checks for usdz, viewInRoom and vr", () => {
  it("accepts a model with both files on a declared host", () => {
    expect(sceneProblems(scene({ viewInRoom: true, vr: true }), HOSTS)).toEqual([]);
  });
  it("says what is wrong with usdz", () => {
    expect(sceneProblems(scene({}, [{ id: "b", kind: "box", size: 1, usdz: USDZ }]), HOSTS).join()).toMatch(/usdz belongs on a model node/);
    expect(sceneProblems(scene({}, [model({ usdz: "https://evil.example.org/a.usdz" })]), HOSTS).join()).toMatch(/usdz must be an https link on a host in utopia.hosts/);
    expect(sceneProblems(scene({}, [model({ usdz: "models/a.usdz" })]), HOSTS).join()).toMatch(/usdz must be an https link/);
    expect(sceneProblems(scene({}, [model({ usdz: "https://models.example.com/a.glb" })]), HOSTS).join()).toMatch(/usdz must be a \.usdz file/);
    expect(sceneProblems(scene({}, [model({ usdz: { "@path": "/u" } })]), HOSTS)).toEqual([]); // bound: checked when it runs
  });
  it("says what is wrong with viewInRoom and vr", () => {
    expect(sceneProblems(scene({ viewInRoom: true }, [{ id: "b", kind: "box", size: 1 }]), HOSTS).join()).toMatch(/no model node/);
    expect(sceneProblems(scene({ viewInRoom: true }, [model({ src: "models/a.glb" })]), HOSTS).join()).toMatch(/https link on a host in utopia.hosts; the system AR viewer can't read a file inside the app/);
    expect(sceneProblems(scene({ vr: "yes", viewInRoom: 1 }), HOSTS).join()).toMatch(/vr must be true or false[\s\S]*viewInRoom must be true or false/);
    expect(sceneProblems(scene({ vr: { "@path": "/vr" } }), HOSTS)).toEqual([]);
  });
  it("blocks a usdz on an undeclared host at run time", () => {
    const parsed = parseScene({ nodes: [model({ usdz: "https://other.example.org/a.usdz" })] }, { accent: "#fff", bg: "#000" });
    expect(srcBlocked(parsed.nodes, [], HOSTS)).toEqual(["https://other.example.org/a.usdz"]);
    expect(srcBlocked(parseScene({ nodes: [model({ usdz: USDZ })] }, { accent: "#fff", bg: "#000" }).nodes, [], HOSTS)).toEqual([]);
  });
  it("reads vr and viewInRoom only when they are true", () => {
    const t = { accent: "#fff", bg: "#000" };
    expect(parseScene({ vr: true, viewInRoom: true }, t)).toMatchObject({ vr: true, viewInRoom: true });
    expect(parseScene({ vr: "true" }, t)).toMatchObject({ vr: false, viewInRoom: false });
  });
});

describe("View in your room: what opens where", () => {
  const nodes = parseScene({ nodes: [{ id: "g", kind: "group", children: [model({ usdz: USDZ })] }] }, { accent: "#fff", bg: "#000" }).nodes;
  it("says it needs the phone app on the web, Mac and Windows", () => {
    expect(roomView(nodes, null, HOSTS)).toEqual({ note: NO_VIEWER });
  });
  it("opens the USDZ in AR Quick Look on iOS and the glb in Scene Viewer on Android", () => {
    expect(roomView(nodes, "ios", HOSTS)).toEqual({ url: USDZ });
    const a = roomView(nodes, "android", HOSTS) as { url: string };
    expect(a.url).toBe(`https://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(GLB)}&mode=ar_preferred`);
  });
  it("iOS with no usdz (a glb only, or primitives) asks the shell to build one", () => {
    const glbOnly = parseScene({ nodes: [model()] }, { accent: "#fff", bg: "#000" }).nodes;
    expect(roomView(glbOnly, "ios", HOSTS)).toEqual({ build: true });
    expect(roomView([], "ios", HOSTS)).toEqual({ build: true });
    expect(roomView(glbOnly, "android", HOSTS)).toHaveProperty("url"); // Android is fine with the glb
  });
  it("re-checks the host every time", () => {
    expect(roomView(nodes, "ios", ["other.example.org"])).toEqual({ note: expect.stringContaining("isn't in this app's hosts") });
    expect(roomView(nodes, "android", [])).toEqual({ note: expect.stringContaining("isn't in this app's hosts") });
  });
  it("refuses a file inside the app, and a scene with no model", () => {
    const local = parseScene({ nodes: [model({ src: "models/a.glb" })] }, { accent: "#fff", bg: "#000" }).nodes;
    expect(roomView(local, "android", HOSTS)).toEqual({ note: expect.stringMatching(/https link.*inside the app/) });
    expect(roomView([], "android", HOSTS)).toEqual({ note: expect.stringContaining("no model") });
  });
  it("opens only within the 25 MB cap", async () => {
    const open = vi.fn(async () => undefined), link = { url: USDZ };
    expect(await openInRoom(link, { head: async () => 1024, open })).toBeUndefined();
    expect(open).toHaveBeenCalledWith(USDZ);
    expect(await openInRoom(link, { head: async () => undefined, open })).toBeUndefined(); // size not told: allowed
    open.mockClear();
    expect(await openInRoom(link, { head: async () => MAX_MODEL_BYTES + 1, open })).toMatch(/limit is 25 MB/);
    expect(await openInRoom(link, { head: async () => { throw new Error("offline"); }, open })).toMatch(/Couldn't reach/);
    expect(await openInRoom({ note: "nope" }, { head: async () => 0, open })).toBe("nope");
    expect(open).not.toHaveBeenCalled();
  });
  it("checks the glb behind a Scene Viewer link, not the viewer's address", async () => {
    const head = vi.fn(async () => 1);
    await openInRoom(roomView(nodes, "android", HOSTS), { head, open: async () => undefined });
    expect(head).toHaveBeenCalledWith(GLB);
  });
});

describe("VR comfort and targets", () => {
  it("has a comfort note that says reduce motion pauses animations", () => {
    expect(vrNote(false)).toMatch(/sit down.*Auto-rotate is off in VR\.$/);
    expect(vrNote(true)).toMatch(/Reduce motion is on/);
  });
  it("gives a scene the headset unless it says vr: false", async () => {
    const { derive, label } = await import("../packages/device/targets");
    expect(derive(pkg([{ component: "Scene3D", nodes: [] }])).devices).toEqual(["phone", "tablet", "desktop", "web", "headset"]);
    const vr = derive(pkg([{ component: "Scene3D", vr: true, nodes: [] }]));
    expect(vr.devices).toEqual(["phone", "tablet", "desktop", "web", "headset"]);
    expect(label(vr)).toBe("Works everywhere");
    expect(derive(pkg([{ component: "Scene3D", vr: false, nodes: [] }])).devices).not.toContain("headset");
  });
  it("drops the headset when another block does not run on one", async () => {
    const { derive } = await import("../packages/device/targets");
    expect(derive(pkg([{ component: "Scene3D", vr: true, nodes: [] }, { component: "ARScene", nodes: [] }])).devices).toEqual(["phone", "tablet", "desktop", "web", "headset"]);
  });
  it("names the AR viewer and VR in the block's fallback note", async () => {
    const { capOf } = await import("../packages/capabilities");
    expect(capOf("Scene3D")?.fallback).toMatch(/View in your room.*iPhone.*Android.*WebXR.*cardboard/);
  });
});
