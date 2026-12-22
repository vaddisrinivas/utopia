// The one scene format (ADR 0072): types, validator, the parts L61's showcase apps need (pins, tags that follow, find arrow, floor map, spatial audio, physics hints) and adapters
// so the thin viewers (ARKit/RealityKit, ARCore/SceneView, WebXR/three.js, the 2D fallback) only draw. Data only: no scripts. Schema: spec/v3/scene.schema.json.
import { scene as check } from "@utopia/util/validators.gen.js"; // precompiled at build time (ADR 0048): the web CSP has no unsafe-eval, so Ajv cannot compile here
import { IDENTITY, ID_QUAT, compose, type Pose, type Quat, type Vec3 } from "./math";

export type { Pose, Quat, Vec3 } from "./math";
export type Transform = { position?: Vec3; rotation?: Quat; scale?: number | Vec3 };
export type Asset = { id: string; type: "gltf" | "image" | "audio" | "video"; uri?: string; hash?: string };
export type Anchor = { id: string; kind: "world" | "plane" | "image" | "face" | "hand" | "geo" | "shared"; plane?: "horizontal" | "vertical" | "any"; image?: string; width?: number; geo?: { lat: number; lon: number; alt?: number }; sharedId?: string; transform?: Transform };
/** Typed `components` (viewers ignore unknown keys). */
export type Components = {
  /** Sound from this entity. `asset` of the entity names the audio file. `spatial` (default true) pans and fades by distance (inverse model, WebAudio-style). */
  audio?: { spatial?: boolean; loop?: boolean; volume?: number; refDistance?: number; maxDistance?: number; rolloff?: number };
  /** Physics hint for a viewer that has an engine; `dynamic` falls, `static` collides, `kinematic` is moved by the scene. */
  physics?: { body: "static" | "dynamic" | "kinematic"; shape?: "box" | "sphere" | "mesh"; mass?: number; restitution?: number; friction?: number };
  /** A pin the person placed (Home object finder): `label` and what it marks; the scene's `persist` keeps it where left. */
  pin?: { label: string; of?: string; at?: number };
  /** Appears on the floor map as a dot. */
  place?: { label?: string };
  /** Turns to face the viewer. */
  billboard?: boolean;
  [k: string]: unknown;
};
export type Entity = { id: string; kind: "model" | "text" | "shape" | "light" | "camera" | "audio" | "group" | "ui"; parent?: string; transform?: Transform; asset?: string; text?: string; shape?: "box" | "sphere" | "plane" | "cylinder" | "cone"; material?: { color?: string; opacity?: number; metalness?: number; roughness?: number }; visible?: boolean; components?: Components };
export type Interaction = { entity: string; trigger: "tap" | "gaze" | "grab" | "proximity" | "voice" | "timer"; arg?: unknown; action: { builtin?: "animate" | "set" | "play" | "spawn" | "remove"; event?: Record<string, unknown>; args?: Record<string, unknown> } };
export type SceneDoc = { version: 1; mode: "2d" | "3d" | "ar" | "vr"; assets?: Asset[]; anchors?: Anchor[]; entities: Entity[]; interactions?: Interaction[]; environment?: { background?: string; lighting?: "auto" | "studio" | "outdoor" | "none"; physics?: boolean }; persist?: { key?: string; scope?: "device" | "workspace" } };

/** Whether `doc` is a good scene: the schema, then what a schema can't say (unique ids, parents, assets and image markers exist, no parent loops). Errors are sentences. */
export function validateScene(doc: unknown): { ok: boolean; errors: string[] } {
  if (!check(doc)) return { ok: false, errors: (check.errors ?? []).map((e) => `${e.instancePath || "scene"} ${e.message ?? "is wrong"}`) };
  const d = doc as SceneDoc, errors: string[] = [], ids = new Map<string, string>(), assets = new Map((d.assets ?? []).map((a) => [a.id, a]));
  for (const [list, what] of [[d.anchors ?? [], "anchor"], [d.entities, "entity"]] as const) for (const x of list) { if (ids.has(x.id)) errors.push(`${what} id "${x.id}" is used twice`); ids.set(x.id, what); }
  for (const a of d.anchors ?? []) {
    if (a.kind === "image" && (!a.image || assets.get(a.image)?.type !== "image")) errors.push(`anchor "${a.id}" is an image anchor and needs "image": the id of an image asset`);
    if (a.kind === "shared" && !a.sharedId) errors.push(`anchor "${a.id}" is shared and needs "sharedId"`);
  }
  for (const e of d.entities) {
    if (e.parent && !ids.has(e.parent)) errors.push(`entity "${e.id}" has parent "${e.parent}", which isn't an entity or anchor`);
    if (e.asset && !assets.has(e.asset)) errors.push(`entity "${e.id}" uses asset "${e.asset}", which isn't in assets`);
    if (e.kind === "audio" && e.asset && assets.get(e.asset)?.type !== "audio") errors.push(`entity "${e.id}" is audio and needs an audio asset`);
    if (e.kind === "model" && e.asset && assets.get(e.asset)?.type !== "gltf") errors.push(`entity "${e.id}" is a model and needs a gltf asset`);
    for (let p = e.parent, n = 0; p && ids.get(p) === "entity"; n++) { if (p === e.id || n > d.entities.length) { errors.push(`entity "${e.id}" is its own ancestor`); break; } p = d.entities.find((x) => x.id === p)?.parent; }
  }
  for (const i of d.interactions ?? []) if (!ids.has(i.entity)) errors.push(`interaction on "${i.entity}": no such entity`);
  return { ok: !errors.length, errors };
}

const poseOf = (t: Transform | undefined): Pose => ({ position: t?.position ?? [0, 0, 0], rotation: t?.rotation ?? ID_QUAT, scale: typeof t?.scale === "number" ? [t.scale, t.scale, t.scale] : t?.scale ?? [1, 1, 1] });
export type Poses = Record<string, Pose>;

/**
 * World pose of every anchor and entity. The viewer reports where it found each anchor (`anchorPoses`: a tapped plane, a tracked picture or object); an anchor it has not
 * found yet sits at its own transform. A tag whose parent is a tracked anchor therefore follows the object with no code: report the new pose and call this again.
 */
export function worldPoses(doc: SceneDoc, anchorPoses: Poses = {}): Poses {
  const out: Poses = {}, byId = new Map(doc.entities.map((e) => [e.id, e]));
  for (const a of doc.anchors ?? []) out[a.id] = anchorPoses[a.id] ?? { ...poseOf(a.transform), ...(a.kind === "image" ? { scale: [1, 1, 1] as Vec3 } : {}) }; // an image anchor's scale is the picture's width, not a scale for what sits on it
  const go = (id: string, seen: Set<string>): Pose => {
    if (out[id]) return out[id];
    const e = byId.get(id);
    if (!e || seen.has(id)) return IDENTITY;
    seen.add(id);
    return (out[id] = compose(e.parent ? go(e.parent, seen) : IDENTITY, poseOf(e.transform)));
  };
  for (const e of doc.entities) go(e.id, new Set());
  return out;
}

export { arrowTo, withFindArrow, floorMap, withPin, pins, withPersist, FIND_ARROW } from "./spatial";
export { audioSources, spatialAudio, physicsHints, type AudioLike, type AudioSource } from "./audio";
export { toNodes, toImages, arConfig, flat2d, type Flat2d } from "./viewers";
export { arScene, type ArScene, type ArSceneAudio, type ArSceneBody } from "./native";
