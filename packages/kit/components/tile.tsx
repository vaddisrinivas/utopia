// `"tile": true` on a Column in a fixed-width Button: pulls it back over the Button's padding, so the tile's left edge is the shelf's (core untouched).
import { View } from "react-native";
import { theme } from "../../../src/renderer/theme";
import { defineLayout } from "../registry";

defineLayout({
  name: "tile",
  kind: "Column",
  match: (node) => node.def(node.componentId)?.tile === true,
  render: ({ node, ids }) => (
    <View style={[{ marginLeft: -theme.space(4), alignSelf: "flex-start", flexShrink: 0, gap: theme.space(3) }, node.style]} {...node.a11y}>
      {ids.map((id) => node.child(id))}
    </View>
  ),
});
