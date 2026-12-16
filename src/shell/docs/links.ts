// Pure helpers for the /docs screen (no React), so link routing and search are testable on their own.
import type { DocPage } from "../../../packages/docs/content.gen";

/** The route for a page slug: the guide's index is /docs, the rest /docs/<slug>. */
export const docHref = (slug: string) => (slug === "index" || slug === "" ? "/docs" : `/docs/${slug}`);

/** Where a page's markdown file sits under docs/: guide pages in guide/, reference pages in reference/. */
const fileOf = (slug: string) => (slug.startsWith("reference/") ? slug : `guide/${slug}`);

/**
 * A link in a page's markdown, as the docs screen follows it: `{ route }` for another docs page (written as a relative
 * `.md` path, the way it reads on GitHub too), `{ url }` for the web, or null for anything else (a repo file, an anchor).
 */
export function resolveLink(from: string, href: string): { route: string } | { url: string } | null {
  if (/^(https?|mailto):/i.test(href)) return { url: href };
  const [path] = href.split("#");
  if (!path.endsWith(".md")) return null;
  const parts = fileOf(from).split("/").slice(0, -1);
  for (const seg of path.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  const [dir, ...rest] = parts, name = rest.join("/").replace(/\.md$/, "");
  if (dir === "guide" && name) return { route: docHref(name) };
  if (dir === "reference" && name) return { route: name === "index" ? "/docs/reference/index" : `/docs/reference/${name}` };
  return null;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Plain text of a page body for search and snippets: markdown marks and table pipes dropped. */
const plain = (md: string) => md.replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`|>-]+/g, " ").replace(/\s+/g, " ").trim();

export type Hit = { page: DocPage; snippet: string };
/** Pages that contain every query term (title, summary or body), title hits first; each with a short snippet around the first body hit. */
export function searchDocs(pages: DocPage[], query: string, max = 20): Hit[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return pages
    .map((page) => {
      const head = fold(`${page.title} ${page.summary}`), text = plain(page.body), body = fold(text);
      if (!terms.every((t) => head.includes(t) || body.includes(t))) return null;
      const score = terms.reduce((n, t) => n + (fold(page.title).includes(t) ? 10 : 0) + (head.includes(t) ? 3 : 0) + Math.min(5, body.split(t).length - 1), 0);
      const at = body.indexOf(terms[0]), from = Math.max(0, at - 50);
      const snippet = at < 0 ? page.summary : `${from ? "…" : ""}${text.slice(from, at + 110).trim()}…`;
      return { page, snippet, score };
    })
    .filter((h): h is Hit & { score: number } => !!h)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map(({ page, snippet }) => ({ page, snippet }));
}
