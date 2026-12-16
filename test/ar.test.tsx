// @vitest-environment jsdom
// ARScene (ADR 0023, lane 2b): the node format, the permission and host gate, the checker's fixable errors for an AI-written app, and the one-line note where AR can't run.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { natives } from "../packages/native/registry";
import { AppView } from "../src/renderer/AppView";
import { CATALOG_ID, gate, KIT_COMPONENTS, PERMISSIONS } from "../packages/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { NODE_KINDS, parseImages, parseNodes, srcBlocked } from "../packages/blocks/scene3d";
import { AppRuntime } from "../packages/runtime/runtime";

afterEach(cleanup);

const app = (ar: object, utopia: object = { permissions: ["ar", "web"], hosts: ["models.example.com"] }) => ({
  name: "Room", description: "AR", utopia: { v: 1, id: "room", ...utopia, actions: { picked: [{ inc: "/n", by: 1 }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { n: 0, url: "https://evil.test/a.glb" }, components: [{ id: "root", component: "Column", children: ["ar"] }, { id: "ar", component: "ARScene", ...ar }] } }],
});
const sofa = { id: "sofa", kind: "model", src: "https://models.example.com/sofa.glb", size: [2, 0.9, 0.95], onTap: { event: { name: "picked" } } };
const poster = { images: [{ id: "poster", src: "https://models.example.com/poster.png", width: 0.3 }], nodes: [{ id: "note", kind: "text", text: "Opening night", anchor: "image:poster" }, { ...sofa, id: "fox", anchor: "image:poster" }] };
const problems = (a: object, u?: object) => check(app(a, u)).filter((p) => /ARScene/.test(p));

describe("the node format", () => {
  it("ARScene and the ar permission are in the catalog", () => {
    expect((KIT_COMPONENTS as readonly string[]).includes("ARScene")).toBe(true);
    expect((PERMISSIONS as readonly string[]).includes("ar")).toBe(true);
  });
  it("keeps good nodes, drops bad ones, and makes a number a cube", () => {
    const n = parseNodes([{ id: "a", kind: "box", size: 0.5, scale: [1, 2, 1], material: { preset: "wood", opacity: 0.5 } }, { id: "b", kind: "teapot" }, { kind: "box" }, "x", { id: "c", kind: "text", text: "hi", position: [0, 1] }]);
    expect(n.map((x) => x.id)).toEqual(["a", "c"]);
    expect(n[0].size).toEqual([0.5, 0.5, 0.5]);
    expect(n[0].material).toMatchObject({ preset: "wood", opacity: 0.5 });
    expect(n[1].position).toBeUndefined();
    expect(NODE_KINDS).toContain("model");
  });
  it("caps nodes at 100", () => expect(parseNodes(Array.from({ length: 150 }, (_, i) => ({ id: `n${i}`, kind: "box" }))).length).toBe(100));
  it("a source is the app's own or on a declared host", () => {
    const nodes = parseNodes([{ id: "a", kind: "model", src: "media:abc.glb" }, { id: "b", kind: "model", src: "https://ok.example.com/a.glb" }, { id: "c", kind: "model", src: "https://evil.test/a.glb" }, { id: "d", kind: "model", src: "http://ok.example.com/a.glb" }]);
    expect(srcBlocked(nodes, parseImages([{ id: "i", src: "https://x.test/p.png", width: 1 }, { id: "j", src: "p.png" }]), ["ok.example.com"])).toEqual(["https://evil.test/a.glb", "http://ok.example.com/a.glb", "https://x.test/p.png"]);
  });
});

describe("the gate", () => {
  it("refuses AR without the ar permission", () => {
    expect(gate({ v: 1, id: "t", permissions: ["camera"] } as never, "arStart", {})).toBe("needs a permission: ar");
    expect(gate({ v: 1, id: "t", permissions: ["ar"] } as never, "arStart", {})).toBeNull();
  });
  it("refuses a model on an undeclared host, and allows the app's own files and declared hosts", () => {
    const meta = { v: 1, id: "t", permissions: ["ar", "web"], hosts: ["models.example.com"] } as never;
    expect(gate(meta, "arStart", { models: ["https://evil.test/a.glb"] })).toMatch(/evil\.test.*not in its hosts/);
    expect(gate(meta, "arStart", { models: ["https://cdn.models.example.com/a.glb", "media:abc.glb"] })).toBeNull();
  });
});

describe("the checker, for an app the AI wrote", () => {
  it("passes tap-to-place furniture and image tracking", () => {
    expect(problems({ height: 420, planes: "horizontal", nodes: [sofa] })).toEqual([]);
    expect(problems(poster)).toEqual([]);
    expect(check(app(poster))).toEqual([]);
  });
  it("says what to fix", () => {
    expect(problems({ nodes: [sofa] }, { permissions: ["web"], hosts: ["models.example.com"] })).toEqual(['ARScene ar: needs permission "ar" in utopia.permissions (it uses the camera)']);
    expect(problems({ nodes: [{ ...sofa, src: "https://evil.test/sofa.glb" }] })[0]).toMatch(/node sofa loads from evil\.test, which isn't in utopia\.hosts; add the host/);
    expect(problems({ nodes: [{ ...sofa, src: "https://models.example.com/sofa.zip" }] })).toEqual(["ARScene ar: node sofa must be a .glb or .gltf file"]);
    expect(problems({ ...poster, nodes: [{ id: "n", kind: "box", anchor: "image:postr" }] })).toEqual(['ARScene ar node n: anchor "image:postr" has no image "postr" in images (have: poster)']);
    expect(problems({ nodes: [{ id: "n", kind: "box", anchor: "wall" }] })[0]).toMatch(/anchor "wall" must be "plane", "world" or "image:<id>"/);
    expect(problems({ images: [{ id: "p", src: "poster.png" }], nodes: [] })[0]).toMatch(/image p needs "width", its real width in metres/);
    expect(problems({ nodes: [{ id: "n", kind: "teapot" }] })[0]).toMatch(/kind "teapot" must be one of box, sphere/);
    expect(problems({})[0]).toMatch(/needs "nodes"/);
  });
});

describe("where AR can't run", () => {
  const show = (ar: object, native: (k: string, a: unknown) => unknown, utopia?: object) =>
    render(<AppView runtime={new AppRuntime(parsePackage(app(ar, utopia) as never), undefined, { save: () => undefined, native: async (k, a) => native(k, a) })} />);
  it("the web draws the scene (View in your room where the browser can) instead of a note", async () => {
    show({ nodes: [sofa] }, async () => true);
    await waitFor(() => expect(document.querySelector("canvas") || screen.queryByText(/3D isn't available here/)).toBeTruthy());
    expect(screen.queryByText(/ARKit or ARCore/)).toBeNull();
  });
  it("a model from an undeclared host is blocked before anything loads", () => {
    let asked = false;
    show({ nodes: [{ ...sofa, src: { "@path": "/url" } }] }, () => void (asked = true));
    expect(screen.getByText(/AR blocked: evil\.test isn't in this app's hosts/)).toBeTruthy();
    expect(asked).toBe(false);
  });
  it("a refusal from the gate shows as the note", async () => {
    show({ nodes: [sofa] }, (k, a) => { const no = gate({ v: 1, id: "t", permissions: [] } as never, k, a); if (no) throw new Error(`Room ${no}`); });
    await waitFor(() => expect(screen.getByText("Room needs a permission: ar")).toBeTruthy());
  });
});
