// Basic text helpers, one definition (ADR 0111). No @utopia imports.

/** Accent-fold + lowercase. NFD keeps Indic vowel signs (only U+0300-036F is stripped). */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Stricter fold: NFKD and every combining mark (\p{M}); strips Indic vowel signs too. Only blocks/suggest uses it. */
export const foldStrict = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
/** kebab slug: "My App!" -> "my-app". `fallback` when empty, `max` cuts the length first. */
export const slug = (s: string, o: { fallback?: string; max?: number } = {}) => {
  const r = s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (o.max ? r.slice(0, o.max) : r) || (o.fallback ?? "");
};
/** First letter upper, rest untouched. */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Escape & < > " ' for HTML text and attributes. */
export const escHtml = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
