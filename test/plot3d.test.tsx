// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID, KIT_COMPONENTS } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";
import { MAX_TILT, deviceTilt, pointerTilt } from "@utopia/blocks/depth";
import { MAX_POINTS, plot3dProblems, plotScene, type PlotColors, type PlotOptions } from "@utopia/blocks/plot3d";
import { themePackProblems } from "@utopia/theme/packs";
import { REDUCE_MOTION_KEY } from "@utopia/theme/theme";

afterEach(() => { cleanup(); localStorage.clear(); });
const colors: PlotColors = { accent: "#3d6fff", text: "#ffffff", muted: "#999999", border: "#444444", raised: "#222222", series: ["#111111", "#222222", "#333333"] };
const opts = (o: Partial<PlotOptions> = {}): PlotOptions => ({ kind: "scatter", xKey: "x", yKey: "y", zKey: "z", labels: { x: "X", y: "Y", z: "Z" }, width: 320, height: 300, spin: 0, ...o });
const points = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i, y: i % 7, z: (i * 3) % 11, name: `r${i}` }));
const texts = (p: ReturnType<typeof plotScene>) => p.scene.nodes.filter((n) => n.kind === "text").map((n) => n.text);

describe("Plot3D layout", () => {
  it("is in the catalog", () => expect((KIT_COMPONENTS as readonly string[]).includes("Plot3D") && (KIT_COMPONENTS as readonly string[]).includes("Thumb3D")).toBe(true));
  it("a scatter has one instance per row, axes and labels, and orbits", () => {
    const p = plotScene(points(20), opts({ labels: { x: "Day", y: "Lane", z: "Score" } }), colors);
    const inst = p.scene.nodes.find((n) => n.id === "points")!.instances!;
    expect(inst.at).toHaveLength(20);
    expect(inst.color.every((c) => c === colors.accent)).toBe(true);
    expect(texts(p)).toEqual(expect.arrayContaining(["Day", "Lane", "Score"]));
    expect(p.scene.nodes.filter((n) => n.id.startsWith("axis-"))).toHaveLength(3);
    expect(p.scene.camera.kind).toBe("orbit");
  });
  it("caps points at 5000 and says how many were left out", () => {
    const p = plotScene(points(MAX_POINTS + 700), opts(), colors);
    expect(p.shown).toBe(MAX_POINTS);
    expect(p.total).toBe(MAX_POINTS + 700);
    expect(p.scene.nodes.find((n) => n.id === "points")!.instances!.at).toHaveLength(MAX_POINTS);
  });
  it("a tap target gives back its row, and nothing else does", () => {
    const rows = points(10), p = plotScene(rows, opts(), colors);
    expect(p.row("points:4")).toBe(4);
    expect([p.row("points"), p.row("points:99"), p.row("points:-1"), p.row("floor:x")]).toEqual([undefined, undefined, undefined, undefined]);
  });
  it("colours by series from the theme's colours", () => {
    const rows = [{ x: 1, y: 1, z: 1, g: "a" }, { x: 2, y: 2, z: 2, g: "b" }, { x: 3, y: 3, z: 3, g: "a" }];
    expect(plotScene(rows, opts({ seriesKey: "g" }), colors).scene.nodes.find((n) => n.id === "points")!.instances!.color).toEqual(["#111111", "#222222", "#111111"]);
  });
  it("words on an axis are places on the grid, in order seen; numbers are a line", () => {
    const rows = [{ x: "Mon", y: 0, z: 1 }, { x: "Tue", y: 5, z: 2 }];
    const p = plotScene(rows, opts(), colors);
    expect(texts(p)).toEqual(expect.arrayContaining(["Mon", "Tue", "0", "5"]));
  });
  it("bars: one box per filled cell, summed, each tap giving a row of that cell", () => {
    const rows = [{ x: "N", y: "Q1", z: 4 }, { x: "N", y: "Q2", z: 6 }, { x: "S", y: "Q1", z: 1 }, { x: "N", y: "Q1", z: 5 }];
    const p = plotScene(rows, opts({ kind: "bars" }), colors), bars = p.scene.nodes.find((n) => n.id === "bars")!.instances!;
    expect(bars.at).toHaveLength(3);
    const tall = bars.scale.map((s) => s[1]);
    expect(Math.max(...tall)).toBeCloseTo(tall[0], 5); // N/Q1 = 4 + 5 is the tallest
    expect([0, 1, 2].map((i) => p.row(`bars:${i}`))).toEqual([3, 1, 2]);
  });
  it("a surface is a mesh over the grid: two faces a cell, a row behind each", () => {
    const rows = [0, 1, 2].flatMap((x) => [0, 1, 2, 3].map((y) => ({ x, y, z: x * y })));
    const p = plotScene(rows, opts({ kind: "surface" }), colors), mesh = p.scene.nodes.find((n) => n.id === "surface")!.mesh!;
    expect(mesh.position).toHaveLength(12 * 3);
    expect(mesh.index).toHaveLength(2 * 3 * 2 * 3); // 2 x 3 cells, two triangles each
    expect(mesh.color).toHaveLength(12);
    expect(p.row("surface:0")).toBeDefined();
    expect(p.row("surface:12")).toBeUndefined();
  });
  it("a hole in the grid and rows that add up stay between the floor and the top, in real colours", () => {
    const rows = [{ x: 0, y: 0, z: 100 }, { x: 0, y: 0, z: 100 }, { x: 1, y: 0, z: 110 }, { x: 0, y: 1, z: 105 }];
    const mesh = plotScene(rows, opts({ kind: "surface" }), colors).scene.nodes.find((n) => n.id === "surface")!.mesh!, up = mesh.position.filter((_, i) => i % 3 === 1);
    expect(Math.min(...up)).toBeGreaterThanOrEqual(0); expect(Math.max(...up)).toBeLessThanOrEqual(3);
    expect(mesh.color!.every((c) => /^#[0-9a-f]{6}$/i.test(c))).toBe(true);
    const bars = plotScene(rows, opts({ kind: "bars" }), colors).scene.nodes; // the axis goes as high as the sum
    expect(Math.max(...bars.find((n) => n.id === "bars")!.instances!.scale.map((s) => s[1]))).toBeLessThanOrEqual(bars.find((n) => n.id === "axis-z")!.size[1] + 1e-9);
  });
  it("keeps a bar grid or surface under the cap however many categories there are", () => {
    const rows = Array.from({ length: MAX_POINTS }, (_, i) => ({ x: `a${i}`, y: `b${i}`, z: 1 }));
    expect(plotScene(rows, opts({ kind: "bars" }), colors).scene.nodes.find((n) => n.id === "bars")!.instances!.at.length).toBeLessThanOrEqual(70);
    const mesh = plotScene(rows, opts({ kind: "surface" }), colors).scene.nodes.find((n) => n.id === "surface")!.mesh!;
    expect(mesh.position.length / 3).toBeLessThanOrEqual(70 * 70);
  });
  it("empty and odd data draws an empty plot, not an error", () => {
    expect(() => plotScene([], opts(), colors)).not.toThrow();
    expect(() => plotScene([{ x: null, y: undefined, z: "n/a" }, {}], opts({ kind: "surface" }), colors)).not.toThrow();
    expect(plotScene([{ z: 1 }], opts(), colors).row("points:0")).toBeUndefined();
  });
});

describe("Plot3D checks", () => {
  const app = (components: object[]) => ({
    name: "T", description: "t", utopia: { v: 1, id: "t" },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows: [{ x: 1, y: 2, z: 3 }] }, components: [{ id: "root", component: "Column", children: components.map((_, i) => `s${i}`) }, ...components.map((c, i) => ({ ...c, id: `s${i}` }))] } }],
  });
  it("takes a bound list and every kind", () => {
    for (const kind of ["scatter", "bars", "surface"]) expect(check(app([{ component: "Plot3D", kind, data: { "@path": "/rows" } }]))).toEqual([]);
  });
  it("says what to change", () => {
    expect(plot3dProblems({ id: "p", kind: "pie", xKey: 3, width: -1 })).toEqual([
      expect.stringContaining('needs "data"'), expect.stringContaining('kind "pie" isn\'t known; use scatter, bars, surface'), expect.stringContaining("xKey must be a field name"), expect.stringContaining("width must be a number"),
    ]);
    expect(check(app([{ component: "Plot3D", kind: "donut", data: { "@path": "/rows" } }]))).toEqual([expect.stringContaining("kind")]);
  });
  it("Thumb3D needs a model or nodes, on a declared host", () => {
    expect(check(app([{ component: "Thumb3D", width: 64 }]))[0]).toMatch(/needs "src".*or "nodes"/);
    expect(check(app([{ component: "Thumb3D", src: "https://evil.test/a.glb" }]))[0]).toMatch(/isn't in this app's hosts/);
    expect(check(app([{ component: "Thumb3D", src: "chair.obj" }]))[0]).toMatch(/must be a .glb or .gltf/);
    expect(check(app([{ component: "Thumb3D", src: "chair.glb" }, { component: "Thumb3D", nodes: [{ id: "a", kind: "box", size: 1 }] }]))).toEqual([]);
    expect(check(app([{ component: "Thumb3D", nodes: [{ id: "a", kind: "box" }] }]))[0]).toMatch(/^Thumb3D .*is a box and needs size/);
  });
});

const run = (components: object[], data: object = {}, actions: object = {}) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: data, components: [{ id: "root", component: "Column", children: components.map((_, i) => `s${i}`) }, ...components.map((c, i) => ({ ...c, id: `s${i}` }))] } }],
  } as never);
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};

describe("Plot3D without WebGL or WebGPU", () => {
  it("shows the 2D Plot of the same data", async () => {
    // jsdom has neither, which is the case to cover
    run([{ component: "Plot3D", kind: "bars", data: { "@path": "/rows" }, xKey: "region", zKey: "sales", title: "Sales" }], { rows: [{ region: "North", sales: 12 }, { region: "South", sales: 9 }] });
    expect(await screen.findByText("North")).toBeTruthy();
    expect(await screen.findByText("South")).toBeTruthy();
  });
  it("says so when there is no data", () => {
    run([{ component: "Plot3D", data: { "@path": "/rows" } }], { rows: [] });
    expect(screen.getByText("Nothing to chart yet")).toBeTruthy();
  });
});

describe("Thumb3D", () => {
  it("shows a placeholder where no picture can be drawn, and refuses an undeclared host", () => {
    run([{ component: "Thumb3D", label: "Chair", nodes: [{ id: "a", kind: "box", size: 1 }] }]);
    expect(screen.getByRole("img", { name: "Chair" })).toBeTruthy();
    cleanup();
    run([{ component: "Thumb3D", src: { "@path": "/src" } }], { src: "https://evil.test/a.glb" });
    expect(screen.getByText(/3D model blocked/)).toBeTruthy();
  });
});

describe("card depth", () => {
  it("leans toward the pointer and the phone's tilt, never past the limit", () => {
    expect(pointerTilt(50, 50, 100, 100)).toEqual([0, 0]);
    const [rx, ry] = pointerTilt(100, 0, 100, 100);
    expect(rx).toBe(MAX_TILT);
    expect(ry).toBe(MAX_TILT);
    expect(pointerTilt(0, 0, 0, 0)).toEqual([0, 0]);
    expect(deviceTilt(0, 0)).toEqual([0, 0]);
    expect(deviceTilt(10, -10)).toEqual([-MAX_TILT, -MAX_TILT]);
  });
  it("is off unless asked for, and the theme pack can ask", () => {
    expect(themePackProblems({ id: "d", name: "D", depth: true })).toEqual([]);
    expect(themePackProblems({ id: "d", name: "D", depth: "yes" })[0]).toMatch(/depth must be true or false/);
    run([{ component: "Card", child: "s1" }, { component: "Text", text: "plain" }]);
    expect(screen.getAllByText("plain").length).toBeGreaterThan(0);
  });
  it("draws the card and its content when asked, and plainly under reduced motion", () => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    run([{ component: "Card", depth: true, child: "s2" }, { component: "List", depth: true, children: ["s2"] }, { component: "Text", text: "inside" }]);
    expect(screen.getAllByText("inside")).toHaveLength(3); // on its own, in the card and in the list
    cleanup();
    localStorage.clear();
    run([{ component: "Card", depth: true, child: "s1" }, { component: "Text", text: "tilting" }]); // motion allowed: it is wrapped, content intact
    expect(screen.getAllByText("tilting").length).toBeGreaterThan(0);
  });
});
