import { plot3dProblems } from "@utopia/blocks/plot3d";
import { defineCapability } from "../types";

export default defineCapability({
  name: "plot3d",
  order: 31,
  components: {
    Plot3D: {
      doc: "A list as a 3D chart on the Scene3D engine: `kind` scatter (points at `xKey`, `yKey`, `zKey`), bars (an x by y grid of bars, heights from `zKey`, summed per cell) or surface (a sheet over that grid). `data` is the list, bound like Plot's; `seriesKey` colours points and bars by series from the theme's colours; `xLabel`, `yLabel`, `zLabel` name the axes; drag to orbit; `onTap` gets `row` (the tapped row) and `index`. Up to 5000 points (70 x 70 for bars and surface); past that the plot says how many it shows. Where 3D can't run it is the 2D Plot of the same data.",
      prompt: "Plot3D(data, kind: scatter|bars|surface, xKey, yKey, zKey, seriesKey, xLabel, yLabel, zLabel, width, height, autoRotate, onTap ($event/row)) a list as a 3D chart (up to 5000 points); falls back to a 2D Plot without WebGL/WebGPU.",
      after: "Scene3D",
      canvas: true,
      check: (def) => plot3dProblems(def),
    },
  },
  renderer: { from: "packages/kit/capabilities/plot3d/renderer", export: "PLOT3D" },
  skill: "skill.md",
  when: "3\\s?d (chart|plot|graph|bars?|scatter|surface)|(chart|plot|graph).*3\\s?d|scatter|surface plot",
  fallback: "Plot3D needs WebGL2 or WebGPU; without it the data shows as a flat 2D Plot instead",
  targets: { input: ["touch"] },
});
