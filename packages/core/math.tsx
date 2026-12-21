// Equations (ADR 0073 §7): KaTeX, loaded the first time a page shows one (a dynamic import, so no page without an equation pays for it). The web draws KaTeX's MathML, which every current
// browser lays out itself (no stylesheet or fonts to ship); where there is no DOM (phones) or the load fails, the expression is shown as written, named for a screen reader.
import { createElement, useEffect, useState } from "react";
import { Text } from "react-native";
import { theme } from "@utopia/theme/theme";

const WEB = typeof document !== "undefined";
let loaded: Promise<{ renderToString(s: string, o: object): string }> | null = null;
const katex = () => (loaded ??= import("katex").then((m) => (m.default ?? m) as { renderToString(s: string, o: object): string }));
/** The expression as MathML, or null until KaTeX has loaded (and for ever off the web). */
export function useMathml(expression: string, display: boolean): string | null {
  const [html, set] = useState<string | null>(null);
  useEffect(() => {
    if (!WEB || !expression.trim()) { set(null); return; }
    let live = true;
    katex().then((k) => live && set(k.renderToString(expression, { output: "mathml", displayMode: display, throwOnError: false })), () => live && set(null));
    return () => { live = false; };
  }, [expression, display]);
  return html;
}
export function Tex({ expression, display = false }: { expression: string; display?: boolean }) {
  const html = useMathml(expression, display);
  if (html) return createElement("span", { role: "math", "aria-label": expression, "data-math": "katex", dangerouslySetInnerHTML: { __html: html } });
  return <Text role="math" aria-label={expression} style={{ color: theme.color.text, fontFamily: "ui-monospace, Menlo, monospace", fontSize: display ? theme.size.lg : theme.size.md }}>{expression}</Text>;
}
