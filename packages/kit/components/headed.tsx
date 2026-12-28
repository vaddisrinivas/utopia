// Markdown headings with a line as tall as their letters: the core's markdown view gives a heading the body text's line height.
import type { ReactNode } from "react";
import { View, type TextStyle } from "react-native";
import { lh } from "@utopia/core/host";
import { md } from "@utopia/core/kit";
import { theme } from "@utopia/theme/theme";

/** The line for letters of this size, in the body text's proportion. */
export const lineFor = (size: number) => Math.round((lh(22) * size) / theme.font.body);
/** The line height for the heading a block of markdown starts with, or undefined. */
export const headingLine = (block: string): number | undefined => {
  const n = /^ {0,3}(#{1,3})\s/.exec(block)?.[1].length;
  return n ? lineFor([theme.font.title, theme.font.h2, theme.font.h3][n - 1]) : undefined;
};

/** Each heading line on its own, the text between as one block; a `#` inside a code fence is not a heading. */
export const mdBlocks = (text: string): string[] => {
  const out: string[] = [];
  let fence = false, open = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const head = !fence && headingLine(line) !== undefined;
    if (head || !open) out.push(line);
    else out[out.length - 1] += `\n${line}`;
    open = !head;
  }
  return out;
};

export const headed = (text: string, base?: TextStyle, onLink?: (url: string) => boolean): ReactNode => {
  const blocks = mdBlocks(text);
  if (!blocks.some((b) => headingLine(b) !== undefined)) return md(text, base, onLink);
  const of = (b: string) => { const lineHeight = headingLine(b); return md(b, lineHeight ? { color: theme.color.text, fontSize: theme.size.lg, ...base, lineHeight } : base, onLink); };
  return blocks.length === 1 ? of(blocks[0]) : <View>{blocks.map((b, i) => <View key={i}>{of(b)}</View>)}</View>;
};
