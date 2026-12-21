// The 3D format shared by Scene3D (three.js on WebGPU), ARScene (the same engine) and the lanes after them (ADR 0023): types and parsing only, no React, so checks and tests use it directly.
// Data only (ADR 0021, 0023): models are glTF/glb files, there are no scripts and no shaders, and every source is the app's own or on a declared host.
// Units: metres for position and size, degrees for rotation. A `size` or `scale` of one number is a cube.
import { hostOk } from "./draw";
import { LIMITS, bytesOf } from "@utopia/spec/src/format";

/** Every node kind Scene3D draws. ARScene draws the first six. */
export const NODE_KINDS = ["box", "sphere", "plane", "cylinder", "text", "model", "extrude", "group"] as const;
const AR_KINDS = NODE_KINDS.slice(0, 6);
export const CAMERA_KINDS = ["orbit", "fixed", "first"] as const;
export const LIGHT_KINDS = ["ambient", "directional", "point", "spot", "hemisphere"] as const;
export const ENVIRONMENTS = ["studio", "day", "sunset", "night", "none"] as const;
export type Vec3 = [number, number, number];
/** A material is a preset, or a colour with metal, rough and opacity (0 to 1). `color` is a hex or a theme colour name. */
export type Material3D = { preset?: string; color?: string; metal?: number; rough?: number; opacity?: number };
/**
 * `size` (metres; one number is a cube, [width, height] gets a depth of 2 cm): box [width, height, depth]; sphere and cylinder [diameter, height]; plane [width, height];
 * text [_, height, depth]; extrude [width of 100 path units, _, depth]; model: its largest side (no size: as the file is). `path` is SVG path text (M L H V C Q Z). A `group`'s `children` are nodes in its own space. `anchor` (AR only): "plane" (default;
 * placed where the person taps a detected plane) "world" (the session's origin, which a saved map restores: pins) or "image:<id>" (on a picture listed in `images`). `usdz` (model only): the same model as a USDZ file, which iPhone's system AR viewer needs (it cannot open a glb).
 */
export type Node3D = {
  id: string; kind: (typeof NODE_KINDS)[number]; size?: Vec3; text?: string; path?: string; src?: string; usdz?: string;
  position?: Vec3; rotation?: Vec3; scale?: Vec3; material?: Material3D; animation?: string; onTap?: unknown; anchor?: string; children?: Node3D[];
};
export type Light3D = { kind?: (typeof LIGHT_KINDS)[number]; color?: string; intensity?: number; position?: Vec3; direction?: Vec3; ground?: string };
/** A picture to track: `src` from the app's files or a declared host, `width` its real width in metres. */
export type TrackedImage = { id: string; src: string; width: number };

export const MAX_MODEL_BYTES = bytesOf(LIMITS.modelKB);
const MAX_NODES = 100, MAX_DEPTH = 6, MAX_TEXT = 200, MAX_PATH = 8000, LIMIT = 10000;
/** Named looks (no shaders): a base colour with metal and rough. Scene3D adds `matte`, `emissive` (glows in its colour) and `wire`; glass is see-through there. */
export const PRESETS: Record<string, Required<Pick<Material3D, "color" | "metal" | "rough">> & { glow?: boolean; wire?: boolean }> = {
  plastic: { color: "#e5e7eb", metal: 0, rough: 0.4 }, metal: { color: "#cbd5e1", metal: 1, rough: 0.25 }, wood: { color: "#a16207", metal: 0, rough: 0.8 },
  rubber: { color: "#27272a", metal: 0, rough: 1 }, gold: { color: "#facc15", metal: 1, rough: 0.3 }, glass: { color: "#bae6fd", metal: 0, rough: 0.05 },
  matte: { color: "#e5e7eb", metal: 0, rough: 1 }, emissive: { color: "#facc15", metal: 0, rough: 0.6, glow: true }, wire: { color: "#e5e7eb", metal: 0, rough: 0.6, wire: true },
};

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const vec = (v: unknown, n = 3): Vec3 | undefined => (Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x)) ? (v as Vec3) : undefined);
/** A size as 3 numbers: one number is a cube, and [width, height] gets a depth of 2 cm. */
const size = (v: unknown): Vec3 | undefined => (typeof v === "number" && v > 0 ? [v, v, v] : Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && x > 0) ? [v[0], v[1], 0.02] : vec(v));
const local = (url: string) => /^(file|blob|data|media):/i.test(url) || !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url);
/** Where a source may load from: the app's own files, or https on a declared host. */
export const srcOk = (url: string, hosts: readonly string[]) => local(url) || hostOk(url, hosts);
const GLTF = /\.(glb|gltf)(\?.*)?$/i, USDZ = /\.usdz(\?.*)?$/i;

/** The nodes of a value, malformed ones dropped, at most 100 in all (a group's children count), groups 6 deep; a repeated id gets a suffix. */
export function parseNodes(v: unknown, depth = 0, left = { n: MAX_NODES }, seen = new Set<string>()): Node3D[] {
  if (!Array.isArray(v)) return [];
  const out: Node3D[] = [];
  for (const n of v) {
    if (!obj(n) || typeof n.id !== "string" || !(NODE_KINDS as readonly unknown[]).includes(n.kind) || left.n-- <= 0) continue;
    const m = obj(n.material) ? n.material : {}, id = seen.has(n.id) ? `${n.id}#${seen.size}` : n.id;
    seen.add(id);
    out.push({
      id, kind: n.kind as Node3D["kind"], size: size(n.size), text: typeof n.text === "string" ? n.text.slice(0, MAX_TEXT) : undefined, path: typeof n.path === "string" ? n.path.slice(0, MAX_PATH) : undefined,
      src: typeof n.src === "string" ? n.src : undefined, usdz: n.kind === "model" && typeof n.usdz === "string" ? n.usdz : undefined, position: vec(n.position), rotation: vec(n.rotation), scale: size(n.scale), animation: typeof n.animation === "string" && n.animation ? n.animation : undefined, onTap: n.onTap,
      anchor: typeof n.anchor === "string" ? n.anchor : undefined,
      material: { preset: typeof m.preset === "string" ? m.preset : undefined, color: typeof m.color === "string" ? m.color : undefined, metal: typeof m.metal === "number" ? m.metal : undefined, rough: typeof m.rough === "number" ? m.rough : undefined, opacity: typeof m.opacity === "number" ? m.opacity : undefined },
      children: n.kind === "group" && depth < MAX_DEPTH ? parseNodes(n.children, depth + 1, left, seen) : undefined,
    });
  }
  return out;
}
export const parseLights = (v: unknown): Light3D[] => (Array.isArray(v) ? v.slice(0, 8).filter(obj).map((l) => ({ kind: l.kind as Light3D["kind"], color: typeof l.color === "string" ? l.color : undefined, intensity: typeof l.intensity === "number" ? l.intensity : undefined, position: vec(l.position), direction: vec(l.direction), ground: typeof l.ground === "string" ? l.ground : undefined })) : []);
export const parseImages = (v: unknown): TrackedImage[] => (Array.isArray(v) ? v.slice(0, 8).filter((i): i is TrackedImage => obj(i) && typeof i.id === "string" && typeof i.src === "string" && typeof i.width === "number" && i.width > 0) : []);

type Holder = { kind?: string; src?: string; usdz?: string; children?: readonly Holder[] };
const flatten = (nodes: readonly Holder[]): Holder[] => nodes.flatMap((n) => [n, ...flatten(n.children ?? [])]);
/** Every model and picture source that is neither the app's own nor on a declared host (a group's children included). */
export const srcBlocked = (nodes: readonly Holder[], images: TrackedImage[], hosts: readonly string[]): string[] =>
  [...flatten(nodes).flatMap((n) => [n.src, n.usdz]), ...images.map((i) => i.src)].filter((s): s is string => !!s && !srcOk(s, hosts));

/** What is wrong with an ARScene the app wrote, as sentences that say how to fix it (the check and the AI repair read these). Bound (`@path`) props are checked at run time instead. */
export function arProblems(d: Record<string, unknown>, meta: { permissions?: string[]; hosts?: string[] }): string[] {
  const out: string[] = [], at = `ARScene ${String(d.id)}`, hosts = meta.hosts ?? [];
  if (!(meta.permissions ?? []).includes("ar")) out.push(`${at}: needs permission "ar" in utopia.permissions (it uses the camera)`);
  const chk = (what: string, src: unknown, gltf: boolean) => {
    if (obj(src)) return; // bound: checked when it runs
    if (typeof src !== "string" || !src) return void out.push(`${at}: ${what} needs a "src"`);
    if (!srcOk(src, hosts)) out.push(`${at}: ${what} loads from ${new URL(src, "file:///").hostname || "a link"}, which isn't in utopia.hosts; add the host (and permission "web"), or use a file the app holds`);
    if (gltf && !GLTF.test(src)) out.push(`${at}: ${what} must be a .glb or .gltf file`);
  };
  const images = Array.isArray(d.images) ? d.images : [];
  if (d.images !== undefined && !Array.isArray(d.images) && !obj(d.images)) out.push(`${at}: images must be a list of {id, src, width}`);
  images.forEach((i, k) => {
    if (!obj(i) || typeof i.id !== "string") return void out.push(`${at}: images[${k}] needs an "id"`);
    chk(`image ${i.id}`, i.src, false);
    if (typeof i.width !== "number" || i.width <= 0) out.push(`${at}: image ${i.id} needs "width", its real width in metres (like 0.2)`);
  });
  const ids = images.filter(obj).map((i) => String(i.id));
  if (d.nodes === undefined) out.push(`${at}: needs "nodes", a list of {id, kind, ...}`);
  else if (Array.isArray(d.nodes)) {
    if (d.nodes.length > MAX_NODES) out.push(`${at}: ${d.nodes.length} nodes; the limit is ${MAX_NODES}`);
    d.nodes.forEach((n, k) => {
      if (!obj(n) || typeof n.id !== "string") return void out.push(`${at}: nodes[${k}] needs an "id"`);
      const to = `${at} node ${n.id}`;
      if (!(AR_KINDS as readonly unknown[]).includes(n.kind)) return void out.push(`${to}: kind "${String(n.kind)}" must be one of ${AR_KINDS.join(", ")}`);
      if (n.kind === "model") chk(`node ${n.id}`, n.src, true);
      if (n.kind === "text" && typeof n.text !== "string" && !obj(n.text)) out.push(`${to}: a text node needs "text"`);
      for (const f of ["position", "rotation"]) if (n[f] !== undefined && !vec(n[f]) && !obj(n[f])) out.push(`${to}: ${f} must be [x, y, z] in metres`);
      if (n.anchor !== undefined && n.anchor !== "plane" && n.anchor !== "world") {
        const m = /^image:(.+)$/.exec(String(n.anchor));
        if (!m) out.push(`${to}: anchor "${String(n.anchor)}" must be "plane", "world" or "image:<id>"`);
        else if ((Array.isArray(d.images) || d.images === undefined) && !ids.includes(m[1])) out.push(`${to}: anchor "${String(n.anchor)}" has no image "${m[1]}" in images${ids.length ? ` (have: ${ids.join(", ")})` : ""}`);
      }
    });
  } else if (!obj(d.nodes)) out.push(`${at}: nodes must be a list`);
  if (d.planes !== undefined && !["horizontal", "vertical", "both"].includes(String(d.planes))) out.push(`${at}: planes must be "horizontal", "vertical" or "both"`);
  return out;
}

// ---- Scene3D: what the engine draws (packages/native/scene3dEngine.ts)

/** A node's finished look: colour, metal, rough and opacity worked out from its preset, colour and theme. */
export type Look = { color: string; metal: number; rough: number; opacity: number; glow: boolean; wire: boolean };
/** A node ready to draw: sizes filled in and clamped, the look worked out; `fit` is a model's largest side when the app gave a size. */
export type Part = { id: string; kind: Node3D["kind"]; size: Vec3; fit?: number; text?: string; path?: string; src?: string; usdz?: string; position: Vec3; rotation: Vec3; scale: Vec3; look: Look; animation?: string; /** AR: "plane" (default) or "image:<id>" */ anchor?: string; children?: Part[]; instances?: Instances; mesh?: Mesh };
/** Many copies of one unit box or sphere (`kind`), each at `at`, stretched by `scale`, in its `color`: Plot3D's points and bars. Built by the shell, never read from an app. */
export type Instances = { at: Vec3[]; scale: Vec3[]; color: string[] };
/** A triangle mesh with a colour per vertex (hex), `index` three to a face: Plot3D's surface. Built by the shell, never read from an app. */
type Mesh = { position: number[]; index: number[]; color: string[] };
type Camera = { kind: (typeof CAMERA_KINDS)[number]; position: Vec3; target: Vec3; fov: number };
export type Scene = { width: number; height: number; background?: string; camera: Camera; environment: (typeof ENVIRONMENTS)[number]; lights: Light3D[]; nodes: Part[]; /** degrees per second, 0 for still */ spin: number;
  /** ARScene: which surfaces to find, whether the person may move, turn and scale what they placed, and the pictures to track */ ar?: { planes: "horizontal" | "vertical" | "both"; gestures: boolean; images: TrackedImage[] };
  /** `vr: true`: the scene offers VR (WebXR where the browser has it, and a cardboard split screen) */ vr: boolean; /** `viewInRoom: true`: it offers the system AR viewer for its first model */ viewInRoom: boolean; /** cardboard split screen is on (set by the shell, not by the app) */ stereo?: boolean };
/** The theme's colours an app may name instead of a hex: `accent`, `danger`, `good`, `warn`, `text`, `muted`, `bg`, `surface`, `raised`, `border`, `white`, `black`, `series0`…`series7`. */
export type Tokens = Record<string, string>;

const num = (v: unknown, d: number, lo = -LIMIT, hi = LIMIT) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const clamp3 = (v: Vec3 | undefined, d: Vec3): Vec3 => (v ? [num(v[0], 0), num(v[1], 0), num(v[2], 0)] : d);
const pick = <T extends string>(all: readonly T[], v: unknown, d: T): T => ((all as readonly unknown[]).includes(v) ? (v as T) : d);
/** A colour as `#rrggbb`: a hex (`#rgb` or `#rrggbb`) or a theme colour name; undefined when it is neither. */
function colorOf(v: unknown, tokens: Tokens): string | undefined {
  if (typeof v !== "string") return undefined;
  if (Object.hasOwn(tokens, v)) return tokens[v];
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
  return m ? `#${m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1]}`.toLowerCase() : undefined;
}
const DEFAULT_SIZE: Partial<Record<Node3D["kind"], Vec3>> = { text: [0.4, 0.1, 0.02], extrude: [0.5, 0.5, 0.1] };
function look(m: Material3D | undefined, tokens: Tokens): Look {
  const p = m?.preset !== undefined && Object.hasOwn(PRESETS, m.preset) ? PRESETS[m.preset] : undefined, base = p ?? PRESETS.plastic;
  const o = (v: number | undefined) => (v === undefined ? undefined : num(v, 0, 0, 1));
  return { color: colorOf(m?.color, tokens) ?? (m?.preset === undefined ? tokens.accent : undefined) ?? base.color, metal: o(m?.metal) ?? base.metal, rough: o(m?.rough) ?? base.rough, opacity: o(m?.opacity) ?? (m?.preset === "glass" ? 0.35 : 1), glow: !!p?.glow, wire: !!p?.wire };
}
const part = (n: Node3D, tokens: Tokens): Part => {
  const s = n.size ? clamp3(n.size, [1, 1, 1]) : DEFAULT_SIZE[n.kind] ?? [1, 1, 1];
  return {
    id: n.id, kind: n.kind, size: s, fit: n.kind === "model" && n.size ? Math.max(...s) : undefined, text: n.text, path: n.path, src: n.src, usdz: n.usdz,
    position: clamp3(n.position, [0, 0, 0]), rotation: clamp3(n.rotation, [0, 0, 0]), scale: clamp3(n.scale, [1, 1, 1]), look: look(n.material, tokens), animation: n.animation, anchor: n.anchor, children: n.children?.map((c) => part(c, tokens)),
  };
};

/** The scene of resolved props (bound values already filled in). Unknown kinds, presets and keys fall back or drop; numbers are clamped; at most 100 nodes (groups nest 6 deep) and 8 lights. */
export function parseScene(p: Record<string, unknown>, tokens: Tokens): Scene {
  const cam = obj(p.camera) ? p.camera : {}, kind = pick(CAMERA_KINDS, cam.kind, "orbit");
  const spin = p.autoRotate === true ? 20 : num(p.autoRotate, 0, -360, 360);
  return {
    width: num(p.width, 300, 16, 4096), height: num(p.height, 300, 16, 4096), background: p.background === "transparent" ? undefined : colorOf(p.background, tokens) ?? tokens.bg,
    camera: { kind, position: clamp3(vec(cam.position), kind === "first" ? [0, 1.6, 3] : [0, 1.5, 4]), target: clamp3(vec(cam.target), [0, 0, 0]), fov: num(cam.fov, 50, 10, 120) },
    environment: pick(ENVIRONMENTS, p.environment, "studio"), nodes: parseNodes(p.nodes).map((n) => part(n, tokens)),
    lights: parseLights(p.lights).map((l) => ({ ...l, kind: pick(LIGHT_KINDS, l.kind, "directional"), color: colorOf(l.color, tokens), ground: colorOf(l.ground, tokens), position: l.position && clamp3(l.position, [0, 0, 0]), direction: l.direction && clamp3(l.direction, [0, -1, 0]), intensity: l.intensity === undefined ? undefined : num(l.intensity, 0, 0, 100000) })),
    spin: kind === "first" ? 0 : spin, vr: p.vr === true || (p.vr !== false && HEADSET.test(globalThis.navigator?.userAgent ?? "")), viewInRoom: p.viewInRoom === true,
    ar: p.viewInRoom === true ? { planes: pick(["horizontal", "vertical", "both"] as const, p.planes, "both"), gestures: p.gestures !== false, images: parseImages(p.images) } : undefined,
  };
}

/** Why a glTF/glb file is refused, or undefined when it is fine: over the size cap, not glTF, or pointing at files beyond itself (every buffer and image must be inside it). */
export function gltfProblem(bytes: Uint8Array): string | undefined {
  if (bytes.byteLength > MAX_MODEL_BYTES) return `model is over ${MAX_MODEL_BYTES / 1048576} MB; use a smaller or simpler file`;
  const dec = new TextDecoder();
  let json: unknown;
  try {
    if (bytes.byteLength > 20 && dec.decode(bytes.subarray(0, 4)) === "glTF") { // glb: a 12-byte header, then the JSON chunk
      const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, true);
      json = JSON.parse(dec.decode(bytes.subarray(20, 20 + len)));
    } else json = JSON.parse(dec.decode(bytes));
  } catch {
    return "model isn't glTF";
  }
  if (!obj(json) || !obj(json.asset)) return "model isn't glTF";
  const outside = [json.buffers, json.images].some((l) => Array.isArray(l) && l.some((x) => obj(x) && typeof x.uri === "string" && !/^data:/i.test(x.uri)));
  return outside ? "model points at files outside itself; use a glb or embed them" : undefined;
}

const bound = (v: unknown) => obj(v) && ("@path" in v || "call" in v); // a value read from the app's data: only known when it runs
const REQUIRES: Partial<Record<Node3D["kind"], [key: string, hint: string]>> = {
  box: ["size", "size: [width, height, depth] in metres (one number is a cube)"], sphere: ["size", "size: 0.5 (the diameter in metres)"], plane: ["size", "size: [width, height] in metres"], cylinder: ["size", "size: [diameter, height] in metres"],
  text: ["text", 'text: "Hello"'], extrude: ["path", 'path: "M0 0 L100 0 L50 80 Z"'], model: ["src", 'src: "models/chair.glb" (a file in the app, or an https URL on a declared host)'], group: ["children", "children: [ ...nodes ]"],
};
/** What is wrong with a Scene3D's own JSON, each as a sentence that says how to fix it (check() reports these). Values bound to app data are skipped: they are only known when it runs. */
export function sceneProblems(def: Record<string, unknown>, hosts: readonly string[]): string[] {
  const out: string[] = [], at = `Scene3D ${String(def.id)}`, ids = new Set<string>();
  const oneOf = (what: string, v: unknown, all: readonly string[]) => v === undefined || bound(v) || (all as readonly unknown[]).includes(v) || out.push(`${at}: ${what} ${JSON.stringify(v)?.slice(0, 40)} isn't known; use ${all.join(", ")}`);
  if (obj(def.camera) && !bound(def.camera)) oneOf("camera kind", def.camera.kind, CAMERA_KINDS);
  oneOf("environment", def.environment, ENVIRONMENTS);
  if (def.lights !== undefined && !bound(def.lights)) (Array.isArray(def.lights) ? def.lights : [def.lights]).forEach((l, i) => obj(l) ? oneOf(`lights[${i}] kind`, l.kind, LIGHT_KINDS) : out.push(`${at}: lights[${i}] must be an object like {"kind": "directional", "position": [3, 5, 4]}`));
  const walk = (list: unknown, path: string, depth: number) => {
    if (list === undefined || bound(list)) return;
    if (!Array.isArray(list)) { out.push(`${at}: ${path} must be a list of nodes like [{"id": "a", "kind": "box", "size": [1, 1, 1]}]`); return; }
    list.forEach((n, i) => {
      const here = `${path}[${i}]${obj(n) && typeof n.id === "string" ? ` "${n.id}"` : ""}`;
      if (!obj(n)) { out.push(`${at}: ${here} must be an object with an id and a kind (${NODE_KINDS.join(", ")})`); return; }
      if (bound(n)) return;
      if (typeof n.id !== "string" || !n.id) out.push(`${at}: ${here} needs an "id", a short unique name`);
      else if (ids.has(n.id)) out.push(`${at}: ${here} repeats the id "${n.id}"; ids must be unique`);
      else ids.add(n.id);
      if (!(NODE_KINDS as readonly unknown[]).includes(n.kind)) { out.push(`${at}: ${here} has kind ${JSON.stringify(n.kind)?.slice(0, 40) ?? "none"}, which isn't known; use ${NODE_KINDS.join(", ")}`); return; }
      const need = REQUIRES[n.kind as Node3D["kind"]];
      if (need && n[need[0]] === undefined) out.push(`${at}: ${here} is a ${String(n.kind)} and needs ${need[1]}`);
      if (n.kind === "group" && depth >= MAX_DEPTH) out.push(`${at}: ${here} is nested more than ${MAX_DEPTH} groups deep; flatten it`);
      else if (n.kind === "group") walk(n.children, `${here}.children`, depth + 1);
      for (const f of ["size", "position", "rotation", "scale"]) if (n[f] !== undefined && !bound(n[f]) && !(f === "position" || f === "rotation" ? vec(n[f]) : size(n[f]))) out.push(`${at}: ${here} ${f} must be [x, y, z] numbers${f === "rotation" ? " in degrees" : f === "position" ? " in metres" : " (or one number, a cube; size also takes [width, height])"}`);
      if (obj(n.material) && !bound(n.material) && n.material.preset !== undefined && !bound(n.material.preset) && !Object.hasOwn(PRESETS, String(n.material.preset))) out.push(`${at}: ${here} material preset ${JSON.stringify(n.material.preset).slice(0, 40)} isn't known; use ${Object.keys(PRESETS).join(", ")}`);
      if (n.usdz !== undefined && !bound(n.usdz)) {
        if (n.kind !== "model") out.push(`${at}: ${here} usdz belongs on a model node (the same model as a USDZ file for iPhone's AR viewer)`);
        else if (typeof n.usdz !== "string" || !/^https:/i.test(n.usdz) || !srcOk(n.usdz, hosts)) out.push(`${at}: ${here} usdz must be an https link on a host in utopia.hosts (iPhone's AR viewer opens it from the web)`);
        else if (!USDZ.test(n.usdz)) out.push(`${at}: ${here} usdz must be a .usdz file`);
      }
      if (typeof n.src === "string") {
        if (!srcOk(n.src, hosts)) out.push(`${at}: ${here} model ${n.src.slice(0, 60)} isn't in this app's hosts; add its host to utopia.hosts (with permission "web") or bundle the file`);
        else if (!GLTF.test(n.src) && !/^(data|blob):/i.test(n.src)) out.push(`${at}: ${here} model must be a .glb or .gltf file`);
      }
    });
  };
  walk(def.nodes, "nodes", 0);
  for (const f of ["vr", "viewInRoom"]) if (def[f] !== undefined && !bound(def[f]) && typeof def[f] !== "boolean") out.push(`${at}: ${f} must be true or false`);
  if (def.viewInRoom === true && Array.isArray(def.nodes)) {
    const m = flatten(def.nodes as Holder[]).find((n) => n.kind === "model");
    if (!m) out.push(`${at}: viewInRoom shows the scene's first model in the system AR viewer, and there is no model node; add one, or remove viewInRoom`);
    else if (typeof m.src === "string" && !/^https:/i.test(m.src)) out.push(`${at}: viewInRoom needs the first model's src to be an https link on a host in utopia.hosts; the system AR viewer can't read a file inside the app`);
  }
  return out;
}

// ---- View in your room (system AR viewers) and VR comfort

/** Which system viewer this device has: iOS AR Quick Look, Android Scene Viewer, or neither (web, Mac, Windows). */
export type Viewer = "ios" | "android" | null;
export const NO_VIEWER = "View in your room needs a phone (an iPhone, or Android with AR support); open this app on one to see it in your room";
/**
 * What to open for "View in your room": a link for the system viewer, or one plain sentence on why there isn't one here. The first `model` node is shown.
 * iPhone opens a USDZ (the node's `usdz`, else `{build: true}`: the shell builds one from the scene), Android opens the glb. Both must be https on a declared host, re-checked here every time (`hosts` is the app's list now).
 */
export function roomView(nodes: readonly Holder[], viewer: Viewer, hosts: readonly string[]): { url: string } | { note: string } | { build: true } {
  if (!viewer) return { note: NO_VIEWER };
  const m = flatten(nodes).find((n) => n.kind === "model");
  if (viewer === "ios" && !m?.usdz) return { build: true }; // no usdz given: the shell builds one from the scene (packages/native/sceneExport.ts)
  if (!m?.src) return { note: "This scene has no model to show in your room" };
  const file = viewer === "ios" ? m.usdz : m.src;
  if (!file) return { note: NO_VIEWER };
  if (!/^https:/i.test(file)) return { note: "The system AR viewer needs the model at an https link; a file inside the app can't be shared with it" };
  if (!srcOk(file, hosts)) return { note: `Model blocked: ${new URL(file, "file:///").hostname} isn't in this app's hosts` };
  return { url: viewer === "ios" ? file : `https://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(file)}&mode=ar_preferred` };
}
export const NO_BUILD = "On iPhone the scene opens in your room from Safari; open this app there, or ask its author to add a usdz to the model";
/** Opens a `roomView` link after checking the file is within the 25 MB cap (HEAD; an unknown size passes). Returns a plain sentence when it can't. */
export async function openInRoom(link: { url: string } | { note: string } | { build: true }, io: { head: (url: string) => Promise<number | undefined>; open: (url: string) => Promise<unknown> }): Promise<string | undefined> {
  if ("note" in link) return link.note;
  if ("build" in link) return NO_BUILD;
  const file = new URL(link.url).searchParams.get("file") ?? link.url;
  const bytes = await io.head(file).catch(() => "unreachable" as const);
  if (bytes === "unreachable") return "Couldn't reach the model to check its size";
  if (bytes !== undefined && bytes > MAX_MODEL_BYTES) return `The model is ${Math.ceil(bytes / 1048576)} MB; the limit is ${MAX_MODEL_BYTES / 1048576} MB`;
  await io.open(link.url);
  return undefined;
}
/** The comfort line shown with VR: motion that moves the view is off in VR, and says so when reduced motion is also on. */
export const vrNote = (still: boolean) => `VR comfort: sit down, and stop if you feel dizzy or unwell. Auto-rotate is off in VR.${still ? " Reduce motion is on, so animations are paused too." : ""}`;

/** What a phone is told when Chrome offers AR but the AR service behind it isn't installed (Chrome says "supported" either way, and only fails when a session starts). */
export const AR_NEEDS_SERVICES = "AR needs Google Play Services for AR. Install it from the Play Store, then try again.";
/** A headset browser by its user agent (Quest, Pico, Wolvic; Vision Pro's Safari looks like a Mac's): its scenes offer the immersive button by default, `vr: false` turns it off. */
const HEADSET = /OculusBrowser|Quest|Pico|Wolvic|\bVR\b/i;
/** Whether "Enter VR" is worth showing for this browser: not on an ordinary phone or tablet (Chrome there says VR is supported, but there is no headset; Cardboard is the phone's VR button), yes on headset browsers and on computers. */
export const vrButtonFor = (userAgent: string) => !/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || HEADSET.test(userAgent);
