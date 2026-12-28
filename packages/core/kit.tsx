// The kit: high-value elements, each a thin adapter over a maintained library. Every prop is plain JSON, so any app (or AI) can use them.
import { glyph } from "@utopia/ui/glyph";

import { createContext, lazy, Suspense, useContext } from "react";
import { Linking, Text, type TextStyle } from "react-native";
import type { NodeApi } from "./Surface";
import { theme } from "@utopia/theme/theme";
import { lh, track } from "./host";
import { type Bridged } from "@utopia/runtime/bridge";
const c = theme.color;

/** The colours an app may name (a file never carries a hex): the meaning colours, text, and the eight chart colours `series0`..`series7`. Data may still hold a hex (a person's own choice). */
export const TONES: Record<string, string> = { accent: c.accent, good: c.good, warn: c.warn, bad: c.danger, danger: c.danger, muted: c.muted, text: c.text, ...Object.fromEntries(c.series.map((x, i) => [`series${i}`, x])) };
export const tone = (name: string | undefined) => (name ? TONES[name] ?? name : undefined);
/** Hosts the current app declared; remote content (Embed, Lottie) loads only from these. */
export const KitHosts = createContext<readonly string[]>([]);
/** The running app, for the pages it carries itself (Embed with `html`). */
export const KitBridge = createContext<Bridged | null>(null);
export const allowed = (url: string, hosts: readonly string[]) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};
/** An address as a browser reads it: nothing below "!" in front, no tab or line break, a backslash is a slash. */
const asRead = (url: string) => url.replace(/[\t\n\r]/g, "").replace(/^[^!-\uffff]+/, "").replace(/\\/g, "/");
/** Local URIs (file:, blob:, data:, media:, relative paths, bundled assets) always load; anything else must be https from the app's hosts. */
export const loadable = (from: string, hosts: readonly string[], url = asRead(from)) => /^(file|blob|data|media):/i.test(url) || (!/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url) && url !== "") || allowed(url, hosts);
export const useLoadable = () => { const hosts = useContext(KitHosts); return (url: string) => loadable(url, hosts); };
/** Links in text open under openUrl's rule: web, mail and phone links only. */
export const openLink = (url: string) => (/^(https?|mailto|tel):/i.test(url) && void Linking.openURL(url), false);
export const list = (node: NodeApi, v: unknown) => (Array.isArray(node.resolve(v)) ? (node.resolve(v) as Record<string, unknown>[]) : []);
/** A chart's or block's title: the same size and weight as a section heading, so one scale runs down the page. */
export const Title = ({ node, t, small }: { node: NodeApi; t: unknown; small?: boolean }) => (t === undefined ? null : small ? <Text style={{ color: c.text, fontWeight: "600" }}>{node.string(t)}</Text> : <Text style={{ color: c.text, fontSize: theme.font.h2, lineHeight: lh(26), fontWeight: "700", letterSpacing: track(-0.2), marginBottom: theme.space(1) }}>{node.string(t)}</Text>);

export { glyph };
/** Set by a Button drawn on the accent fill (primary, or the page you are on in a nav row): a Glyph with no `color` of its own takes this, so it shows on the fill (ADR 0059). */
export const OnFill = createContext<string | null>(null);
export const tall = (n: number) => (lh(100) > 100 ? { lineHeight: lh(n) } : {}); // Indian scripts: headings get room for stacked letters; others keep their spacing
/** Markdown text (react-native-markdown-display), styled from a base text style. */
/** `onLink` sees each tapped link first; true means it handled it (an in-app link), else web, mail and phone links open as usual. */
const MdView = lazy(() => import("./mdView").then((m) => ({ default: m.MdView }))); // markdown-it loads with the first Markdown, not at startup
export const md = (text: string, b: TextStyle = { color: c.text, fontSize: theme.size.lg, lineHeight: lh(23) }, onLink?: (url: string) => boolean) => <Suspense fallback={null}><MdView text={text} b={b} onLink={onLink} /></Suspense>;
