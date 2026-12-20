// Rendered element tree (role, name, text, bounds, focusable, checked/expanded) read from the live DOM, plus the checks the crawler and
// scripts/a11y-audit.mts run on it. Format: scripts/schemas/a11y-tree.schema.json (v1). Idea from Rune's --tree dump (docs/roadmap/reports/RUNE1.md).
import type { Page } from "playwright";

export type A11yNode = { role: string; name: string; text: string; bounds: [number, number, number, number]; focusable: boolean; disabled?: boolean; checked?: boolean | "mixed"; expanded?: boolean; children?: A11yNode[] };
export type A11yTree = { v: 1; route: string; viewport: { w: number; h: number }; root: A11yNode };
export type FindingType = "no-name" | "duplicate-name" | "not-focusable" | "small-target";
export type Finding = { type: FindingType; role: string; name: string; note: string };
export const FINDING_TYPES: FindingType[] = ["no-name", "duplicate-name", "not-focusable", "small-target"];

/** Page-side walk. Keeps an element when it has a role (explicit or implied) or own text; everything else is passed through to its children. Hidden and aria-hidden subtrees are dropped. */
export const TREE_JS = `(() => {
  const IMPLIED = { a: 'link', button: 'button', select: 'combobox', textarea: 'textbox', summary: 'button', nav: 'navigation', main: 'main', header: 'banner', footer: 'contentinfo', aside: 'complementary', img: 'img', ul: 'list', ol: 'list', li: 'listitem', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', form: 'form', table: 'table' };
  const role = (e) => { const r = e.getAttribute('role'); if (r) return r; const t = e.tagName.toLowerCase(), ty = (e.getAttribute('type') || '').toLowerCase();
    if (t === 'a') return e.hasAttribute('href') ? 'link' : ''; if (t === 'input') return ty === 'checkbox' ? 'checkbox' : ty === 'radio' ? 'radio' : ty === 'range' ? 'slider' : ['button', 'submit', 'reset'].includes(ty) ? 'button' : ty === 'hidden' ? '' : 'textbox'; return IMPLIED[t] || ''; };
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim().replace(/\\s+/g, ' ').slice(0, 120);
  const name = (e) => { const l = e.getAttribute('aria-label'); if (l && l.trim()) return l.trim(); const by = e.getAttribute('aria-labelledby'); if (by) { const t = by.split(' ').map((i) => document.getElementById(i)?.textContent || '').join(' ').trim(); if (t) return t.replace(/\\s+/g, ' '); }
    const lab = e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]'); if (lab && lab.textContent.trim()) return lab.textContent.trim().replace(/\\s+/g, ' ');
    const t = (e.innerText || e.textContent || '').trim().replace(/\\s+/g, ' '); return (t || e.getAttribute('placeholder') || e.getAttribute('title') || e.querySelector('img')?.getAttribute('alt') || e.getAttribute('alt') || '').trim().slice(0, 120); };
  const NATIVE = 'button,a[href],input,select,textarea,summary,[contenteditable=true]';
  const walk = (e) => {
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || e.getAttribute('aria-hidden') === 'true' || e.hasAttribute('inert')) return [];
    const kids = [...e.children].flatMap(walk), r = role(e), text = own(e), b = e.getBoundingClientRect();
    if (!r && !text) return kids;
    if (b.width < 1 || b.height < 1) return kids;
    const dis = e.disabled === true || e.getAttribute('aria-disabled') === 'true';
    const n = { role: r || 'text', name: r ? name(e) : text, text, bounds: [b.x, b.y, b.width, b.height].map(Math.round), focusable: !dis && (e.tabIndex >= 0 || e.matches(NATIVE)) };
    if (dis) n.disabled = true;
    const ck = e.getAttribute('aria-checked') ?? (typeof e.checked === 'boolean' && /^(checkbox|radio)$/.test(e.type || '') ? String(e.checked) : null); if (ck !== null) n.checked = ck === 'mixed' ? 'mixed' : ck === 'true';
    const ex = e.getAttribute('aria-expanded'); if (ex !== null) n.expanded = ex === 'true';
    if (kids.length) n.children = kids;
    return [n];
  };
  const kids = [...document.body.children].flatMap(walk), b = document.body.getBoundingClientRect();
  return { v: 1, route: location.pathname + location.search, viewport: { w: innerWidth, h: innerHeight }, root: { role: 'document', name: document.title, text: '', bounds: [0, 0, Math.round(b.width), Math.round(b.height)], focusable: false, children: kids } };
})()`;

export const dumpTree = (page: Page) => page.evaluate(TREE_JS) as Promise<A11yTree>;

const ACTIONABLE = new Set(["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "slider", "textbox", "searchbox", "combobox", "option"]);
// Roving-tabindex widgets are reached by arrow keys, one stop per group; the others must each be a tab stop.
const ROVING = new Set(["tab", "menuitem", "option", "radio"]);

export function flatten(n: A11yNode, out: A11yNode[] = []): A11yNode[] { out.push(n); n.children?.forEach((c) => flatten(c, out)); return out; }

/** Findings for one screen. minTarget: 44 CSS px (48 on watch and car sizes). Pure and deterministic: DOM order. */
export function auditTree(tree: A11yTree, minTarget = 44): Finding[] {
  const out: Finding[] = [], seen = new Map<string, number>();
  for (const n of flatten(tree.root)) {
    if (!ACTIONABLE.has(n.role) || n.disabled) continue;
    const [, , w, h] = n.bounds;
    if (!n.name) out.push({ type: "no-name", role: n.role, name: "", note: `${n.role} at ${n.bounds.join(",")} has no accessible name` });
    else { const k = `${n.role}|${n.name}`; seen.set(k, (seen.get(k) ?? 0) + 1); if (seen.get(k) === 2) out.push({ type: "duplicate-name", role: n.role, name: n.name, note: `more than one ${n.role} named "${n.name}"` }); }
    if (!n.focusable && !ROVING.has(n.role)) out.push({ type: "not-focusable", role: n.role, name: n.name, note: `${n.role} "${n.name}" has no tab stop` });
    if (w < minTarget || h < minTarget) out.push({ type: "small-target", role: n.role, name: n.name, note: `${n.role} "${n.name}" is ${w}x${h}, under ${minTarget}x${minTarget}` });
  }
  return out;
}

/** The screen an app id opens: apps by id, system screens by route. */
export const routeOf = (id: string) => (id === "home" ? "/" : /^(discover|create|find|chat|settings|data)$/.test(id) ? `/${id}` : `/app/${id}`);

/** Opens an app fresh (intro seen, fixed locale/zone, no service worker), takes consent, shoots it and dumps its tree. */
export async function openAndSnap(browser: import("playwright").Browser, url: string, id: string, size: [number, number], tvLike = false) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", colorScheme: "light", deviceScaleFactor: 1, serviceWorkers: "block" });
  await ctx.addInitScript({ content: `try { localStorage.setItem("utopia:intro","1"); localStorage.setItem("utopia:theme","light"); } catch {}` });
  const page = await ctx.newPage();
  try {
    await page.goto(`${url}${routeOf(id)}${tvLike ? "?tv=1" : ""}`, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.getByText("Allow & open").first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const tree = await dumpTree(page), png = await page.screenshot({ animations: "disabled", caret: "hide" });
    return { tree, png };
  } finally { await ctx.close(); }
}
