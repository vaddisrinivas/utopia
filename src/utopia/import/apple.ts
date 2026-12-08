// Apple Notes → one note row. Apple has no data export, so this reads a note saved as plain text or HTML. Pure.
import type { ImportRow } from ".";

/** Drop tags, turn block ends and <br> into newlines, and decode the handful of common entities. */
function stripHtml(html: string): string {
  const txt = html
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
  return txt.replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n").trim();
}

/** First non-blank line is the title; the rest is the body. */
export function parseAppleNotes(text: string): ImportRow[] {
  const plain = /<\s*(html|body|div|p|br|span|h[1-6])[\s>]/i.test(text) ? stripHtml(text) : text.replace(/\r\n/g, "\n");
  const lines = plain.split("\n");
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const title = lines[i]?.trim() ?? "";
  if (!title) return [];
  const body = lines.slice(i + 1).join("\n").trim();
  const row: ImportRow = { title };
  if (body) row.text = body;
  return [row];
}
