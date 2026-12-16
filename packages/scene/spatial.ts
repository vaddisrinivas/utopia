// Parts of the Home object finder, as pure functions over a scene: pins that persist, an arrow to a thing, a floor map. Each returns a new scene; none draws.
import { worldPoses, type Entity, type Poses, type SceneDoc } from "./index";
import { add, len, norm, qmul, quatFromTo, quatYaw, rotate, sub, type Pose, type Vec3 } from "./math";

export const FIND_ARROW = "find-arrow";
const without = (doc: SceneDoc, ids: string[]): SceneDoc => ({ ...doc, entities: doc.entities.filter((e) => !ids.includes(e.id)) });

/** Keeps the scene and its anchors where the person left them (L62 stores them under `key`). */
export const withPersist = (doc: SceneDoc, key: string, scope: "device" | "workspace" = "device"): SceneDoc => ({ ...doc, persist: { key, scope } });

/** The arrow for a camera and a target point: it floats 1 m ahead and a little below the view and points at the target. `bearing` is degrees right of straight ahead (negative is left). */
export function arrowTo(camera: Pose, target: Vec3) {
  const ahead = rotate(camera.rotation, [0, 0, -1]), at = add(add(camera.position, ahead), [0, -0.25, 0]), to = sub(target, at);
  const flat = (v: Vec3) => Math.atan2(v[0], -v[2]), turn = flat(sub(target, camera.position)) - flat(ahead);
  const bearing = ((((turn * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
  return { position: at, rotation: quatFromTo([0, 1, 0], norm(to)), distance: len(sub(target, camera.position)), bearing };
}

/** Adds (or moves) the find arrow and its distance label toward `targetId`. Unknown target: the scene is returned unchanged. */
export function withFindArrow(doc: SceneDoc, camera: Pose, targetId: string, poses: Poses = worldPoses(doc)): SceneDoc {
  const t = poses[targetId];
  if (!t) return doc;
  const a = arrowTo(camera, t.position), arrow: Entity = { id: FIND_ARROW, kind: "shape", shape: "cone", transform: { position: a.position, rotation: a.rotation, scale: [0.08, 0.2, 0.08] }, material: { color: "#ffd400" } };
  const label: Entity = { id: `${FIND_ARROW}-label`, kind: "text", text: `${a.distance < 10 ? a.distance.toFixed(1) : Math.round(a.distance)} m`, transform: { position: add(a.position, [0, 0.12, 0]) }, components: { billboard: true } };
  return { ...without(doc, [FIND_ARROW, label.id]), entities: [...without(doc, [FIND_ARROW, label.id]).entities, arrow, label] };
}

/** A pin the person placed: a marker and a label at `position` in the space of `parent` (default: the world anchor, added when missing). Same id replaces. Marks the scene persistent. */
export function withPin(doc: SceneDoc, pin: { id: string; label: string; position: Vec3; parent?: string; of?: string; at?: number; key?: string }): SceneDoc {
  const parent = pin.parent ?? doc.anchors?.find((a) => a.kind === "world")?.id ?? "world", base = without(doc, [pin.id, `${pin.id}-label`]);
  const anchors = base.anchors?.some((a) => a.id === parent) || pin.parent ? base.anchors : [...(base.anchors ?? []), { id: parent, kind: "world" as const }];
  const marker: Entity = { id: pin.id, kind: "shape", shape: "sphere", parent, transform: { position: pin.position, scale: 0.04 }, material: { color: "#ff3b30" }, components: { pin: { label: pin.label, of: pin.of, at: pin.at }, place: { label: pin.label } } };
  const text: Entity = { id: `${pin.id}-label`, kind: "text", text: pin.label, parent: pin.id, transform: { position: [0, 1.5, 0] }, components: { billboard: true } };
  return withPersist({ ...base, anchors, entities: [...base.entities, marker, text] }, pin.key ?? base.persist?.key ?? "pins", base.persist?.scope);
}

/** Every pin with its place in the world. */
export const pins = (doc: SceneDoc, poses: Poses = worldPoses(doc)) =>
  doc.entities.filter((e) => e.components?.pin).map((e) => ({ id: e.id, label: e.components!.pin!.label, of: e.components!.pin!.of, position: poses[e.id].position }));

/** The 3D floor map: a floor of `size` metres with a dot for each `place` (pins included) and for `you`, seen from above in the room's own proportions (x right, z toward the bottom). */
export function floorMap(doc: SceneDoc, opts: { you?: Pose; size?: number; poses?: Poses } = {}): SceneDoc {
  const size = opts.size ?? 0.6, poses = opts.poses ?? worldPoses(doc), spots = doc.entities.filter((e) => e.components?.place).map((e) => ({ id: e.id, label: e.components!.place!.label, p: poses[e.id].position }));
  const pts = [...spots.map((s) => s.p), ...(opts.you ? [opts.you.position] : [])], reach = Math.max(1, ...pts.flatMap((p) => [Math.abs(p[0]), Math.abs(p[2])])), k = size / 2 / reach;
  const dot = (id: string, p: Vec3, color: string, r: number): Entity => ({ id, kind: "shape", shape: "cylinder", parent: "map", transform: { position: [p[0] * k, 0.01, p[2] * k], scale: [r, 0.004, r] }, material: { color } });
  const floor: Entity = { id: "map-floor", kind: "shape", shape: "plane", parent: "map", transform: { rotation: quatFromTo([0, 0, 1], [0, 1, 0]), scale: [size, size, 1] }, material: { color: "#1c1c1e", opacity: 0.85 } };
  const you: Entity[] = opts.you ? [dot("map-you", opts.you.position, "#0a84ff", 0.03), { id: "map-you-heading", kind: "shape", shape: "cone", parent: "map", transform: { position: [opts.you.position[0] * k, 0.02, opts.you.position[2] * k], rotation: qmul(quatYaw(Math.atan2(-rotate(opts.you.rotation, [0, 0, -1])[0], -rotate(opts.you.rotation, [0, 0, -1])[2])), quatFromTo([0, 1, 0], [0, 0, -1])), scale: [0.02, 0.05, 0.02] }, material: { color: "#0a84ff" } }] : [];
  return { version: 1, mode: "3d", anchors: [{ id: "map", kind: "plane", plane: "horizontal" }], entities: [floor, ...spots.map((s) => dot(`map-${s.id}`, s.p, "#ff3b30", 0.025)), ...you], environment: { lighting: "studio" } };
}
