// Card depth: how far a card tips toward the pointer or the phone's tilt. Pure, so tests read it; packages/core/Tilt.tsx draws it.
/** The most a card tips, in degrees: subtle. */
export const MAX_TILT = 6;
const clamp = (v: number) => Math.max(-MAX_TILT, Math.min(MAX_TILT, v)) + 0; // + 0: never -0
/** The tip `[rotateX, rotateY]` in degrees for a pointer at `x`, `y` inside a box of `w` by `h`: the card leans toward it. */
export const pointerTilt = (x: number, y: number, w: number, h: number): [number, number] => (w > 0 && h > 0 ? [clamp(-(y / h - 0.5) * 2 * MAX_TILT), clamp((x / w - 0.5) * 2 * MAX_TILT)] : [0, 0]);
/** The tip for a phone turned `beta` (forward) and `gamma` (sideways) radians from where it was held. */
export const deviceTilt = (beta: number, gamma: number): [number, number] => [clamp((-beta * 180) / Math.PI / 4), clamp((gamma * 180) / Math.PI / 4)];
