// What the native AR viewers (modules/utopia-ar) read straight from a scene, next to the files and pictures the engine already gives them (toNodes, toImages, arConfig):
// sound sources, physics bodies and what to persist. A plane has no thickness (size y 0). Positions are metres relative to the entity's anchor (labelled as above), so a tag, a sound or a ball follows a tracked picture or the placed plane.
// The viewer hands this over as one JSON string (`scene` prop of the native view) and decodes it with its own Codable/Record types: change both when a field changes.
import { worldPoses, type Poses, type SceneDoc } from "./index";
import { IDENTITY, type Vec3 } from "./math";
import { relative, root } from "./viewers";

/** The label the native viewers use for an anchor: "image:<id>" (the tracked picture), "world" (the session's origin, which a saved map restores) or "plane" (where the person tapped; geo, face, hand and shared fall back to it). */
const label = (doc: SceneDoc, id?: string) => { const k = doc.anchors?.find((a) => a.id === id)?.kind; return !k ? undefined : k === "image" ? `image:${id}` : k === "world" ? "world" : "plane"; };

export type ArSceneAudio = { id: string; anchor?: string; uri: string; position: Vec3; spatial: boolean; loop: boolean; volume: number; refDistance: number; maxDistance: number; rolloff: number };
export type ArSceneBody = { id: string; anchor?: string; body: "static" | "dynamic" | "kinematic"; shape: "box" | "sphere" | "mesh"; mass: number; restitution: number; friction: number; position: Vec3; size: Vec3 };
/** app.ar-physics (ADR 0086): `gravity` (m/s2) of the bodies; `poses` the last kept position of a body by id, which replaces the authored one. */
export type ArPhysicsOpts = { gravity?: Vec3; poses?: Record<string, Vec3> };
export type ArScene = { audio: ArSceneAudio[]; bodies: ArSceneBody[]; gravity?: Vec3; persist?: { key: string; scope: "device" | "workspace" } };

/** The native viewers' view of a scene: sound sources (audio entities whose asset has a uri), physics bodies (when `environment.physics` is on) and `persist`. */
export function arScene(doc: SceneDoc, anchorPoses: Poses = {}, physics: ArPhysicsOpts = {}): ArScene {
  const world = worldPoses(doc, anchorPoses), assets = new Map((doc.assets ?? []).map((a) => [a.id, a]));
  const local = (id: string) => { const e = doc.entities.find((x) => x.id === id)!, a = root(doc, e); return { anchor: label(doc, a), pose: relative(world[id], a ? world[a] : IDENTITY) }; };
  const audio = doc.entities.flatMap((e): ArSceneAudio[] => {
    const uri = e.kind === "audio" && e.visible !== false && e.asset ? assets.get(e.asset)?.uri : undefined;
    if (!uri) return [];
    const c = e.components?.audio ?? {}, { anchor, pose } = local(e.id);
    return [{ id: e.id, anchor, uri, position: pose.position, spatial: c.spatial !== false, loop: c.loop === true, volume: c.volume ?? 1, refDistance: c.refDistance ?? 1, maxDistance: c.maxDistance ?? 20, rolloff: c.rolloff ?? 1 }];
  });
  const bodies = doc.environment?.physics ? doc.entities.flatMap((e): ArSceneBody[] => {
    const c = e.components?.physics;
    if (!c) return [];
    const { anchor, pose } = local(e.id), sphere = (c.shape ?? (e.shape === "sphere" ? "sphere" : "box")) === "sphere";
    return [{ id: e.id, anchor, body: c.body, shape: c.shape ?? (sphere ? "sphere" : "box"), mass: c.body === "dynamic" ? c.mass ?? 1 : 0, restitution: c.restitution ?? 0.3, friction: c.friction ?? 0.5, position: physics.poses?.[e.id] ?? pose.position, size: e.shape === "plane" ? [pose.scale[0], 0, pose.scale[2]] : pose.scale }];
  }) : [];
  return { audio, bodies, ...(bodies.length ? { gravity: physics.gravity ?? [0, -9.81, 0] as Vec3 } : {}), ...(doc.persist?.key ? { persist: { key: doc.persist.key, scope: doc.persist.scope ?? "device" } } : {}) };
}
