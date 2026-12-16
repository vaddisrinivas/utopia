import { router } from "expo-router";
import { Asset } from "expo-asset";
import { Linking } from "react-native";
import app from "../../../apps/system/docs.utopia.json";
import { ops, provide, system } from "../capabilities";
import { docHref, resolveLink, searchDocs } from "../docs/links";
import { w } from "../strings/localize";
import { one } from "./kit";

type Content = typeof import("../../../packages/docs/content.gen");
// The pages and screenshots are one chunk of their own, fetched the first time Help opens (and cached with the rest for offline use).
let content: Content | undefined, failed = false, q = "";
const src = (md: string, images: Content["IMAGES"]) => md.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (m, alt, s) => (images[s] ? `![${alt}](${Asset.fromModule(images[s].src).uri})` : m)); // a screenshot comes from the bundle

/** `/docs` and `/docs/<slug>` (guide) or `/docs/reference/<slug>`: Help, rendered from docs/ (bundled, so it works offline and in the Mac app). */
provide("docs", "Help pages (the user guide and the generated reference, bundled): the page asked for, its neighbours, the contents and search hits", (p) => {
  if (failed) return { error: [{ text: w("Help couldn't load. Open it again when you're online once; after that it works offline.") }] };
  if (!content) return {};
  const { PAGES, IMAGES } = content, slug = p?.page || "index", doc = PAGES.find((x) => x.slug === slug), i = doc ? PAGES.indexOf(doc) : -1;
  const hits = searchDocs(PAGES, q), link = (x?: (typeof PAGES)[number]) => one(x, { title: x?.title, href: docHref(x?.slug ?? "") });
  return {
    hits: hits.map((h) => ({ title: h.page.title, sub: h.snippet, href: docHref(h.page.slug) })),
    miss: one(q.trim() && !hits.length, { text: w("Nothing about “{q}”", { q }) }),
    page: q.trim() ? [] : one(doc, { body: src(doc?.body ?? "", IMAGES), prev: link(PAGES[i - 1]), next: link(PAGES[i + 1]) }),
    contents: q.trim() || slug !== "index" ? [] : (["guide", "reference"] as const).map((s) => ({ head: s === "guide" ? "Guide" : "Reference", pages: PAGES.filter((x) => x.section === s).map((x) => ({ title: x.title, href: docHref(x.slug) })) })),
    gone: q.trim() || doc ? [] : [{ text: `${w("No such help page")}: ${slug}` }],

  };
}, {
  reset: () => void (q = ""),
  warm: () => import("../../../packages/docs/content.gen").then((c) => void (content = c), () => void (failed = true)),
});
ops("docs", {
  search: ["Set the words searched for in Help", "q:string", (a) => void (q = String(a.q ?? ""))],
  link: ["Follow a link in a Help page: another page opens here, a web link in the browser", "href:string", (a, p) => {
    const to = resolveLink(p?.page || "index", String(a.href));
    if (to && "url" in to) void Linking.openURL(to.url);
    else if (to) router.push(to.route as never);
  }],
});
export const docs = system("docs", app);
