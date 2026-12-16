// The web playground and template gallery (RELEASE-2.7 §20): paste short YAML, get the expanded app or an error at line:col, and a preview of its lists. Pure: the generator (scripts/gallery.mts) and the page's script share it.
import { LineCounter, parseDocument, isNode } from "yaml";
import { blueprintOf, fullApp, isShort, ShortError } from "./shortForm";
import type { Blueprint } from "./workspaceTemplate";

type J = Record<string, unknown>;
export type Ran = { ok: true; app: J; blueprint?: Blueprint } | { ok: false; line: number; col: number; message: string };

/** Short (or levels) YAML in; the full app and the lists it shows out, or the error with where it is. Errors point at the line and column of the key the path names. */
export function run(src: string): Ran {
  const lc = new LineCounter(), doc = parseDocument(src, { lineCounter: lc });
  const at = (offset: number) => { const p = lc.linePos(offset); return { line: p.line, col: p.col }; };
  if (doc.errors.length) { const e = doc.errors[0]!, [s] = e.pos; return { ok: false, ...at(s), message: e.message.split("\n")[0]! }; }
  try {
    const v = doc.toJS({ maxAliasCount: 20 }) as J;
    const app = fullApp(v) as J;
    return { ok: true, app, blueprint: isShort(v) ? blueprintOf(v) : undefined };
  } catch (e) {
    const path = e instanceof ShortError ? e.path : [];
    let node: unknown = doc.contents, offset = 0;
    for (const k of path) { // the deepest key of the path that exists
      const child = (node as { get?: (k: unknown, keep: true) => unknown })?.get?.(k, true);
      if (!isNode(child)) break;
      node = child;
      offset = child.range?.[0] ?? offset;
    }
    return { ok: false, ...at(offset), message: e instanceof ShortError ? e.message : (e as Error).message };
  }
}

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** What the app holds, as HTML: each list's fields as columns and its first rows. Same markup on the static pages and in the playground. */
export const previewHtml = (b: Blueprint, rows = 5) => b.lists.map((l) => `<section class="pv"><h3>${esc(l.noun)}s${l.views?.length ? ` <small>${l.views.map(esc).join(" · ")}</small>` : ""}</h3><table><thead><tr>${l.fields.map((f) => `<th>${esc(f.label)}</th>`).join("")}</tr></thead><tbody>${
  l.seed.slice(0, rows).map((r) => `<tr>${l.fields.map((f) => `<td>${esc(typeof r[f.key] === "boolean" ? (r[f.key] ? "✓" : "") : r[f.key])}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${l.fields.length}"><i>No rows yet</i></td></tr>`}</tbody></table>${l.actions?.length ? `<p>${l.actions.map((a) => `<span class="chip">${esc(a.label)}</span>`).join(" ")}</p>` : ""}</section>`).join("");
