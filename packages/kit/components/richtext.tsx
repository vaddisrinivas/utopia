// RichText and Sketch: the writing blocks any app can use (notes, journal, book notes). The text is Markdown and a sketch is plain text
// (packages/blocks/richtext.ts), so both sync, search, export and diff like every other field. Nothing here is notes-only.
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View, type GestureResponderEvent } from "react-native";
import Svg, { Path } from "react-native-svg";
import { format, NOTE_SCHEME, onNewline, parseSketch, segments, SKETCH_H, SKETCH_W, sketchText, strokePath, toggleTask, withLinks, type Format, type Sel, type Stroke } from "@utopia/blocks/richtext";
import { glyph, md } from "@utopia/core/kit";
import type { ComponentRenderer, NodeApi } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { track, w as tw } from "@utopia/core/host";

const c = theme.color;
const label = (t: string) => (t ? <Text style={{ color: c.muted, fontSize: theme.font.caption, fontWeight: "600", textTransform: "uppercase", letterSpacing: track(0.6) }}>{t}</Text> : null);
const tools = (): [Format, string, string][] => [
  ["bold", "B", tw("Bold")], ["italic", "I", tw("Italic")], ["strike", "S", tw("Strikethrough")], ["h1", "H1", tw("Title")], ["h2", "H2", tw("Heading")], ["h3", "H3", tw("Subheading")],
  ["check", "☑", tw("Checklist")], ["bullet", "•", tw("Bulleted list")], ["number", "1.", tw("Numbered list")], ["quote", "❝", tw("Quote")], ["code", "</>", tw("Code")], ["link", "🔗", tw("Link")], ["wiki", "[[ ]]", tw("Link to a note")],
];
/** `compact: true` (a form's writing field): only the marks a journal entry needs, one heading size. */
const COMPACT: Format[] = ["bold", "italic", "strike", "h2", "bullet", "number", "quote", "code"];
/** Toolbar marks that are drawn as icons of the one set (ADR 0053), never as platform emoji. */
const TOOL_ICONS: Record<string, string> = { "☑": "checkbox-marked-outline", "•": "format-list-bulleted", "❝": "format-quote-close", "🔗": "link-variant", "📷": "camera-outline", "↶": "undo", "</>": "code-tags" };
const LEAD_MARK = /^(?:\p{Extended_Pictographic}\uFE0F?)\s*/u;
const Tool = ({ text: raw, name, onPress, on, off }: { text: string; name: string; onPress: () => void; on?: boolean; off?: boolean }) => {
  const mark = LEAD_MARK.test(raw) ? (raw.startsWith("✏") ? "pencil-outline" : "eye-outline") : TOOL_ICONS[raw], text = LEAD_MARK.test(raw) ? raw.replace(LEAD_MARK, "") : mark ? "" : raw, ink = on ? c.accentText : c.text; // a translated "✏️ Edit" keeps its words, not its emoji
  return (
  <Pressable role="button" aria-label={name} accessibilityLabel={name} disabled={off} aria-disabled={off} onPress={onPress} hitSlop={4}
    style={{ minWidth: theme.minTarget, height: theme.minTarget, paddingHorizontal: 8, borderRadius: theme.round.sm, alignItems: "center", justifyContent: "center", backgroundColor: on ? c.accent : c.raised, opacity: off ? 0.4 : 1 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {mark ? glyph(mark, 18, ink) : null}
      {text ? <Text style={{ color: ink, fontWeight: text === "B" ? "800" : "600", fontStyle: text === "I" ? "italic" : "normal", textDecorationLine: text === "S" ? "line-through" : "none" }}>{text}</Text> : null}
    </View>
  </Pressable>
  );
};

/** A tapped link in rendered text: a [[note]] writes its title to `link` and runs `linkAction`; true when handled, so web links still open as usual. */
export const noteLink = (node: Pick<NodeApi, "write" | "dispatch">, def: { link?: unknown; linkAction?: unknown }, url: string) => {
  if (!url.startsWith(NOTE_SCHEME)) return false;
  if (def.link !== undefined) node.write(def.link, decodeURIComponent(url.slice(NOTE_SCHEME.length)));
  if (def.linkAction) node.dispatch(def.linkAction);
  return true;
};

/** The text as it reads: Markdown, [[links]] tappable, each checklist line a box you tick in place. */
const Reading = ({ def, node, text }: { def: Record<string, unknown>; node: NodeApi; text: string }) => {
  const tick = (line: number) => { node.write(def.value, toggleTask(text, line)); if (def.changeAction) node.dispatch(def.changeAction); };
  const onLink = (u: string) => noteLink(node, def, u);
  if (!text.trim()) return <Text style={{ color: c.muted }}>{node.string(def.placeholder) || tw("Nothing here yet")}</Text>;
  return (
    <View style={{ gap: 4 }}>
      {segments(text).map((s, i) => s.kind === "md" ? (s.text.trim() ? <View key={i}>{md(withLinks(s.text), undefined, onLink)}</View> : null) : (
        <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingLeft: s.depth * 20, paddingVertical: 2 }}>
          <Pressable role="checkbox" aria-checked={s.done} accessibilityLabel={s.text || tw("Checklist item")} accessibilityState={{ checked: s.done }} onPress={() => tick(s.line)} hitSlop={8}
            style={{ width: 22, height: 22, marginTop: 1, borderRadius: 6, borderWidth: 2, borderColor: s.done ? c.accent : c.muted, backgroundColor: s.done ? c.accent : "transparent", alignItems: "center", justifyContent: "center" }}>
            {s.done ? glyph("check", 16, c.accentText) : null}
          </Pressable>
          <View style={{ flex: 1, opacity: s.done ? 0.55 : 1 }}>{md(withLinks(s.done ? `~~${s.text}~~` : s.text || " "), undefined, onLink)}</View>
        </View>
      ))}
    </View>
  );
};

/**
 * RichText: a Markdown field with a formatting toolbar (bold, italic, strike, headings, checklist, bullets, numbers, quote, code, link, [[note link]]).
 * Lists carry on when you press Return. `mode: "view"` shows it read-only with tappable boxes and [[links]]; the editor has a Preview switch too.
 * Props: value (bound Markdown), label, placeholder, mode, link (bound: the tapped [[title]]), linkAction, changeAction (after a box is ticked), imageAction (adds a camera button).
 */
export const RichText: ComponentRenderer = ({ def, node }) => {
  const text = node.string(def.value), [sel, setSel] = useState<Sel>({ start: text.length, end: text.length });
  const [preview, setPreview] = useState(false), [forced, setForced] = useState<Sel | null>(null); // a selection the toolbar sets, until the next one the user makes
  if (node.string(def.mode) === "view") return <View style={[{ gap: 6 }, node.style]} {...node.a11y}>{label(node.string(def.label))}<Reading def={def} node={node} text={text} /></View>;
  const put = (r: { text: string; sel: Sel }) => { setForced(r.sel); setSel(r.sel); node.write(def.value, r.text); };
  const apply = (k: Format) => put(format(text, sel, k));
  const change = (t: string) => {
    const caret = t.length - (text.length - sel.end), cont = onNewline(text, t, caret); // the caret after a one-key edit
    if (cont) put(cont); else node.write(def.value, t);
  };
  return (
    <View style={[{ gap: 6 }, node.style]} {...node.a11y}>
      {label(node.string(def.label))}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 6 }}>
        {preview ? null : tools().filter(([k]) => def.compact !== true || COMPACT.includes(k)).map(([k, t, n]) => <Tool key={k} text={t} name={n} onPress={() => apply(k)} />)}
        {!preview && def.imageAction ? <Tool text="📷" name="Add a photo" onPress={() => node.dispatch(def.imageAction)} /> : null}
        <Tool text={preview ? tw("✏️ Edit") : tw("👁 Preview")} name={preview ? "Edit the text" : "Preview"} on={preview} onPress={() => setPreview(!preview)} />
      </ScrollView>
      {preview ? <View style={{ minHeight: 140, padding: 12, borderRadius: theme.radius - 4, backgroundColor: c.raised }}><Reading def={def} node={node} text={text} /></View> : (
        <TextInput value={text} multiline placeholder={node.string(def.placeholder)} placeholderTextColor={c.muted} aria-label={node.string(def.label) || tw("Text")}
          selection={forced ?? undefined}
          onSelectionChange={(e) => { setForced(null); setSel(e.nativeEvent.selection); }}
          onChangeText={change} textAlignVertical="top"
          style={{ minHeight: 180, color: c.text, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius - 4, padding: 12, fontSize: theme.font.body, lineHeight: 22 }} />
      )}
    </View>
  );
};

// Strokes keep a colour's name, so a sketch follows the theme: ink is the text colour (black on light, white on dark), the rest the palette's.
const inks = (): Record<string, [string, string]> => ({ ink: [tw("Ink"), c.text], red: [tw("Red"), c.danger], blue: [tw("Blue"), c.series[0]], green: [tw("Green"), c.series[2]], mark: [tw("Highlighter"), c.series[3]] });
const ink = (col: string) => inks()[col]?.[1] ?? col; // an old "#hex" stroke draws as it was
/** Sketch: draw with a finger, pen or mouse. Kept as text in `value` (one stroke per line), with colours, undo and clear. `readOnly` just shows it. */
export const Sketch: ComponentRenderer = ({ def, node }) => {
  const strokes = parseSketch(node.resolve(def.value)), ro = node.bool(def.readOnly);
  const [w, setW] = useState(0), [col, setCol] = useState("ink"), [live, setLive] = useState<Stroke | null>(null);
  const scale = w ? SKETCH_W / w : 1;
  const at = (e: { nativeEvent: { locationX: number; locationY: number } }): [number, number] => [Math.max(0, Math.min(SKETCH_W, e.nativeEvent.locationX * scale)), Math.max(0, Math.min(SKETCH_H, e.nativeEvent.locationY * scale))];
  const draw = { // the responder system: a finger, pen or mouse; the page doesn't scroll while you draw
    onStartShouldSetResponder: () => true, onMoveShouldSetResponder: () => true, onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => setLive({ color: col, points: [at(e)] }),
    onResponderMove: (e: GestureResponderEvent) => { const p = at(e); setLive((s) => { const q = s?.points.at(-1); return !s || !q ? s : Math.hypot(p[0] - q[0], p[1] - q[1]) < 3 ? s : { ...s, points: [...s.points, p] }; }); },
    onResponderRelease: () => { if (live) node.write(def.value, sketchText([...strokes, live])); setLive(null); },
  };
  if (ro && !strokes.length) return null; // nothing drawn: a reading view shows no empty box
  const shown = live ? [...strokes, live] : strokes, h = w * (SKETCH_H / SKETCH_W);
  return (
    <View style={[{ gap: 6 }, node.style]} {...node.a11y}>
      {label(node.string(def.label))}
      <View onLayout={(e) => e.nativeEvent.layout.width > 0 && setW(e.nativeEvent.layout.width)} {...(ro ? {} : draw)}
        accessibilityLabel={`Drawing, ${strokes.length} ${strokes.length === 1 ? "stroke" : "strokes"}`}
        style={{ height: h || 200, borderRadius: theme.radius - 4, backgroundColor: c.raised, borderWidth: ro ? 0 : 1, borderColor: c.border, overflow: "hidden", ...(ro ? {} : { cursor: "crosshair", touchAction: "none", userSelect: "none" }) } as object}>
        {w ? <Svg width={w} height={h} viewBox={`0 0 ${SKETCH_W} ${SKETCH_H}`} pointerEvents="none">
          {shown.map((s, i) => <Path key={i} d={strokePath(s)} stroke={ink(s.color)} strokeWidth={s.color === "mark" ? 18 : 6} strokeOpacity={s.color === "mark" ? 0.45 : 1} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
        </Svg> : null}
      </View>
      {ro ? null : (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {Object.entries(inks()).map(([k, [name]]) => <Pressable key={k} role="radio" aria-checked={col === k} accessibilityLabel={name} onPress={() => setCol(k)}
            style={{ width: theme.minTarget, height: theme.minTarget, alignItems: "center", justifyContent: "center" }}><View style={{ width: 28, height: 28, borderRadius: theme.round.md, backgroundColor: ink(k), borderWidth: 3, borderColor: col === k ? c.accent : c.border }} /></Pressable>)}
          <View style={{ flex: 1 }} />
          <Tool text="↶" name="Undo" off={!strokes.length} onPress={() => strokes.length && node.write(def.value, sketchText(strokes.slice(0, -1)))} />
          <Tool text={tw("Clear")} name="Clear the drawing" onPress={() => node.write(def.value, "")} />
        </View>
      )}
    </View>
  );
};
