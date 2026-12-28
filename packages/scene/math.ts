// Small vector and quaternion maths the scene package needs (no three.js: viewers stay thin, tests run anywhere).
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w
export type Pose = { position: Vec3; rotation: Quat; scale: Vec3 };
export const ID_QUAT: Quat = [0, 0, 0, 1];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]; // unit quaternions
export const rotate = (q: Quat, v: Vec3): Vec3 => { const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q)); return [p[0], p[1], p[2]]; };
/** child expressed in the parent's space -> in the parent's parent's space. */
export function compose(parent: Pose, child: Pose): Pose {
  const p = rotate(parent.rotation, [child.position[0] * parent.scale[0], child.position[1] * parent.scale[1], child.position[2] * parent.scale[2]]);
  return { position: add(parent.position, p), rotation: qmul(parent.rotation, child.rotation), scale: [parent.scale[0] * child.scale[0], parent.scale[1] * child.scale[1], parent.scale[2] * child.scale[2]] };
}
export const IDENTITY: Pose = { position: [0, 0, 0], rotation: ID_QUAT, scale: [1, 1, 1] };
