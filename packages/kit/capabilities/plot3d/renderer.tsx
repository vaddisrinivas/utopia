// Plot3D: a list as a 3D scatter, bars or surface on the one Scene3D engine (packages/blocks/plot3d.ts lays it out). Where 3D can't run it is the 2D Plot of the same data.
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { withCtx, SceneView } from "@utopia/kit/components/draw";
import { baseCatalog } from "@utopia/core/baseCatalog";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { PLOT3D_KINDS, plotScene } from "@utopia/blocks/plot3d";
import { isWeb } from "@utopia/util/platform";
import { w as tw } from "@utopia/core/host";

const c = theme.color;
/** Whether this web page can draw 3D at all (WebGPU or WebGL2); phones find out when the engine starts. */
const canDraw = () => !isWeb() || (typeof navigator !== "undefined" && "gpu" in navigator) || !!(typeof document !== "undefined" && document.createElement("canvas").getContext?.("webgl2"));

/** Plot3D: `data` rows plotted by `xKey`, `yKey` and `zKey` (the height) as `kind` scatter, bars (x by y grid) or surface; `seriesKey` colours by series; `onTap` gets `row` and `index` of the tapped point. */
const Plot3D: ComponentRenderer = (p) => {
  const { def, node } = p, [failed, setFailed] = useState(false);
  const str = (v: unknown, d: string) => (typeof v === "string" && v ? v : d), kind = PLOT3D_KINDS.find((k) => k === node.string(def.kind)) ?? "scatter";
  const xKey = str(def.xKey, "x"), yKey = str(def.yKey, "y"), zKey = str(def.zKey, "z"), seriesKey = typeof def.seriesKey === "string" ? def.seriesKey : undefined;
  const raw = node.resolve(def.data), data = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  const key = JSON.stringify([data, kind, xKey, yKey, zKey, seriesKey, def.xLabel, def.yLabel, def.zLabel, node.number(def.width), node.number(def.height), def.autoRotate]);
  const plot = useMemo(() => plotScene(data, {
    kind, xKey, yKey, zKey, seriesKey, labels: { x: str(def.xLabel, xKey), y: str(def.yLabel, yKey), z: str(def.zLabel, zKey) },
    width: node.number(def.width) ?? 320, height: node.number(def.height) ?? 300, spin: def.autoRotate === true ? 20 : 0,
  }, c), [key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` is everything it reads
  const Plot = baseCatalog().components.Plot!, flat = <Plot {...p} def={{ ...def, component: "Plot", variant: kind === "bars" ? "bar" : "line", labelKey: xKey, valueKey: zKey, data }} />;
  if (failed || !canDraw()) return flat;
  return (
    <View style={{ gap: 8 }} {...node.a11y}>
      {def.title !== undefined ? <Text style={{ color: c.text, fontWeight: "600" }}>{node.string(def.title)}</Text> : null}
      <SceneView scene={plot.scene} node={node} live fallback={flat} onProblem={(m) => m.startsWith("3D") && setFailed(true)}
        tap={(id) => { const i = plot.row(id); if (i !== undefined && def.onTap) node.dispatch(withCtx(def.onTap, { row: data[i], index: i })); }} />
      {plot.total > plot.shown ? <Text style={{ color: c.muted, fontSize: theme.size.xs }}>{tw("Showing the first {shown} of {total} points", { shown: plot.shown, total: plot.total })}</Text> : null}
    </View>
  );
};
export const PLOT3D: Record<string, ComponentRenderer> = { Plot3D };
