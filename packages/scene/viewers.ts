// Adapters from the scene to what each thin viewer takes. ARKit and ARCore get the nodes (the engine builds their USDZ or glb files, as before) and the pictures to track;
// the 2D fallback gets flat shapes seen from above. WebXR reads the scene directly (spatial.ts, audio.ts) through the same engine.
import { worldPoses, type Entity, type Poses, type SceneDoc } from "./index";
import { compose, IDENTITY, toEulerDeg, type Pose } from "./math";
import type { Node3D, TrackedImage } from "@utopia/blocks/scene3d";

const KIND: Partial<Record<Entity["kind"], Node3D["kind"]>> = { model: "model", text: "text", shape: "box", group: "group" };
export const root = (doc: SceneDoc, e: Entity): string | undefined => { for (let p = e.parent, n = 0; p && n < 99; n++) { const a = doc.anchors?.find((x) => x.id === p); if (a) return a.id; p = doc.entities.find((x) => x.id === p)?.parent; } return undefined; };
const asset = (doc: SceneDoc, id?: string) => doc.assets?.find((a) => a.id === id);

/** Anchors a viewer must track: image anchors become pictures (`width`, else the anchor's `transform.scale`, is the picture's real width in metres; default 0.2). */
export const toImages = (doc: SceneDoc): TrackedImage[] =>
  (doc.anchors ?? []).filter((a) => a.kind === "image").flatMap((a) => { const im = asset(doc, a.image); const w = a.width ?? a.transform?.scale; return im?.uri ? [{ id: a.id, src: im.uri, width: typeof w === "number" ? w : w?.[0] ?? 0.2 }] : []; });

/** Which surfaces to look for and whether hands may move things. A viewer without an anchor kind uses the nearest it has (ADR 0072): geo, face, hand, shared place on a plane or the world. */
export function arConfig(doc: SceneDoc) {
  const planes = new Set((doc.anchors ?? []).filter((a) => a.kind === "plane").map((a) => a.plane ?? "any"));
  const fallbacks = (doc.anchors ?? []).filter((a) => ["geo", "face", "hand", "shared"].includes(a.kind)).map((a) => a.id);
  return { planes: planes.has("any") || (planes.has("horizontal") && planes.has("vertical")) ? "both" as const : planes.has("vertical") ? "vertical" as const : "horizontal" as const, gestures: true, images: toImages(doc), fallbacks };
}

/** The scene's drawable entities as the engine's nodes: positions are metres relative to the node's anchor ("plane", or "image:<id>"), rotation in degrees. Lights, cameras and audio are not nodes. */
export function toNodes(doc: SceneDoc, anchorPoses: Poses = {}): Node3D[] {
  const world = worldPoses(doc, anchorPoses);
  return doc.entities.filter((e) => KIND[e.kind] && e.visible !== false).map((e) => {
    const a = root(doc, e), apose: Pose = a ? world[a] : IDENTITY;
    const local = relative(world[e.id], apose), m = e.material ?? {}, ass = asset(doc, e.asset), kind = KIND[e.kind]!;
    const shape = e.shape === "cone" ? "cylinder" : e.shape ?? "box";
    return {
      id: e.id, kind: kind === "box" ? (shape as Node3D["kind"]) : kind, src: ass?.uri, text: e.text, position: local.position, rotation: toEulerDeg(local.rotation), scale: local.scale,
      anchor: a && doc.anchors?.find((x) => x.id === a)?.kind === "image" ? `image:${a}` : undefined,
      material: { color: m.color, opacity: m.opacity, metal: m.metalness, rough: m.roughness },
    };
  });
}
/** `pose` expressed relative to `base`. */
export function relative(pose: Pose, base: Pose): Pose {
  const q = base.rotation, inv: [number, number, number, number] = [-q[0], -q[1], -q[2], q[3]];
  return compose({ position: [0, 0, 0], rotation: inv, scale: [1, 1, 1] }, { position: [pose.position[0] - base.position[0], pose.position[1] - base.position[1], pose.position[2] - base.position[2]], rotation: pose.rotation, scale: pose.scale });
}

export type Flat2d = { id: string; kind: "rect" | "circle" | "text"; x: number; y: number; w: number; h: number; color: string; label?: string };
/** The 2D fallback (phones without AR, tests, thumbnails): everything seen from above, x right and y down, metres. Anything tall or round is a circle, text a label. */
export function flat2d(doc: SceneDoc, poses: Poses = worldPoses(doc)): Flat2d[] {
  return doc.entities.filter((e) => ["shape", "model", "text"].includes(e.kind) && e.visible !== false).map((e) => {
    const p = poses[e.id];
    return { id: e.id, kind: e.kind === "text" ? "text" : e.shape === "sphere" || e.shape === "cylinder" || e.shape === "cone" ? "circle" : "rect", x: p.position[0], y: p.position[2], w: Math.abs(p.scale[0]), h: Math.abs(p.scale[2]), color: e.material?.color ?? "#8e8e93", label: e.text ?? e.components?.place?.label };
  });
}
