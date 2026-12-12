import { Image } from "expo-image";
import { router, Stack } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import MD, { MarkdownIt } from "react-native-markdown-display";
import { theme } from "../../renderer/theme";
import { lh, track } from "../strings";
import { Empty, Field, Muted, page as pageStyle, Row } from "../../renderer/ui";
import type { DocPage } from "./content.gen";
import { docHref, resolveLink, searchDocs } from "./links";
import { w } from "../strings/localize";

const { color: c, size: ts, space: sp, fontFamily: f } = theme;
type Content = typeof import("./content.gen");
// The pages and screenshots are one chunk of their own, fetched the first time Help opens (and cached with the rest for offline use).
let loading: Promise<Content> | undefined;
const load = () => (loading ??= import("./content.gen"));

const WIDE = 1100; // the shell's own sidebar starts at 900; the docs list needs room beside it
const mdit = MarkdownIt({ linkify: false, typographer: true });
const mono = { fontFamily: "monospace", fontSize: ts.sm };
const mdStyle = (() => {
  const body = { color: c.text, fontFamily: f, fontSize: ts.md, lineHeight: lh(Math.round(ts.md * 1.5)) };
  return {
    body,
    heading1: { ...body, fontSize: ts.xl + 4, fontWeight: "700" as const, marginBottom: sp(2) },
    heading2: { ...body, fontSize: ts.xl, fontWeight: "700" as const, marginTop: sp(5), marginBottom: sp(1) },
    heading3: { ...body, fontSize: ts.lg, fontWeight: "700" as const, marginTop: sp(3) },
    link: { color: c.accent, textDecorationLine: "underline" as const },
    code_inline: { ...mono, backgroundColor: c.raised, color: c.text, paddingHorizontal: 4, borderRadius: theme.round.sm },
    fence: { ...mono, backgroundColor: c.raised, color: c.text, borderWidth: 0, borderRadius: theme.round.sm, padding: sp(3) },
    code_block: { ...mono, backgroundColor: c.raised, color: c.text, borderWidth: 0, borderRadius: theme.round.sm, padding: sp(3) },
    blockquote: { backgroundColor: c.raised, borderLeftColor: c.accent, borderLeftWidth: 3, paddingHorizontal: sp(3) },
    hr: { backgroundColor: c.border, marginVertical: sp(4) },
    table: { borderWidth: 1, borderColor: c.border, borderRadius: theme.round.sm, marginVertical: sp(2) },
    thead: { backgroundColor: c.raised },
    th: { padding: sp(2), minWidth: 120, flex: 1 },
    tr: { borderBottomWidth: 1, borderColor: c.border, flexDirection: "row" as const },
    td: { padding: sp(2), minWidth: 120, flex: 1 },
    bullet_list_icon: { color: c.muted },
    ordered_list_icon: { color: c.muted },
  };
})();

/** One page's markdown: links to other pages stay in the app, web links open the browser, screenshots come from the bundle. */
function Body({ doc, images }: { doc: DocPage; images: Content["IMAGES"] }) {
  const rules = {
    image: (n: { key: string; attributes: { src: string; alt?: string } }) => {
      const img = images[n.attributes.src];
      return img ? <Image key={n.key} source={img.src} accessibilityLabel={n.attributes.alt} contentFit="contain" style={{ width: "100%", maxWidth: img.w, aspectRatio: img.w / img.h, marginVertical: sp(2), borderRadius: theme.round.sm, borderWidth: 1, borderColor: c.border }} /> : null;
    },
    // wide tables scroll sideways on a phone instead of squeezing every column
    table: (n: { key: string }, children: ReactNode, _p: unknown, st: Record<string, object>) => (
      <ScrollView key={n.key} horizontal contentContainerStyle={{ minWidth: "100%" }} showsHorizontalScrollIndicator>
        <View style={[st.table, { flex: 1 }]}>{children}</View>
      </ScrollView>
    ),
  };
  const onLink = (href: string) => {
    const to = resolveLink(doc.slug, href);
    if (to && "route" in to) router.push(to.route as never);
    else if (to) void Linking.openURL(to.url);
    return false;
  };
  return <MD markdownit={mdit} rules={rules as never} onLinkPress={onLink} style={mdStyle}>{doc.body}</MD>;
}

/** The list of every page, guide first, with the current one marked. */
function Contents({ pages, here, onPick }: { pages: DocPage[]; here?: string; onPick: (p: DocPage) => void }) {
  return (
    <View style={{ gap: sp(1) }}>
      {(["guide", "reference"] as const).map((s) => (
        <View key={s} style={{ gap: sp(1) }}>
          <Text accessibilityRole="header" style={{ color: c.muted, fontSize: ts.sm, fontWeight: "700", letterSpacing: track(0.5), textTransform: "uppercase", marginTop: sp(3) }}>{s === "guide" ? "Guide" : "Reference"}</Text>
          {pages.filter((p) => p.section === s).map((p) => <Row key={p.slug} on={p.slug === here} title={p.title} onPress={() => onPick(p)} accessibilityLabel={p.title} />)}
        </View>
      ))}
    </View>
  );
}

/** Search box and results; blank shows `children`. */
function Search({ pages, q, setQ, children }: { pages: DocPage[]; q: string; setQ: (q: string) => void; children: ReactNode }) {
  const hits = useMemo(() => searchDocs(pages, q), [pages, q]);
  return (
    <>
      <Field value={q} onChangeText={setQ} placeholder={w("Search help")} accessibilityLabel={w("Search help")} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
      {!q.trim() ? children : hits.length === 0 ? <Empty icon="search-off" title={`Nothing about “${q}”`} /> : (
        <View style={{ gap: sp(2) }}>
          {hits.map((h) => <Row key={h.page.slug} title={h.page.title} sub={h.snippet} onPress={() => (setQ(""), router.push(docHref(h.page.slug) as never))} accessibilityLabel={h.page.title} />)}
        </View>
      )}
    </>
  );
}

/** Help: the user guide and the generated reference, rendered from docs/ (bundled, so it works offline and in the Mac app). `slug` "" is the contents page. */
export function Docs({ slug }: { slug: string }) {
  const [content, setContent] = useState<Content | null>(null), [failed, setFailed] = useState(false), [q, setQ] = useState("");
  const wide = useWindowDimensions().width >= WIDE;
  useEffect(() => void load().then(setContent, () => setFailed(true)), []);
  if (failed) return <Empty icon="cloud-off" title={w("Help couldn't load")} note={w("Open it again when you're online once; after that it works offline.")} />;
  if (!content) return <View style={{ flex: 1, backgroundColor: c.bg }}><Stack.Screen options={{ title: w("Help") }} /></View>;
  const { PAGES, IMAGES } = content, key = slug || "index";
  const doc = PAGES.find((p) => p.slug === key), i = doc ? PAGES.indexOf(doc) : -1;
  const go = (p: DocPage) => router.push(docHref(p.slug) as never);
  const nav = (p: DocPage | undefined, label: string) => (p ? <Pressable onPress={() => go(p)} accessibilityRole="link" accessibilityLabel={`${label}: ${p.title}`} style={{ flex: 1, padding: sp(3), borderWidth: 1, borderColor: c.border, borderRadius: theme.round.md }}><Muted>{label}</Muted><Text style={{ color: c.accent, fontSize: ts.md, fontWeight: "600" }}>{p.title}</Text></Pressable> : <View style={{ flex: 1 }} />);
  const main = !doc ? <Empty icon="help-outline" title={w("No such help page")} note={key} /> : (
    <View style={{ gap: sp(3) }}>
      <Body doc={doc} images={IMAGES} />
      {key === "index" && !wide && <Contents pages={PAGES} onPick={go} />}
      <View style={{ flexDirection: "row", gap: sp(3), marginTop: sp(4) }}>{nav(PAGES[i - 1], "Previous")}{nav(PAGES[i + 1], "Next")}</View>
    </View>
  );
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: doc && key !== "index" ? doc.title : "Help" }} />
      {wide && (
        <ScrollView style={{ width: 260, flexGrow: 0, borderRightWidth: 1, borderColor: c.border }} contentContainerStyle={{ padding: sp(3), paddingBottom: sp(10) }}>
          <Contents pages={PAGES} here={key} onPick={go} />
        </ScrollView>
      )}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[pageStyle, { paddingBottom: sp(20) }]} keyboardShouldPersistTaps="handled">
        <Search pages={PAGES} q={q} setQ={setQ}>{main}</Search>
      </ScrollView>
    </View>
  );
}
