// Notion rich_text drawn as Text (ADR 0073): annotations, colour, links, mentions, equations. Shared by the blocks, the views and the editor.
import { Text } from "react-native";
import { tapOut } from "@utopia/util/openOut";
import { plain } from "@utopia/blocks/notionView";
import type { RichText as Rt } from "@utopia/blocks/notion";
import { Tex } from "./math";
import { theme } from "@utopia/theme/theme";
import { authorise } from "@utopia/runtime/perms";

const c = theme.paper;
export const mono = "ui-monospace, Menlo, monospace";
/** Notion's colour names on the look's own colours (Paper's palette, or whichever look is on): status colours for red, green and amber, the chart series for the rest. */
export const HUES: Record<string, string> = { gray: c.muted, red: c.danger, green: c.good, orange: c.warn, yellow: c.warn, blue: c.series[0], purple: c.series[1], pink: c.series[2], brown: c.series[3] };
export const hue = (n: unknown): { color?: string; bg?: string } => { const m = /^([a-z]+?)(_background)?$/.exec(String(n ?? "default")), h = m && HUES[m[1]]; return h ? (m![2] ? { bg: h + "33" } : { color: h }) : {}; };

/** Notion rich_text, verbatim: bold, italic, strikethrough, underline, code, colour, links and mentions. */
export const Runs = ({ rt, base, onMention }: { rt: Rt | undefined; base?: object; onMention?: (pageId: string) => void }) => (
  <Text style={{ color: c.text, fontFamily: theme.paperFont, fontSize: theme.size.md, ...base }}>
    {(rt ?? []).map((r, i) => {
      const a = r.annotations, h = hue(a?.color), url = r.href ?? (r.type === "text" ? r.text.link?.url : undefined), text = plain([r]);
      const style = { ...(a?.bold && { fontWeight: "700" as const }), ...(a?.italic && { fontStyle: "italic" as const }), ...((a?.strikethrough || a?.underline || url) && { textDecorationLine: (a?.strikethrough && (a?.underline || url) ? "underline line-through" : a?.strikethrough ? "line-through" : "underline") as "underline" }),
        ...(a?.code && { fontFamily: mono, backgroundColor: c.raised }), ...(r.type === "equation" && { fontFamily: mono }), ...(h.color && { color: h.color }), ...(h.bg && { backgroundColor: h.bg }), ...(url && { color: c.accent }) };
      if (r.type === "mention") { const id = (r.mention.page as { id?: string } | undefined)?.id; return <Text key={i} role="link" style={{ ...style, color: c.accent, textDecorationLine: "underline" }} onPress={id && onMention ? () => onMention(id) : undefined}>{text}</Text>; }
      if (r.type === "equation") return <Tex key={i} expression={text} />;
      return url ? <Text key={i} role="link" style={style} onPress={() => void (authorise("", "link", url) ?? tapOut(url))}>{text}</Text> : <Text key={i} style={style}>{text}</Text>;
    })}
  </Text>
);
