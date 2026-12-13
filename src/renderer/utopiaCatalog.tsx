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
import { useState } from "react";
import { useAccent, useTileSize } from "./look";
import { money } from "./money";
import { locale } from "../shell/strings";

import { w as tw } from "../shell/strings/localize";
const c = theme.color;

/** Big number with a label: `{label, value, caption?, currency?}`. A short caption ("$", "km") reads as the value's unit. `currency` (an ISO code like "EUR", or "auto" for the device's) shows a numeric `value` as money, with its symbol. */
const Stat: ComponentRenderer = ({ def, node }) => {
  const cap = def.caption === undefined ? "" : node.string(def.caption), unit = cap.length <= 4, explain = useExplain(def.value); // a total you can tap: "how this was worked out"
  const Box = explain ? Pressable : View, shown = def.currency === undefined ? node.string(def.value) : money(node.string(def.value), node.string(def.currency), locale());
  const [wide, setWide] = useState(0), em = [...shown].reduce((n, ch) => n + (/[\p{L}\p{N}$]/u.test(ch) ? 0.7 : 0.4), 0) || 1;
  const size = wide ? Math.max(16, Math.min(theme.font.h1, Math.floor((wide - 28) / em))) : theme.font.h1; // a long figure shrinks to fit its tile, never past the edge
  useTileSize(shown.length); // the grid picks its columns from the longest figure
  return (
  <Box {...(explain ? { onPress: explain, role: "button", accessibilityHint: tw("Shows how this was worked out") } : {})} onLayout={(e) => setWide(e.nativeEvent.layout.width)} style={[{ backgroundColor: c.raised, borderRadius: theme.radius, paddingVertical: 12, paddingHorizontal: 14, minWidth: 96, flexGrow: 1, overflow: "hidden" }, node.style, { flexBasis: "auto" }]} {...node.a11y}>
    <Text numberOfLines={2} style={{ color: c.text, opacity: 0.72, fontSize: theme.size.sm, fontWeight: "500" }}>{node.string(def.label)}</Text>
    <Text style={{ color: c.text, fontSize: size, lineHeight: Math.round(theme.font.h1 * 1.15), fontWeight: "700", fontVariant: ["tabular-nums"] }}>
      {shown}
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
  const p = Math.max(0, Math.min(1, (node.number(def.value) ?? 0) / max)), { accent } = useAccent();
  return (
    <View style={[{ gap: 4 }, node.style]} aria-label={`${Math.round(p * 100)}%`} {...node.a11y} role="progressbar" aria-valuenow={Math.round(p * 100)}>
      {def.label !== undefined && <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{node.string(def.label)}</Text>}
      <View style={{ height: 10, backgroundColor: c.raised, borderRadius: 5, overflow: "hidden" }}>
        <View style={{ width: `${p * 100}%`, height: "100%", backgroundColor: accent }} />
      </View>
    </View>
  );
};

/** The app's content as a page: one column no wider than the theme's page width, centred, with the theme's padding. */
const Page: ComponentRenderer = ({ def, node }) => (
  <View style={[{ width: "100%", maxWidth: theme.page.max, alignSelf: "center", padding: theme.space(theme.page.gutter), gap: theme.space(4) }, node.style]} {...node.a11y}>{node.children(def.children)}</View>
);

/** A titled part of a page. With an `action`, a "See all" button on the title line runs it (put the section's id in the action's `context`). */
const Section: ComponentRenderer = ({ def, node }) => {
  const { accent } = useAccent(), title = node.string(def.title);
  return (
    <View style={[{ gap: theme.space(3) }, node.style]} {...node.a11y}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space(2) }}>
        <Text role="heading" aria-level={2} style={{ flex: 1, color: c.text, fontSize: theme.font.h3, fontWeight: "700" }}>{title}</Text>
        {def.action ? <Pressable role="button" aria-label={`${tw("See all")} ${title}`} onPress={() => node.dispatch(def.action)} style={{ minHeight: theme.minTarget, justifyContent: "center", paddingHorizontal: theme.space(2) }}><Text style={{ color: accent, fontSize: theme.size.md, fontWeight: "700" }}>{tw("See all")}</Text></Pressable> : null}
      </View>
      {node.children(def.children)}
    </View>
  );
};

/** Basic catalog + Utopia components, under the Utopia catalog id. */
export const utopiaRendererCatalog: RendererCatalog = {
  id: CATALOG_ID,
  components: Object.fromEntries(Object.entries({ ...basicRendererCatalog.components, Stat, Chart, Progress, Board, Page, Section, ...KIT, ...DRAW, ...CAP_RENDERERS, RichText, Sketch }).map(([k, r]) => [k, withMotion(r)])),
};
