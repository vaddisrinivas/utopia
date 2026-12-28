// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID, KIT_COMPONENTS } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";
import { gltfProblem, MAX_MODEL_BYTES, parseNodes, parseScene, srcBlocked, srcOk } from "@utopia/blocks/scene3d";

const tokens = { accent: "#3d6fff", bg: "#101010", danger: "#ff0000" };
const app = (components: object[], hosts: string[] = []) => ({
  name: "T", description: "t", utopia: { v: 1, id: "t", ...(hosts.length ? { permissions: ["web"], hosts } : {}) },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { x: 1, nodes: [], env: "day", cam: {} }, components: [{ id: "root", component: "Column", children: components.map((_, i) => `s${i}`) }, ...components.map((c, i) => ({ ...c, id: `s${i}` }))] } }],
});
const scene = (c: object) => ({ component: "Scene3D", ...c });

describe("Scene3D contract", () => {
  it("holds still from its first frame when motion is reduced", () => expect(readFileSync("packages/native/scene3dEngine.ts", "utf8")).toMatch(/mine\.still = calm\.current;\s+mine\.set\(/));
  it("is in the catalog", () => expect((KIT_COMPONENTS as readonly string[]).includes("Scene3D")).toBe(true));
  it("fills defaults and clamps", () => {
    const s = parseScene({ nodes: [{ id: "a", kind: "box", size: [1, 2, 3], position: [1e9, 0, 0], scale: 2 }], camera: { fov: 500 }, autoRotate: true }, tokens);
    expect(s).toMatchObject({ width: 300, height: 300, environment: "studio", spin: 20, background: "#101010", camera: { kind: "orbit", fov: 120, position: [0, 1.5, 4] } });
    expect(s.nodes[0]).toMatchObject({ position: [10000, 0, 0], scale: [2, 2, 2], size: [1, 2, 3], look: { color: "#3d6fff", metal: 0 } });
  });
  it("takes theme names and hex colours, and refuses anything else", () => {
    const m = (color: unknown) => parseScene({ nodes: [{ id: "a", kind: "box", size: 1, material: { color } }] }, tokens).nodes[0].look.color;
    expect([m("danger"), m("#0f0"), m("#00ff00"), m("rgb(1,2,3)"), m("url(x)")]).toEqual(["#ff0000", "#00ff00", "#00ff00", "#3d6fff", "#3d6fff"]);
  });
  it("drops unknown kinds, keeps nested groups, caps depth and count", () => {
    const deep = (n: number): object => ({ kind: "group", id: `g${n}`, children: n ? [deep(n - 1), { kind: "box", size: 1 }] : [] });
    const s = parseScene({ nodes: [{ kind: "wormhole" }, deep(10), ...Array.from({ length: 300 }, () => ({ kind: "sphere", size: 1 }))] }, tokens);
    let depth = 0;
    for (let n = s.nodes[0]; n?.children?.length; n = n.children[0]) depth++;
    expect(depth).toBeLessThanOrEqual(6);
    expect(s.nodes.length).toBeLessThan(200);
    expect(new Set(s.nodes.map((n) => n.id)).size).toBe(s.nodes.length);
  });
  it("takes the shared node format: a number is a cube, two numbers get a depth, rotation is degrees, a preset has its own colour", () => {
    const [a, b, c] = parseScene({ nodes: [{ id: "a", kind: "box", size: 0.5 }, { id: "b", kind: "text", text: "hi", size: [0.3, 0.08] }, { id: "c", kind: "sphere", size: 1, rotation: [0, 90, 0], material: { preset: "gold" } }] }, tokens).nodes;
    expect([a.size, b.size, c.rotation, c.look.color, c.look.metal]).toEqual([[0.5, 0.5, 0.5], [0.3, 0.08, 0.02], [0, 90, 0], "#facc15", 1]);
    expect(parseNodes([{ id: "x", kind: "box" }, { id: "x", kind: "box" }]).map((n) => n.id)).toEqual(["x", "x#1"]);
  });
  it("lights take the AR scale and a direction", () => {
    expect(parseScene({ lights: [{ kind: "directional", direction: [0, -1, 0], intensity: 800 }, { kind: "bogus" }] }, tokens).lights.map((l) => [l.kind, l.intensity, l.direction])).toEqual([["directional", 800, [0, -1, 0]], ["directional", undefined, undefined]]);
  });
  it("no auto-rotate from a first-person camera", () => expect(parseScene({ camera: { kind: "first" }, autoRotate: true }, tokens).spin).toBe(0));
});

describe("models", () => {
  const hosts = ["models.example.com"];
  it("come from the app or a declared https host only", () => {
    expect(["blob:x", "data:model/gltf-binary;base64,AA", "chair.glb", "https://models.example.com/a.glb", "https://cdn.models.example.com/a.glb"].every((s) => srcOk(s, hosts))).toBe(true);
    expect(["https://evil.test/a.glb", "http://models.example.com/a.glb", "//evil.test/a.glb", "ftp://models.example.com/a.glb"].some((s) => srcOk(s, hosts))).toBe(false);
    expect(srcBlocked([{ children: [{ src: "https://evil.test/a.glb" }] }, { src: "https://models.example.com/a.glb" }], [], hosts)).toEqual(["https://evil.test/a.glb"]);
  });
  it("the check refuses an undeclared host", () => {
    const out = check(app([scene({ id: "m", nodes: [{ id: "m", kind: "model", src: "https://models.example.com/a.glb", size: 1 }] })], ["other.example.com"]));
    expect(out).toEqual([expect.stringContaining("isn't in this app's hosts")]);
  });
  const glb = (json: object, pad = 0) => {
    const j = new TextEncoder().encode(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4)), out = new Uint8Array(20 + j.length + pad), v = new DataView(out.buffer);
    out.set(new TextEncoder().encode("glTF")); v.setUint32(4, 2, true); v.setUint32(8, out.length, true); v.setUint32(12, j.length, true); out.set(j, 20);
    return out;
  };
  it("a glb or gltf with everything inside passes", () => {
    expect(gltfProblem(glb({ asset: { version: "2.0" }, buffers: [{ byteLength: 4 }] }))).toBeUndefined();
    expect(gltfProblem(new TextEncoder().encode(JSON.stringify({ asset: { version: "2.0" }, buffers: [{ uri: "data:application/octet-stream;base64,AAAA", byteLength: 3 }] })))).toBeUndefined();
  });
  it("refuses files beyond the cap, outside references and non-glTF", () => {
    expect(gltfProblem(glb({ asset: { version: "2.0" } }, MAX_MODEL_BYTES))).toMatch(/over 25 MB; use a smaller/);
    expect(gltfProblem(new TextEncoder().encode(JSON.stringify({ asset: { version: "2.0" }, images: [{ uri: "https://evil.test/t.png" }] })))).toMatch(/outside itself/);
    expect(gltfProblem(new TextEncoder().encode("<html>"))).toMatch(/isn't glTF/);
    expect(gltfProblem(new TextEncoder().encode("{}"))).toMatch(/isn't glTF/);
  });
});

describe("what the assistant writes", () => {
  const chair = scene({
    id: "chair", width: 320, height: 240, autoRotate: true, environment: "studio", camera: { kind: "orbit", position: [2, 2, 3] },
    nodes: [{ id: "chair", kind: "group", position: [0, 0, 0], children: [
      { id: "seat", kind: "box", size: [1, 0.1, 1], material: { preset: "plastic", color: "accent" } },
      { id: "leg", kind: "cylinder", size: [0.1, 0.5], position: [0.4, -0.3, 0.4], material: { preset: "metal" } },
      { id: "emblem", kind: "extrude", path: "M0 0 L100 0 L50 80 Z", size: [0.1, 0.1, 0.1], scale: 0.3 },
    ] }],
  });
  const viewer = scene({ id: "v", nodes: [{ id: "m", kind: "model", src: "https://models.example.com/robot.glb", size: 2, animation: "Walk" }], lights: [{ kind: "point", position: [0, 3, 0], intensity: 2 }] });
  const menu = scene({ id: "menu", camera: { kind: "fixed" }, nodes: ["Play", "Quit"].map((t, i) => ({ id: t, kind: "text", text: t, size: [1, 0.5, 0.1], position: [0, 1 - i, 0], onTap: { event: { name: t.toLowerCase() } } })) });
  it("validate", () => {
    expect(check(app([chair]))).toEqual([]);
    expect(check(app([viewer], ["models.example.com"]))).toEqual([]);
    expect(check(app([menu]))).toEqual([]);
  });
  it("values bound to the app's data are left to run time", () => {
    expect(check(app([scene({ id: "b", nodes: { "@path": "/nodes" }, environment: { "@path": "/env" }, camera: { "@path": "/cam" } })]))).toEqual([]);
  });
  it("a broken scene says what to change", () => {
    const bad = scene({ id: "bad", environment: "space", camera: { kind: "orbital" }, nodes: [
      { id: "a", kind: "cube", size: [1, 1, 1] },
      { id: "b", kind: "box" },
      { id: "c", kind: "model", src: "https://evil.test/x.glb" },
      { id: "d", kind: "group", children: [{ id: "e", kind: "sphere", material: { preset: "chrome" } }] },
      { id: "f", kind: "text" },
    ] });
    const out = check(app([bad], ["models.example.com"]));
    expect(out).toEqual(expect.arrayContaining([
      expect.stringContaining('environment "space" isn\'t known; use studio, day, sunset, night, none'),
      expect.stringContaining('camera kind "orbital" isn\'t known; use orbit, fixed, first'),
      expect.stringContaining('nodes[0] "a" has kind "cube", which isn\'t known; use box, sphere, plane, cylinder, text, model, extrude, group'),
      expect.stringContaining('nodes[1] "b" is a box and needs size: [width, height, depth] in metres'),
      expect.stringContaining('nodes[2] "c" model https://evil.test/x.glb isn\'t in this app\'s hosts; add its host to utopia.hosts'),
      expect.stringContaining('nodes[3] "d".children[0] "e" is a sphere and needs size: 0.5 (the diameter in metres)'),
      expect.stringContaining('material preset "chrome" isn\'t known; use plastic, metal, wood, rubber, gold, glass, matte, emissive, wire'),
      expect.stringContaining('nodes[4] "f" is a text and needs text: "Hello"'),
    ]));
  });
  it("a model address read from data is checked again when it runs", () => {
    const pkg = app([scene({ id: "v", nodes: [{ id: "m", kind: "model", src: { "@path": "/src" }, size: 1 }] })], ["models.example.com"]);
    (pkg.messages[0].createSurface.dataModel as Record<string, unknown>).src = "https://evil.test/robot.glb";
    render(<AppView runtime={new AppRuntime(parsePackage(pkg as never), undefined, { save: () => undefined, native: async () => undefined })} />);
    expect(screen.getByText(/Model blocked: evil.test isn't in this app's hosts/)).toBeTruthy();
  });
});
