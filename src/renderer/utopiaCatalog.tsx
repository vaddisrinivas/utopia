import { Pressable, Text, View } from "react-native";
import { useExplain } from "./ExplainSheet";
import { CATALOG_ID } from "../utopia/package";
import { basicRendererCatalog } from "./basicCatalog";
import type { ComponentRenderer, RendererCatalog } from "./Surface";
import { Board } from "./board";
import { withMotion } from "./animate";
import { DRAW } from "./draw";
import { CAP_RENDERERS } from "./capabilities.gen";
import { KIT } from "./kit";
import { RichText, Sketch } from "./richtext";
import { theme } from "./theme";

import { w as tw } from "../shell/strings/localize";
const c = theme.color;

/** Big number with a label: `{label, value, caption?}`. A short caption ("$", "km") reads as the value's unit. */
const Stat: ComponentRenderer = ({ def, node }) => {
  const cap = def.caption === undefined ? "" : node.string(def.caption), unit = cap.length <= 4, explain = useExplain(def.value); // a total you can tap: "how this was worked out"
  const Box = explain ? Pressable : View;
  return (
  <Box {...(explain ? { onPress: explain, role: "button", accessibilityHint: tw("Shows how this was worked out") } : {})} style={[{ backgroundColor: c.raised, borderRadius: theme.radius, padding: 14, minWidth: 96, flexGrow: 1 }, node.style]} {...node.a11y}>
    <Text style={{ color: c.muted, fontSize: theme.size.sm, fontWeight: "600" }}>{node.string(def.label)}</Text>
    <Text style={{ color: c.text, fontSize: theme.font.h1, fontWeight: "700", marginTop: 2 }}>
      {node.string(def.value)}
      {unit && cap ? <Text style={{ color: c.muted, fontSize: theme.size.md, fontWeight: "600" }}> {cap}</Text> : null}
    </Text>
    {cap && !unit ? <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{cap}</Text> : null}
  </Box>
  );
};

/** Legacy bar chart: the kit Plot as bars (`labelKey`/`valueKey` as before). */
const Chart: ComponentRenderer = (p) => <KIT.Plot {...p} def={{ ...p.def, variant: "bar" }} />;

/** `value` 0..1 (or `value`/`max`) with optional label. */
const Progress: ComponentRenderer = ({ def, node }) => {
  const max = def.max === undefined ? 1 : node.number(def.max) || 1;
  const p = Math.max(0, Math.min(1, (node.number(def.value) ?? 0) / max));
  return (
    <View style={[{ gap: 4 }, node.style]} aria-label={`${Math.round(p * 100)}%`} {...node.a11y} role="progressbar" aria-valuenow={Math.round(p * 100)}>
      {def.label !== undefined && <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{node.string(def.label)}</Text>}
      <View style={{ height: 10, backgroundColor: c.raised, borderRadius: 5, overflow: "hidden" }}>
        <View style={{ width: `${p * 100}%`, height: "100%", backgroundColor: c.accent }} />
      </View>
    </View>
  );
};

/** Basic catalog + Utopia components, under the Utopia catalog id. */
export const utopiaRendererCatalog: RendererCatalog = {
  id: CATALOG_ID,
  components: Object.fromEntries(Object.entries({ ...basicRendererCatalog.components, Stat, Chart, Progress, Board, ...KIT, ...DRAW, ...CAP_RENDERERS, RichText, Sketch }).map(([k, r]) => [k, withMotion(r)])),
};
