// ADR 0105: two devices with different world frames agree on where a person is by going through a shared anchor.
import { describe, expect, it } from "vitest";
import { quatYaw, type Pose, type Vec3 } from "@utopia/scene/math";
import { fromShared, presence, readPresence, toShared } from "@utopia/scene/shared";

const pose = (position: Vec3, yaw = 0): Pose => ({ position, rotation: quatYaw(yaw), scale: [1, 1, 1] });
const near = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6));

describe("shared AR frame", () => {
  it("to then from the same anchor gives back the pose", () => {
    const anchor = pose([1, 0, -2], 0.7), head = pose([3, 1.6, 4], -1.1);
    const back = fromShared(anchor, toShared(anchor, head));
    near(back.position, head.position); near(back.rotation, head.rotation);
  });
  it("two devices with different frames see the same person at the same place relative to the anchor", () => {
    // device A: anchor at (0,0,-1); person at (2,0,-1), i.e. 2 m right of the anchor. Device B's frame is turned 90 degrees and shifted.
    const a = presence(pose([0, 0, -1]), pose([2, 0, -1]));
    const anchorB = pose([5, 0, 5], Math.PI / 2);
    const inB = fromShared(anchorB, readPresence(a)!);
    const again = toShared(anchorB, inB);
    near(again.position, [2, 0, 0]); // 2 m along the anchor's x axis in either frame
  });
  it("ignores malformed presence, unknown kinds, NaN and a zero rotation", () => {
    for (const bad of [null, 1, {}, { t: "pose", p: [0, 0], r: [0, 0, 0, 1] }, { t: "pose", p: [0, 0, NaN], r: [0, 0, 0, 1] }, { t: "pose", p: [0, 0, 0], r: [0, 0, 0, 0] }, { t: "other", p: [0, 0, 0], r: [0, 0, 0, 1] }]) expect(readPresence(bad)).toBeNull();
  });
  it("normalises a slightly off rotation", () => {
    near(readPresence({ t: "pose", p: [0, 0, 0], r: [0, 0, 0, 2] })!.rotation, [0, 0, 0, 1]);
  });
});
