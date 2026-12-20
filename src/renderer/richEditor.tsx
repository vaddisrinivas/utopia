// `RichEditor` (ADR 0079, 0092): the block editor every document app shares. It is BlockNote in one inlined page (packages/editor), an iframe on web and a WebView on iOS and Android, talking JSON over postMessage
// (packages/editor/protocol.ts), so it behaves the same everywhere (`/` blocks, markdown shortcuts, nesting, drag, undo, `@` page links, Indic IME, RTL). The data stays Notion's block JSON: `blocks` binds to the array.
// `pages` lists {id, title} for `@`; `onOpenPage` runs with `id` when a link is tapped; `readOnly` reads only.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { isWeb } from "../../packages/device/platform";
import type { Block } from "../../packages/blocks/notion";
import { EditorToApp } from "../../packages/editor/contract";
import { V, type AppToEditor, type PageRef } from "../../packages/editor/protocol";
import type { ComponentRenderer } from "./Surface";
import { theme } from "./theme";

const c = theme.color, EMPTY: Block[] = [], WEB = isWeb();
const palette = () => `:root{--bg:${c.bg};--text:${c.text};--muted:${c.muted};--border:${c.border};--raised:${c.raised};--accent:${c.accent};--pop:${c.solidSurface};--font:${theme.fontFamily}}:root{color-scheme:${theme.mode}}html,body{background:transparent}`; // the page behind it shows through

/** One editor on `value` (blocks); `onChange` gets the new blocks. `onEdge` hears the caret leave the start or end (a page in chunks moves focus); `focus` is filled with a function that puts the caret at "start" or "end". */
export function BlockEditor({ value: val, onChange, pages, readOnly, onOpen, onEdge, onHeight, focus, label }: { value: Block[]; onChange: (b: Block[]) => void; pages: PageRef[]; readOnly: boolean; onOpen?: (id: string) => void; onEdge?: (dir: "prev" | "next") => void; onHeight?: (px: number) => void; focus?: { current: ((at: "start" | "end") => void) | null }; label?: string }) {
  const mine = useRef(val), ready = useRef(false), web = useRef<WebView>(null), [html, setHtml] = useState<string>(); // on web the WebView is an iframe (metro maps it to webview.web.tsx), the same page and messages as native
  const cb = useRef({ onChange, onOpen, onEdge, onHeight }), now = useRef({ val, pages, readOnly });
  useLayoutEffect(() => { cb.current = { onChange, onOpen, onEdge, onHeight }; now.current = { val, pages, readOnly }; });
  const post = (m: AppToEditor) => { if (ready.current || m.t === "hello") web.current?.injectJavaScript(`window.dispatchEvent(new MessageEvent("message",{data:${JSON.stringify(m)}}));true`); };
  const hear = (raw: unknown) => { // a message that is not one of the page's shapes is ignored
    const m = EditorToApp.safeParse(typeof raw === "string" ? JSON.parse(raw) : raw); if (!m.success) return;
    const d = m.data, k = cb.current;
    if (d.t === "ready") { ready.current = true; post({ v: V, t: "init", blocks: now.current.val, editable: !now.current.readOnly, dark: theme.mode === "dark", css: palette(), pages: now.current.pages }); }
    else if (d.t === "change") { if (JSON.stringify(d.blocks) !== JSON.stringify(mine.current)) { mine.current = d.blocks as unknown as Block[]; k.onChange(mine.current); } }
    else if (d.t === "open") k.onOpen?.(d.id); else if (d.t === "edge") k.onEdge?.(d.dir); else k.onHeight?.(d.px);
  };
  useEffect(() => { if (!WEB) void import("../../packages/editor/html.gen").then((m) => setHtml(m.editorHtml)); }, []);
  useEffect(() => { if (val !== mine.current) { const same = JSON.stringify(val) === JSON.stringify(mine.current); mine.current = val; if (!same) post({ v: V, t: "set", blocks: val }); } }, [val]); // eslint-disable-line react-hooks/exhaustive-deps -- another device or the app wrote: the editor shows that
  useEffect(() => post({ v: V, t: "css", css: palette(), dark: theme.mode === "dark" }), [c.bg, c.text, c.accent]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => post({ v: V, t: "editable", value: !readOnly }), [readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = pages.map((p) => `${p.id}${p.title}`).join("|");
  useEffect(() => post({ v: V, t: "pages", pages }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(focus, () => (at: "start" | "end") => post({ v: V, t: "focus", at }));
  return <View aria-label={label} style={{ flex: 1 }}>{!WEB && html === undefined ? null : <WebView ref={web as never} originWhitelist={["*"]} source={WEB ? { uri: "/editor/index.html" } : { html: html! }} onLoad={() => post({ v: V, t: "hello" })} onMessage={(e: WebViewMessageEvent) => hear(e.nativeEvent.data)} hideKeyboardAccessoryView keyboardDisplayRequiresUserAction={false} style={{ backgroundColor: "transparent" }} />}</View>;
}

export const RichEditor: ComponentRenderer = ({ def, node }) => (
  <View style={[{ flex: 1 }, node.style]} {...node.a11y}>
    <BlockEditor value={(node.resolve(def.blocks) as Block[] | undefined) ?? EMPTY} onChange={(b) => node.write(def.blocks, b)} pages={((node.resolve(def.pages) as { id: string; title?: string }[] | undefined) ?? []).map((p) => ({ id: p.id, title: p.title ?? "" }))} readOnly={def.readOnly !== undefined && node.bool(def.readOnly)}
      label={def.label ? node.string(def.label) : undefined} onOpen={def.onOpenPage ? (id) => node.dispatch(def.onOpenPage, { path: { "@path": "/__page" }, index: 0, id } as never) : undefined} />
  </View>
);
