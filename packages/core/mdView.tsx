import MD, { MarkdownIt } from "react-native-markdown-display";
import { Image } from "expo-image";
import type { TextStyle } from "react-native";
import { FONTS, theme } from "@utopia/theme/theme";
import { track } from "./host";
import { openLink, tall, useLoadable } from "./kit";

const c = theme.color;
// Split from kit.tsx so markdown-it loads when the first Markdown shows, not at startup.
const mdit = MarkdownIt({ linkify: true, typographer: true }); // bare URLs become links
export const MdView = ({ text, b, onLink }: { text: string; b: TextStyle; onLink?: (url: string) => boolean }) => {
  const t = { color: c.text, ...b }, ok = useLoadable();
  const rules = { image: (n: { key: string; attributes: { src: string; alt?: string } }) => (ok(n.attributes.src) ? <Image key={n.key} source={{ uri: n.attributes.src }} contentFit="contain" accessibilityLabel={n.attributes.alt} style={{ width: "100%", height: 200 }} /> : null) };
  return <MD markdownit={mdit} rules={rules as never} onLinkPress={(u) => (onLink?.(u) ? false : openLink(u))} style={{ body: t, heading1: { ...t, fontSize: theme.font.title, ...tall(38), fontWeight: "700", letterSpacing: track(-0.4) }, heading2: { ...t, fontSize: theme.font.h2, ...tall(26), fontWeight: "700", letterSpacing: track(-0.2), marginTop: theme.space(4) }, heading3: { ...t, fontSize: theme.font.h3, ...tall(23), fontWeight: "700", marginTop: theme.space(2) }, link: { color: c.accent }, code_inline: { backgroundColor: c.raised, color: c.text, borderWidth: 0, padding: 0, paddingHorizontal: 0, paddingVertical: 0, borderRadius: 4, fontFamily: FONTS.mono } /* inline in the line: the library's default border and 10pt padding made each one a box over the lines around it */, fence: { backgroundColor: c.raised, color: c.text, borderWidth: 0 }, blockquote: { backgroundColor: c.raised, borderLeftColor: c.accent, borderLeftWidth: 3 }, hr: { backgroundColor: c.border } }}>{text}</MD>;
};
