// Plot3D (ADR 0023, lane 5): a list as a 3D scatter, bar grid or surface, worked out here as a `Scene` the one Scene3D engine draws. Pure: no React, no three.
// Layout: x runs left to right, y front to back, and the value z up. Everything sits in a 4 x 4 floor and 2.5 high, centred on the origin.
import type { Instances, Look, Part, Scene, Vec3 } from "./scene3d";
import { isObj as obj } from "@utopia/util/obj";

export const PLOT3D_KINDS = ["scatter", "bars", "surface"] as const;
type Plot3DKind = (typeof PLOT3D_KINDS)[number];
/** Most points drawn (rows for a scatter, cells for bars and a surface); the rest are left out and the plot says so. */
export const MAX_POINTS = 5000;
const SIDE = 70; // a bar grid or surface has at most 70 x 70 cells, which stays under MAX_POINTS
const W = 4, H = 2.5;

/** The theme colours a plot uses: the ones of `theme.color`. */
export type PlotColors = { accent: string; text: string; muted: string; border: string; raised: string; series: readonly string[] };
export type PlotOptions = { kind: Plot3DKind; xKey: string; yKey: string; zKey: string; seriesKey?: string; labels: { x: string; y: string; z: string }; width: number; height: number; spin: number };
export type Plot = { scene: Scene; /** The data row a tap on this picked id (`points:12`) means, or undefined. */ row(id: string): number | undefined; shown: number; total: number };

type Row = Record<string, unknown>;
const bound = (v: unknown) => obj(v) && ("@path" in v || "call" in v);

/** What is wrong with a Plot3D's own props, each as a sentence that says how to fix it (check() reports these). Values bound to app data are skipped. */
export function plot3dProblems(def: Record<string, unknown>): string[] {
  const out: string[] = [], at = `Plot3D ${String(def.id)}`;
  if (def.data === undefined) out.push(`${at}: needs "data", the list to plot, like {"@path": "/rows"}`);
  else if (!bound(def.data) && !Array.isArray(def.data)) out.push(`${at}: data must be a list of rows, or a binding to one`);
  if (def.kind !== undefined && !bound(def.kind) && !(PLOT3D_KINDS as readonly unknown[]).includes(def.kind)) out.push(`${at}: kind ${JSON.stringify(def.kind)?.slice(0, 40)} isn't known; use ${PLOT3D_KINDS.join(", ")}`);
  for (const k of ["xKey", "yKey", "zKey", "seriesKey"]) if (def[k] !== undefined && typeof def[k] !== "string") out.push(`${at}: ${k} must be a field name, like "${k === "zKey" ? "sales" : "region"}"`);
  for (const k of ["width", "height"]) if (def[k] !== undefined && !bound(def[k]) && !(typeof def[k] === "number" && def[k] > 0)) out.push(`${at}: ${k} must be a number of points, like 320`);
  return out;
}

const num = (v: unknown): number | undefined => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN; return Number.isFinite(n) ? n : undefined; };
/** 1250 -> 1.3k, 2000000 -> 2M: tick labels stay short. */
const short = (n: number) => { const a = Math.abs(n); return a >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(+n.toFixed(2)); };
/** A colour between two #rrggbb hexes. */
const mix = (a: string, b: string, t: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("")}`;

type Axis = { n: number; at(v: unknown): number; ticks: { at: number; label: string }[]; /** the data value of a place 0..1 along it */ lo: number; hi: number };
/** A number line over `values`, with five ticks. */
const line = (values: number[], from0 = false): Axis => {
  let lo = Math.min(...values), hi = Math.max(...values);
  if (from0) [lo, hi] = [Math.min(0, lo), Math.max(0, hi)];
  if (!(hi > lo)) hi = lo + 1;
  return { n: values.length, lo, hi, at: (v) => ((num(v) ?? lo) - lo) / (hi - lo), ticks: [0, 1, 2, 3, 4].map((i) => ({ at: i / 4, label: short(lo + ((hi - lo) * i) / 4) })) };
};
/** One place per distinct value, in the order seen (numbers ascending): bars and surfaces use the grid, a scatter of words too. `edge`: first and last sit on the ends (a surface), else in the middle of equal slots. */
const grid = (values: unknown[], edge: boolean): Axis & { keys: string[] } => {
  const seen = [...new Set(values.map(String))], keys = values.every((v) => num(v) !== undefined) ? seen.sort((a, b) => Number(a) - Number(b)) : seen, n = Math.min(keys.length, SIDE), at = (i: number) => (edge ? (n > 1 ? i / (n - 1) : 0.5) : (i + 0.5) / n);
  const every = Math.ceil(n / 8); // at most eight labels
  return { keys: keys.slice(0, n), n, lo: 0, hi: 1, at: (v) => { const i = keys.indexOf(String(v)); return i < 0 || i >= n ? NaN : at(i); }, ticks: keys.slice(0, n).flatMap((k, i) => (i % every ? [] : [{ at: at(i), label: k.slice(0, 12) }])) };
};

const look = (color: string, over: Partial<Look> = {}): Look => ({ color, metal: 0, rough: 0.6, opacity: 1, glow: false, wire: false, ...over });
const part = (id: string, kind: Part["kind"], size: Vec3, color: string, p: Partial<Part> = {}): Part => ({ id, kind, size, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], look: look(color), ...p });

/** The z axis over what is drawn: a point is its row, a bar or a corner the sum of its cell, and a cell with no row is 0. */
function upright(rows: Row[], o: PlotOptions, cells: number) {
  const sums = new Map<string, number>();
  rows.forEach((r, i) => { const v = num(r[o.zKey]), k = o.kind === "scatter" ? String(i) : JSON.stringify([String(r[o.xKey]), String(r[o.yKey])]); if (v !== undefined) sums.set(k, (sums.get(k) ?? 0) + v); });
  return line(sums.size ? [...sums.values()] : [0], o.kind === "bars" || (o.kind === "surface" && sums.size < cells));
}
/** The scene for `rows`, and which row a tap means. Rows past MAX_POINTS (and categories past 70 on a bar grid or surface) are left out. */
export function plotScene(all: Row[], o: PlotOptions, c: PlotColors): Plot {
  const rows = all.slice(0, MAX_POINTS), total = all.length, X = (u: number) => (u - 0.5) * W, Y = (u: number) => (u - 0.5) * W, Z = (u: number) => u * H;
  const xv = rows.map((r) => r[o.xKey]), yv = rows.map((r) => r[o.yKey]);
  const numeric = (v: unknown[]) => v.length > 0 && v.every((x) => num(x) !== undefined);
  const smooth = o.kind === "scatter";
  const ax = smooth && numeric(xv) ? line(xv.map(Number)) : grid(xv, o.kind === "surface"), ay = smooth && numeric(yv) ? line(yv.map(Number)) : grid(yv, o.kind === "surface");
  const z = upright(rows, o, ax.n * ay.n);
  const parts: Part[] = [part("floor", "plane", [W, W, 0.02], c.raised, { rotation: [-90, 0, 0], look: look(c.raised, { opacity: 0.6 }) })];
  const bar = (id: string, a: Vec3, b: Vec3) => parts.push(part(id, "box", [Math.abs(b[0] - a[0]) || 0.02, Math.abs(b[1] - a[1]) || 0.02, Math.abs(b[2] - a[2]) || 0.02], c.border, { position: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] }));
  bar("axis-x", [-W / 2, 0, W / 2], [W / 2, 0, W / 2]); bar("axis-y", [W / 2, 0, -W / 2], [W / 2, 0, W / 2]); bar("axis-z", [-W / 2, 0, -W / 2], [-W / 2, H, -W / 2]);
  const word = (id: string, text: string, at: Vec3, h: number, color: string) => parts.push(part(id, "text", [0, h, 0.02], color, { text, position: at }));
  ax.ticks.forEach((t, i) => word(`tx${i}`, t.label, [X(t.at), -0.2, W / 2 + 0.15], 0.2, c.muted));
  ay.ticks.forEach((t, i) => word(`ty${i}`, t.label, [W / 2 + 0.3, -0.2, Y(t.at)], 0.2, c.muted));
  z.ticks.forEach((t, i) => word(`tz${i}`, t.label, [-W / 2 - 0.35, Z(t.at), -W / 2], 0.2, c.muted));
  word("lx", o.labels.x, [0, -0.5, W / 2 + 0.3], 0.26, c.text); word("ly", o.labels.y, [W / 2 + 0.7, -0.5, 0], 0.26, c.text); word("lz", o.labels.z, [-W / 2 - 0.4, H + 0.3, -W / 2], 0.26, c.text);

  const names = o.seriesKey ? [...new Set(rows.map((x) => String(x[o.seriesKey!])))] : [];
  const tint = (r: Row) => (o.seriesKey ? c.series[names.indexOf(String(r[o.seriesKey])) % c.series.length] ?? c.accent : c.accent);
  const cells: number[] = []; // the row behind each copy (scatter, bars) or face (surface), in the order the engine numbers them
  if (o.kind === "scatter") {
    const used = rows.map((r, i) => ({ r, i, p: [ax.at(r[o.xKey]), ay.at(r[o.yKey]), z.at(r[o.zKey])] })).filter((d) => d.p.every(Number.isFinite) && d.r[o.xKey] != null && d.r[o.yKey] != null);
    const at = used.map((d) => [X(d.p[0]), Z(d.p[2]), Y(d.p[1])] as Vec3), inst: Instances = { at, scale: at.map(() => [0.12, 0.12, 0.12]), color: used.map((d) => tint(d.r)) };
    used.forEach((d) => cells.push(d.i));
    parts.push(part("points", "sphere", [1, 1, 1], "#ffffff", { instances: inst }));
  } else {
    const gx = ax as ReturnType<typeof grid>, gy = ay as ReturnType<typeof grid>, nx = gx.n, ny = gy.n, sum = new Map<number, number>(), pick = new Map<number, number>();
    rows.forEach((r, i) => {
      const a = gx.at(r[o.xKey]), b = gy.at(r[o.yKey]), v = num(r[o.zKey]);
      if (!Number.isFinite(a) || !Number.isFinite(b) || v === undefined) return;
      const cell = gy.keys.indexOf(String(r[o.yKey])) * nx + gx.keys.indexOf(String(r[o.xKey]));
      sum.set(cell, (sum.get(cell) ?? 0) + v); pick.set(cell, i);
    });
    const value = (cell: number) => sum.get(cell) ?? 0;
    if (o.kind === "bars") {
      const keys = [...sum.keys()], base = Z(z.at(0)), at: Vec3[] = [], scale: Vec3[] = [], color: string[] = [];
      for (const cell of keys) {
        const top = Z(z.at(value(cell))), h = Math.max(0.01, Math.abs(top - base));
        at.push([X(gx.at(gx.keys[cell % nx])), (top + base) / 2, Y(gy.at(gy.keys[Math.floor(cell / nx)]))]); scale.push([(W / nx) * 0.7, h, (W / ny) * 0.7]);
        color.push(tint(rows[pick.get(cell)!])); cells.push(pick.get(cell)!);
      }
      parts.push(part("bars", "box", [1, 1, 1], "#ffffff", { instances: { at, scale, color } }));
    } else {
      const position: number[] = [], color: string[] = [], index: number[] = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const v = value(j * nx + i), u = z.at(v);
        position.push(X(gx.at(gx.keys[i])), Z(u), Y(gy.at(gy.keys[j]))); color.push(mix(c.series[0] ?? c.accent, c.series[1] ?? c.accent, u));
      }
      for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i; index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); const r = [a, a + 1, a + nx, a + nx + 1].map((k) => pick.get(k)).find((k) => k !== undefined) ?? -1; cells.push(r, r); }
      if (index.length) parts.push(part("surface", "box", [1, 1, 1], "#ffffff", { mesh: { position, index, color } }));
    }
  }
  const scene: Scene = {
    width: o.width, height: o.height, camera: { kind: "orbit", position: [5.6, 4.2, 6.8], target: [0, 1, 0], fov: 40 }, environment: "studio", lights: [], nodes: parts, spin: o.spin, vr: false, viewInRoom: false,
  };
  return {
    scene, shown: rows.length, total,
    row: (id) => {
      const n = Number(id.split(":")[1]), r = cells[n];
      return Number.isInteger(n) && r !== undefined && r >= 0 ? r : undefined;
    },
  };
}
