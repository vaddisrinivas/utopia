// What the native adapter (native.ts) needs to place an entity: the anchor it hangs from, and a pose relative to that anchor.
import type { Entity, SceneDoc } from "./index";
import { compose, type Pose } from "./math";

export const root = (doc: SceneDoc, e: Entity): string | undefined => { for (let p = e.parent, n = 0; p && n < 99; n++) { const a = doc.anchors?.find((x) => x.id === p); if (a) return a.id; p = doc.entities.find((x) => x.id === p)?.parent; } return undefined; };

/** `pose` expressed relative to `base`. */
export function relative(pose: Pose, base: Pose): Pose {
  const q = base.rotation, inv: [number, number, number, number] = [-q[0], -q[1], -q[2], q[3]];
  return compose({ position: [0, 0, 0], rotation: inv, scale: [1, 1, 1] }, { position: [pose.position[0] - base.position[0], pose.position[1] - base.position[1], pose.position[2] - base.position[2]], rotation: pose.rotation, scale: pose.scale });
}
