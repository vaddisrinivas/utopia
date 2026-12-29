// Basic text helpers, one definition (ADR 0111). No @utopia imports.

/** Accent-fold + lowercase. NFD keeps Indic vowel signs (only U+0300-036F is stripped). */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Is `q` in the text of a value (its fields and lists too), whatever the case and accents? In quotes ("Milk") it is also a whole field or list entry, as apps ask for it; there an accent counts. */
export const holdsText = (v: unknown, q: string) => {
  const text = JSON.stringify(v) ?? "", has = fold(text).includes(fold(JSON.stringify(q).slice(1, -1)));
  return has || (/^".*"$/s.test(q) && text.toLowerCase().includes(JSON.stringify(q.slice(1, -1)).toLowerCase()));
};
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
/** The one-time code in a text: a 4–10 character run of letters and digits with a digit in it (Google's rule for SMS User Consent), nearest a word like "code", digits first; "482 913" counts as one. */
export function codeIn(text: string) {
  const t = text.replace(/\b(\d{3})[ -](\d{3})\b/g, "$1$2"), key = /\b(code|otp|pin|passcode|password|verification)\b/i.exec(t)?.index;
  const score = (m: RegExpMatchArray) => (key == null ? 0 : Math.abs(m.index! - key) * 2) + (/^\d+$/.test(m[0]) ? 0 : 1);
  return [...t.matchAll(/[A-Za-z0-9]+/g)].filter(([r]) => r.length >= 4 && r.length <= 10 && /\d/.test(r)).sort((a, b) => score(a) - score(b))[0]?.[0];
}
/** What a person calls a row: its title, name or text. */
export const shownName = (r: Record<string, unknown>) => [r.title, r.name, r.text].find((v): v is string => typeof v === "string" && !!v.trim());
