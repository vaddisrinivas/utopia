// `"fill": true` on a Column: it takes the height its host gives it (a grid cell), so cards side by side are even (core untouched).
import { View } from "react-native";
import { defineLayout } from "../registry";

defineLayout({
  name: "fill",
  kind: "Column",
  match: (node) => node.def(node.componentId)?.fill === true,
  render: ({ node, ids }) => (
    <View style={[{ flexGrow: 1 }, node.style]} {...node.a11y}>
      {ids.map((id) => node.child(id))}
    </View>
  ),
});
