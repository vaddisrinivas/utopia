// The widget gallery grid (ADR 0083): fixed-size widget frames wrapped in one row, the same gap across and down, the last row centred.
// A Row's `columns` splits the width into equal cells, so the gap across grows with the cell; wrapping at a fixed gap keeps both gaps equal at any width.
import { View } from "react-native";
import type { NodeApi } from "../../../src/renderer/Surface";
import { theme } from "../../../src/renderer/theme";
import { defineLayout } from "../registry";

defineLayout({
  name: "WidgetGrid",
  kind: "Row",
  match: (node: NodeApi) => node.surfaceId === "home" && node.componentId === "gal",
  render: ({ node }: { node: NodeApi; ids: unknown[] }) => ( // the tiles are a template (no child ids): ask the node for the rendered rows
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: theme.space(4) }}>{node.children(node.def(node.componentId)?.children)}</View>
  ),
});
