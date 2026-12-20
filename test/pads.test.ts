import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const comps = (id: string) => (JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")).messages as { createSurface?: { components: Record<string, unknown>[] } }[]).flatMap((m) => m.createSurface?.components ?? []);

describe("Waveform, Pad and large Slider in the studio and world apps", () => {
  it("clip-trimmer edits start and end on one Waveform, with no separate end box", () => {
    const c = comps("clip-trimmer");
    expect(c.find((x) => x.id === "in_start")).toMatchObject({ component: "Waveform", start: { "@path": "/draft/start" }, end: { "@path": "/draft/end" } });
    expect(c.some((x) => x.id === "in_end")).toBe(false);
  });
  it("spatial-mix places azimuth and elevation on one Pad with elevation's own range", () => {
    expect(comps("spatial-mix").find((x) => x.id === "in_azimuth")).toMatchObject({ component: "Pad", min: -180, max: 180, yMin: -90, yMax: 90 });
  });
  it("mixer gain and haptics strength are large sliders", () => {
    expect(comps("multitrack-mixer").find((x) => x.id === "in_gain")).toMatchObject({ component: "Slider", size: "large" });
    expect(comps("world-haptics").find((x) => x.id === "in_strength")).toMatchObject({ component: "Slider", size: "large", max: 10 });
  });
});
