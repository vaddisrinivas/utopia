// One finder for every Utopia code a person may paste: raw or inside an https /open# link, anywhere in prose.
import { objectAt } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { shortOf } from "@utopia/runtime/session/invite";

type CodeKind = "invite" | "share" | "sync" | "live";
export type Found = { kind: CodeKind; code: string; link: boolean };
const ZERO = /[​-‍⁠﻿­]/g, TAIL = /[.,;:!?)\]}>'"”’»]+$/;
const FORM: [CodeKind, RegExp][] = [
  ["invite", /utopia-invite:[0-9A-Za-z-]{12,14}~[0-9a-f]+/],
  ["live", /utopia-live:(?:https?:\/\/[^\s#]+#)?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}/],
];
/** The first Utopia code in `text` (tolerates words around it, line breaks, zero-width characters, trailing punctuation), or null. `link` says it came as `https://…/open#code`. */
export function findCode(text: string): Found | null {
  const t = text.replace(ZERO, ""), hits: { at: number; rank?: number; f: Found }[] = [], opened = /https?:\/\/[^\s#]+\/(?:open|join)#$/i;
  for (const [kind, re] of FORM) { const m = re.exec(t); if (m) hits.push({ at: m.index, f: { kind, code: m[0], link: false } }); }
  for (const [kind, p] of [["sync", "utopia-sync:"], ["share", "utopia-share:"]] as const) {
    const at = t.indexOf(p);
    if (at < 0) continue;
    const j = objectAt(t, at + p.length);
    if (j) hits.push({ at, f: { kind, code: p + j, link: false } });
  }
  for (const m of t.matchAll(/(?<![A-Za-z0-9_-])[A-Za-z0-9]{5}-[A-Za-z0-9]{5}(?![A-Za-z0-9_-])/g)) if (shortOf(m[0])) hits.push({ at: m.index, rank: opened.test(t.slice(0, m.index)) ? 0 : /^[^a-z]*[A-Z][^a-z]*$/.test(m[0]) ? 1 : 2, f: { kind: "invite", code: m[0], link: false } }); // short invite code; two hyphenated words are shaped like one, so anything surer wins
  const first = hits.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.at - b.at)[0];
  if (!first) return null;
  const url = opened.test(t.slice(0, first.at));
  return { ...first.f, code: first.f.code.replace(first.f.kind === "sync" || first.f.kind === "share" ? /$^/ : TAIL, ""), link: url };
}
/** The https form of any raw code (invite, share, sync, live): the secret stays in the fragment, which is never sent; `/open` and `/join` both take it. */
export const asLink = (code: string, domain: string) => `https://${domain}/open#${code}`;
/** The code in `text`, or an honest error saying what to do next. */
export function needCode(text: string): Found {
  const f = findCode(text);
  if (!f) throw new UserError("I couldn't find a Utopia link in that text: ask the sender to copy the link again, then paste it here.");
  return f;
}
