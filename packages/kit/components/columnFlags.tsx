// Flags on a Column that change only its style (core untouched).
import { View, type ViewStyle } from "react-native";
import { theme } from "@utopia/theme/theme";
import { defineLayout } from "../registry";

const flag = (name: string, style: () => ViewStyle) => defineLayout({
  name,
  kind: "Column",
  match: (node) => node.def(node.componentId)?.[name] === true,
  render: ({ node, ids }) => (
    <View style={[style(), node.style]} {...node.a11y}>
      {ids.map((id) => node.child(id))}
    </View>
  ),
});

/** `"tile": true`, in a fixed-width Button: pulls it back over the Button's padding, so the tile's left edge is the shelf's. */
flag("tile", () => ({ marginLeft: -theme.space(4), alignSelf: "flex-start", flexShrink: 0, gap: theme.space(3) }));
/** `"fill": true`: it takes the height its host gives it (a grid cell), so cards side by side are even. */
flag("fill", () => ({ flexGrow: 1 }));
