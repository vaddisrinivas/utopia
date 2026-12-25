// `RichEditor` (ADR 0079, 0092): the block editor every document app shares. It is BlockNote in one inlined page (packages/editor), an iframe on web and a WebView on iOS and Android, talking JSON over postMessage
// (packages/editor/protocol.ts), so it behaves the same everywhere (`/` blocks, markdown shortcuts, nesting, drag, undo, `@` page links, Indic IME, RTL). The data stays Notion's block JSON: `blocks` binds to the array.
// `pages` lists {id, title} for `@`; `onOpenPage` runs with `id` when a link is tapped; `readOnly` reads only.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { isWeb } from "@utopia/util/platform";
import type { Block } from "@utopia/blocks/notion";
import { menuBlocks } from "@utopia/blocks/editor";
import { w as tw } from "@utopia/core/host";
import { EditorToApp } from "@utopia/editor/contract";
import { V, type AppToEditor, type PageRef } from "@utopia/editor/protocol";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { canon } from "@utopia/util/json";
import { caret, dropTyped, keepTyped, typedFor, typedFrom, unsaved, withTyped } from "@utopia/util/typed";
import { editorHtml } from "./editorHtml";

const c = theme.color, EMPTY: Block[] = [], WEB = isWeb(), REST = 500, LONGEST = 4000;
const palette = () => `:root{--bg:${c.bg};--text:${c.text};--muted:${c.muted};--border:${c.border};--raised:${c.raised};--accent:${c.accent};--pop:${c.solidSurface};--font:${theme.fontFamily}}:root{color-scheme:${theme.mode}}html,body{background:transparent}`; // the page behind it shows through

/** One editor on `value` (blocks); `onChange` gets the new blocks. `onEdge` hears the caret leave the start or end (a page in chunks moves focus); `focus` is filled with a function that puts the caret at "start" or "end". */
export function BlockEditor({ value: val, onChange, pages, readOnly, onOpen, onEdge, onHeight, focus, label, doc, onUndo }: { value: Block[]; onChange: (b: Block[]) => void; pages: PageRef[]; readOnly: boolean; onOpen?: (id: string) => void; onEdge?: (dir: "prev" | "next") => void; onHeight?: (px: number) => void; focus?: { current: ((at: "start" | "end") => void) | null }; label?: string; /** Given by a page that shows a database between its text (DocPage): the `/` menu then offers one, and this hears an undo the text has nothing for. */ onUndo?: () => void; /** The page's own id: each letter is kept at once (util/typed.ts) and the page is saved when the typing rests. Without it every change is saved. */ doc?: string }) {
  const mine = useRef(val), flushed = useRef(() => {}), sent = useRef<string[]>([]), ready = useRef(false), web = useRef<WebView>(null), [html, setHtml] = useState<string>(); // on web the WebView is an iframe (metro maps it to webview.web.tsx), the same page and messages as native
  const cb = useRef({ onChange, onOpen, onEdge, onHeight, onUndo }), now = useRef({ val, pages, readOnly });
  useLayoutEffect(() => { cb.current = { onChange, onOpen, onEdge, onHeight, onUndo }; now.current = { val, pages, readOnly }; });
  const post = (m: AppToEditor) => { if (ready.current || m.t === "hello") web.current?.injectJavaScript(`window.dispatchEvent(new MessageEvent("message",{data:${JSON.stringify(m)}}));true`); };
  const next = useRef<Block[] | null>(null), busy = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), since = useRef(0);
  const typed = (b: Block[]) => { // kept at once, saved when the typing rests: a save draws the whole app again, and letters waited behind it (up to 2 s on a busy phone), lost when the app was stopped
    next.current = b;
    if (AppState.currentState !== "active" || !(doc && keepTyped(doc, mine.current, b))) return void (busy.current && AppState.currentState === "active" || save());
    since.current ||= Date.now(); clearTimeout(rest.current);
    rest.current = setTimeout(save, Math.min(REST, Math.max(0, since.current + LONGEST - Date.now())));
  };
  useEffect(() => { // the app was stopped before the last letters were saved
    const left = doc && !now.current.readOnly ? typedFor(doc) : null, b = left && withTyped(now.current.val, left);
    if (b) cb.current.onChange(b);
    if (left) dropTyped();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as the page opens
  const save = () => { // a save rewrites the app's data (slow on a slow phone): what was typed meanwhile is saved once, as its newest text, so it never queues up behind the typing
    clearTimeout(busy.current); busy.current = undefined;
    const b = next.current, s = canon(b); next.current = null;
    clearTimeout(rest.current); rest.current = undefined; since.current = 0;
    if (!b || s === canon(mine.current)) return;
    mine.current = b; sent.current.push(s); cb.current.onChange(b); busy.current = setTimeout(save);
    if (doc) dropTyped();
  };
  useEffect(() => { const now = () => { save(); if (process.env.EXPO_OS !== "web" && ready.current && web.current) return new Promise<void>((ok) => { const late = setTimeout(ok, 1000); flushed.current = () => (clearTimeout(late), save(), ok()); /* comes back after every letter typed before this */ web.current!.injectJavaScript(`window.ReactNativeWebView.postMessage("flushed");true`); }); }, away = AppState.addEventListener("change", () => save()); unsaved.add(now); return () => (unsaved.delete(now), away.remove(), save(), void (caret.on = false)); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- Android stops timers once the app is out of sight
  const hear = (raw: unknown) => { // a message that is not one of the page's shapes is ignored
    const m = EditorToApp.safeParse(typeof raw === "string" ? JSON.parse(raw) : raw); if (!m.success) return;
    const d = m.data, k = cb.current;
    if (d.t === "ready") { ready.current = true; post({ v: V, t: "init", blocks: now.current.val, editable: !now.current.readOnly, dark: theme.mode === "dark", css: palette(), pages: now.current.pages, more: menuBlocks(tw, !!cb.current.onUndo) }); }
    else if (d.t === "split") { // the page already shows only what stands before the database
      const all = d.blocks as unknown as Block[]; clearTimeout(rest.current); rest.current = undefined; since.current = 0; next.current = null;
      mine.current = all.slice(0, all.findIndex((b) => b.type === "child_database")); sent.current = [canon(mine.current)]; k.onChange(all); if (doc) dropTyped();
    } else if (d.t === "undo") k.onUndo?.();
    else if (d.t === "change") typed(d.blocks as unknown as Block[]);
    else if (d.t === "caret") caret.on = d.on; else if (d.t === "open") k.onOpen?.(d.id); else if (d.t === "edge") k.onEdge?.(d.dir); else k.onHeight?.(d.px);
  };
  useEffect(() => { if (!WEB) void editorHtml().then(setHtml); }, []);
  useEffect(() => {
    const s = canon(val), same = s === canon(mine.current), late = same ? -1 : sent.current.indexOf(s);
    if (late >= 0) return void sent.current.splice(0, late); // our own change, drawn after more was typed (it stays listed: it can be drawn again): sent back it would undo the newer text, and the page stops reporting
    if (!same && next.current) { // typed text still waits: it is newer. What the other side did to other blocks stays
      const t = typedFrom(mine.current, next.current), have = new Set(val.map(canon)), both = t.was.every((b) => have.has(canon(b))) && withTyped(val, t);
      if (both) { mine.current = val; next.current = both; post({ v: V, t: "set", blocks: both }); }
      return save();
    }
    sent.current = [s]; mine.current = val;
    if (!same) post({ v: V, t: "set", blocks: val });
  }, [val]); // eslint-disable-line react-hooks/exhaustive-deps -- another device or the app wrote: the editor shows that. Compared by `canon`: a sync hands our own text back with its keys in another order, and writing that in moves the caret to the end
  useEffect(() => post({ v: V, t: "css", css: palette(), dark: theme.mode === "dark" }), [c.bg, c.text, c.accent]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => post({ v: V, t: "editable", value: !readOnly }), [readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = pages.map((p) => `${p.id}${p.title}`).join("|");
  useEffect(() => post({ v: V, t: "pages", pages }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(focus, () => (at: "start" | "end") => post({ v: V, t: "focus", at }));
  return <View aria-label={label} style={{ flex: 1 }}>{!WEB && html === undefined ? null : <WebView ref={web as never} originWhitelist={["*"]} source={WEB ? { uri: "/editor/index.html" } : { html: html! }} onLoad={() => post({ v: V, t: "hello" })} onMessage={(e: WebViewMessageEvent) => (process.env.EXPO_OS !== "web" && e.nativeEvent.data === "flushed" ? flushed.current() : hear(e.nativeEvent.data))} hideKeyboardAccessoryView keyboardDisplayRequiresUserAction={false} style={{ backgroundColor: "transparent" }} />}</View>;
}

export const RichEditor: ComponentRenderer = ({ def, node }) => (
  <View style={[{ flex: 1 }, node.style]} {...node.a11y}>
    <BlockEditor value={(node.resolve(def.blocks) as Block[] | undefined) ?? EMPTY} onChange={(b) => node.write(def.blocks, b)} pages={((node.resolve(def.pages) as { id: string; title?: string }[] | undefined) ?? []).map((p) => ({ id: p.id, title: p.title ?? "" }))} readOnly={def.readOnly !== undefined && node.bool(def.readOnly)}
      label={def.label ? node.string(def.label) : undefined} onOpen={def.onOpenPage ? (id) => node.dispatch(def.onOpenPage, { path: { "@path": "/__page" }, index: 0, id } as never) : undefined} />
  </View>
);
