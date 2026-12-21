// ADR 0105: the smallest multi-person AR slice. Each person's device keeps its own world frame; people agree on one shared anchor (a QR, an image or a cloud anchor
// each device resolves itself) and exchange poses relative to it. This file is only the maths and the payload; it rides in a live room's `say.d` (packages/sync/live.ts), so the wire format is unchanged.
import { compose, qinv, qmul, rotate, sub, type Pose, type Quat, type Vec3 } from "./math";

const unit = (p: Pose): Pose => ({ ...p, scale: [1, 1, 1] });
/** A pose in this device's world, as seen from the shared anchor (both are poses in the same device frame). */
export const toShared = (anchor: Pose, world: Pose): Pose => ({ position: rotate(qinv(anchor.rotation), sub(world.position, anchor.position)), rotation: qmul(qinv(anchor.rotation), world.rotation), scale: [1, 1, 1] });
/** A pose received in the shared frame, placed in this device's world. */
export const fromShared = (anchor: Pose, shared: Pose): Pose => compose(unit(anchor), unit(shared));

const finite = (a: unknown, n: number): a is number[] => Array.isArray(a) && a.length === n && a.every((x) => typeof x === "number" && Number.isFinite(x));
/** The payload for `say.d`: where this person's head is, in the shared frame. */
export const presence = (anchor: Pose, head: Pose) => { const s = toShared(anchor, head); return { t: "pose" as const, p: s.position, r: s.rotation }; };
/** A received payload as a pose in the shared frame, or null if it is not a well-formed presence message (unknown or malformed input is ignored, never thrown on). */
export function readPresence(d: unknown): Pose | null {
  const o = d as { t?: unknown; p?: unknown; r?: unknown } | null;
  if (!o || o.t !== "pose" || !finite(o.p, 3) || !finite(o.r, 4)) return null;
  const n = Math.hypot(...(o.r as number[])); if (n < 1e-6) return null;
  return { position: o.p as Vec3, rotation: (o.r as number[]).map((x) => x / n) as Quat, scale: [1, 1, 1] };
}
