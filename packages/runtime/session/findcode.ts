// One finder for every Utopia code a person may paste: raw or inside an https /open# link, anywhere in prose.
import { UserError } from "@utopia/util/say";
import { shortOf } from "@utopia/runtime/session/invite";

export type CodeKind = "invite" | "share" | "sync" | "workspace" | "live";
export type Found = { kind: CodeKind; code: string; link: boolean };
const ZERO = /[​-‍⁠﻿­]/g, TAIL = /[.,;:!?)\]}>'"”’»]+$/;
const FORM: [CodeKind, RegExp][] = [
  ["invite", /utopia-invite:[0-9A-Za-z-]{12,14}~[0-9a-f]+/],
  ["live", /utopia-live:(?:https?:\/\/[^\s#]+#)?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}/],
  ["workspace", /utopia-ws:[0-9A-Za-z_-]+/],
];
/** The `{...}` that starts at `i`, balanced and string-aware; "" when it never closes. */
function braces(t: string, i: number): string {
  let d = 0, s = false;
  for (let j = i; j < t.length; j++) {
    const c = t[j];
    if (s) { if (c === "\\") j++; else if (c === '"') s = false; } else if (c === '"') s = true; else if (c === "{") d++; else if (c === "}" && !--d) return t.slice(i, j + 1);
  }
  return "";
}
/** The first Utopia code in `text` (tolerates words around it, line breaks, zero-width characters, trailing punctuation), or null. `link` says it came as `https://…/open#code`. */
export function findCode(text: string): Found | null {
  const t = text.replace(ZERO, ""), hits: { at: number; f: Found }[] = [];
  for (const [kind, re] of FORM) { const m = re.exec(t); if (m) hits.push({ at: m.index, f: { kind, code: m[0], link: false } }); }
  for (const [kind, p] of [["sync", "utopia-sync:"], ["share", "utopia-share:"]] as const) {
    const at = t.indexOf(p);
    if (at < 0) continue;
    const j = braces(t, at + p.length);
    if (j) hits.push({ at, f: { kind, code: p + j, link: false } });
  }
  for (const m of t.matchAll(/(?<![A-Za-z0-9-])[A-Za-z0-9]{4}-[A-Za-z0-9]{4}(?![A-Za-z0-9-])/g)) if (shortOf(m[0])) { hits.push({ at: m.index, f: { kind: "invite", code: m[0], link: false } }); break; } // ABCD-EFGH short invite code (QUIRK1)
  const first = hits.sort((a, b) => a.at - b.at)[0];
  if (!first) return null;
  const before = t.slice(0, first.at), url = /https?:\/\/[^\s#]+\/(?:open|join)#$/i.exec(before);
  return { ...first.f, code: first.f.code.replace(first.f.kind === "sync" || first.f.kind === "share" ? /$^/ : TAIL, ""), link: !!url };
}
/** The https form of any raw code (invite, share, sync, live, workspace): the secret stays in the fragment, which is never sent; `/open` and `/join` both take it. */
export const asLink = (code: string, domain: string) => `https://${domain}/open#${code}`;
/** The code in `text`, or an honest error saying what to do next. */
export function needCode(text: string): Found {
  const f = findCode(text);
  if (!f) throw new UserError("I couldn't find a Utopia link in that text: ask the sender to copy the link again, then paste it here.");
  return f;
}
