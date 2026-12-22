// Game sound entries may buzz and speak (ADR 0087): cueOps maps them to haptic/speak ops, the haptic op honours kind and pattern.
import { describe, expect, it } from "vitest";
import { cueOps } from "@utopia/kit/capabilities/game/renderer";

describe("game cues", () => {
  it("maps haptic kinds, patterns and speech to ops", () => {
    expect(cueOps({ hz: 440, haptic: "heavy", speak: "Level up" })).toEqual([{ native: "haptic", args: { kind: "heavy" } }, { native: "speak", args: { text: "Level up" } }]);
    expect(cueOps({ hz: 1, haptic: [10, 20, 10] })).toEqual([{ native: "haptic", args: { pattern: [10, 20, 10] } }]);
    expect(cueOps({ hz: 1, speak: { text: "Hola", lang: "es", rate: 1.2 } })).toEqual([{ native: "speak", args: { text: "Hola", lang: "es", rate: 1.2 } }]);
  });
  it("drops malformed cues and plain tones", () => {
    expect(cueOps({ hz: 440 })).toEqual([]);
    expect(cueOps(undefined)).toEqual([]);
    expect(cueOps({ haptic: "nope", speak: "" })).toEqual([]);
    expect(cueOps({ haptic: [-1] })).toEqual([]);
    expect(cueOps({ haptic: Array(33).fill(1) })).toEqual([]);
  });
});
