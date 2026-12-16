// Small vector and quaternion maths the scene package needs (no three.js: viewers stay thin, tests run anywhere).
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w
export type Pose = { position: Vec3; rotation: Quat; scale: Vec3 };
export const ID_QUAT: Quat = [0, 0, 0, 1];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]; // unit quaternions
export const rotate = (q: Quat, v: Vec3): Vec3 => { const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q)); return [p[0], p[1], p[2]]; };
/** The shortest rotation taking direction `a` to direction `b`. */
export function quatFromTo(a: Vec3, b: Vec3): Quat {
  const u = norm(a), v = norm(b), d = dot(u, v);
  if (d < -0.999999) { const ax = norm(Math.abs(u[0]) < 0.9 ? cross(u, [1, 0, 0]) : cross(u, [0, 1, 0])); return [ax[0], ax[1], ax[2], 0]; }
  const c = cross(u, v), w = 1 + d, l = Math.hypot(c[0], c[1], c[2], w);
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
export const quatYaw = (yaw: number): Quat => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
/** Euler degrees (x, y, z order as three.js XYZ) of a quaternion. */
export function toEulerDeg(q: Quat): Vec3 {
  const [x, y, z, w] = q, d = 180 / Math.PI;
  const sy = Math.max(-1, Math.min(1, 2 * (w * y + x * z)));
  const ey = Math.asin(sy);
  const ex = Math.atan2(2 * (w * x - y * z), 1 - 2 * (x * x + y * y));
  const ez = Math.atan2(2 * (w * z - x * y), 1 - 2 * (y * y + z * z));
  return [ex * d, ey * d, ez * d].map((n) => Math.round(n * 1e6) / 1e6) as Vec3;
}
/** child expressed in the parent's space -> in the parent's parent's space. */
export function compose(parent: Pose, child: Pose): Pose {
  const p = rotate(parent.rotation, [child.position[0] * parent.scale[0], child.position[1] * parent.scale[1], child.position[2] * parent.scale[2]]);
  return { position: add(parent.position, p), rotation: qmul(parent.rotation, child.rotation), scale: [parent.scale[0] * child.scale[0], parent.scale[1] * child.scale[1], parent.scale[2] * child.scale[2]] };
}
export const IDENTITY: Pose = { position: [0, 0, 0], rotation: ID_QUAT, scale: [1, 1, 1] };
