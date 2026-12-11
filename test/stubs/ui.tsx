// Tests render apps without the native UI libraries: every kit library becomes a plain View that keeps its children.
import { createElement, type ReactNode } from "react";
import { Text, View } from "react-native";
// Charts show their labels and markdown shows its plain text, so tests can still find both.
const C = (p: { children?: ReactNode; data?: { label?: string }[] }) =>
  createElement(View, null, typeof p.children === "string" ? createElement(Text, null, p.children.replace(/^#+\s+|\*\*|__|`/gm, "")) : p.children,
    ...(Array.isArray(p.data) ? p.data.filter((d) => d?.label).map((d, i) => createElement(Text, { key: i }, d.label)) : []));
const player = () => ({});
export default C;
export const MarkdownIt = () => ({});
export { C as Image };
export { C as Path };
export { C as BlurView, C as LinearGradient, C as VideoView, C as Calendar, C as WebView, C as PieChart, C as LineChart, C as BarChart, C as RadarChart, C as PopulationPyramid, player as useVideoPlayer };
export { C as MaterialCommunityIcons, C as MaterialIcons, C as Ionicons, C as FontAwesome, C as FontAwesome5, C as FontAwesome6, C as Feather, C as AntDesign, C as Entypo, C as EvilIcons, C as Fontisto, C as Foundation, C as Octicons, C as SimpleLineIcons, C as Zocial };
// SvgXml shows its markup as text, so tests can read what would be drawn.
export const SvgXml = ({ xml }: { xml: string }) => createElement(Text, { testID: "svg" }, xml);
