import { Gunzip, type Inflate, unzipSync } from "fflate";
import { UserError } from "@utopia/util/say";
const BINARY = "That is a binary file, not an app file (.utopia.json or .utopia.yaml).";
import { parseJson } from "@utopia/util/json";

// PASTE1: any file address -> the text of one app file. Download (one hop to the real file when the first answer is a web page or a small pointer),
// unpack a .zip/.gz, then sniff: not HTML, not binary. The caller parses and validates the text.

/** The sites a pasted address is recognised from (for the live "will download" note); the rewrite to a direct download is `directLink` in sharing.ts. */
const HOSTS: [RegExp, string][] = [
  [/^https:\/\/(?:drive|docs)\.google\.com\//, "Google Drive"], [/^https:\/\/(?:www\.)?dropbox\.com\//, "Dropbox"], [/^https:\/\/(?:github\.com|raw\.githubusercontent\.com)\//, "GitHub"],
  [/^https:\/\/gist\.(?:github|githubusercontent)\.com\//, "GitHub Gist"], [/^https:\/\/(?:app\.)?drime\.cloud\//, "Drime"], [/^https:\/\/(?:1drv\.ms|onedrive\.live\.com|[\w-]+\.sharepoint\.com)\//, "OneDrive"],
  [/^https:\/\/(?:[\w-]+\.)?box\.com\//, "Box"], [/^https:\/\/(?:u\.pcloud\.link|my\.pcloud\.com|e\.pcloud\.link)\//, "pCloud"], [/^https:\/\/pastebin\.com\//, "Pastebin"],
];
export const hostName = (u: string): string => HOSTS.find(([re]) => re.test(u))?.[1] ?? (/^https?:\/\/([^/?#]+)/i.exec(u)?.[1] ?? "this address");

const BLOCKED = "That address can't be read from here (the site blocks it). Download the file and add it with Open file.";
const PAGE = "That address is a web page, not the app file. Download the file and add it with Open file.";
const APP_FILE = /\.utopia\.(?:json|ya?ml)$/i;
const unent = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&quot;/g, '"');

/** The real file behind a web page: Google Drive's "can't scan for viruses" form (large files), then a link to an app file, then a "download" link. Null when none. */
export function fileBehind(html: string, base: string): string | null {
  const abs = (h: string) => { try { const u = new URL(unent(h), base); return u.protocol === "https:" ? u.href : null; } catch { return null; } };
  const form = /<form[^>]*id="download-form"[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/i.exec(html);
  if (form) { const u = abs(form[1]); if (u) { const q = new URL(u); for (const m of form[2].matchAll(/<input[^>]*type="hidden"[^>]*>/gi)) { const n = /name="([^"]+)"/.exec(m[0])?.[1], v = /value="([^"]*)"/.exec(m[0])?.[1]; if (n) q.searchParams.set(n, unent(v ?? "")); } return q.href; } }
  const hrefs = [...html.matchAll(/(?:href|content)="([^"]+)"/gi)].map((m) => m[1]);
  const pick = hrefs.find((h) => /\.utopia\.(?:json|ya?ml|zip)(?:[?#"]|$)/i.test(h)) ?? hrefs.find((h) => /(?:^|[/?&=])download(?:[/?&=.]|$)/i.test(h) && !/\.(?:css|js|png|ico)(?:\?|$)/i.test(h));
  return pick ? abs(pick) : null;
}
/** A small JSON pointer some hosts answer with instead of the file (pCloud's public link: `{hosts, path}`). */
const pointerTo = (s: string): string | null => { if (!s.startsWith("{") || s.length > 4000) return null; try { const j = parseJson(s) as { hosts?: unknown[]; path?: unknown }; return Array.isArray(j.hosts) && typeof j.hosts[0] === "string" && typeof j.path === "string" ? `https://${j.hosts[0]}${j.path}` : null; } catch { return null; } };

type Big = (bytes?: number) => Error;
/** Inflates a little at a time and stops past the limit: a small file or link can't balloon. */
export function inflated(b: Uint8Array, Kind: typeof Gunzip | typeof Inflate, limit: number, big: Big): Uint8Array {
  const out: Uint8Array[] = []; let n = 0;
  const z = new Kind((c) => { if ((n += c.length) > limit) throw big(n); out.push(c); });
  for (let i = 0; i < b.length; i += 1024) z.push(b.subarray(i, i + 1024), i + 1024 >= b.length);
  const all = new Uint8Array(n); out.reduce((at, c) => (all.set(c, at), at + c.length), 0);
  return all;
}
/** Bytes -> app text. A zip gives its one app file (none or several is said), a gzip its content (capped as it inflates); anything with NUL bytes or invalid UTF-8 is not an app file. */
export function textOf(b: Uint8Array, limit: number, big: Big): string {
  let raw = b;
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const found = unzipSync(b, { filter: (f) => !/(?:^|\/)(?:__MACOSX|\._)/.test(f.name) && APP_FILE.test(f.name) && (f.originalSize <= limit || (() => { throw big(f.originalSize); })()) });
    const names = Object.keys(found);
    if (!names.length) throw new UserError("That zip has no app file in it (a .utopia.json or .utopia.yaml). Open the app's own file instead.");
    if (names.length > 1) throw new UserError("That zip has {n} app files; add them one at a time.", { n: names.length });
    raw = found[names[0]];
  } else if (b[0] === 0x1f && b[1] === 0x8b) {
    raw = inflated(b, Gunzip, limit, big);
  }
  if (raw.length > limit) throw big(raw.length);
  if (raw.subarray(0, 4096).includes(0)) throw new UserError(BINARY);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(raw).replace(/^﻿/, ""); } catch { throw new UserError(BINARY); }
}

/** Downloads an address to app text. `direct` rewrites a share page to its download address first. One more hop is followed when the answer is a web page or a pointer. */
export async function downloadText(url: string, get: typeof fetch, direct: (u: string) => string, limit: number, big: Big): Promise<string> {
  const one = async (u: string) => {
    const r = await get(u).catch(() => { throw new UserError(BLOCKED); });
    if (!r.ok) throw new UserError("That address said {status}", { status: r.status });
    const len = Number(r.headers.get("content-length"));
    if (len > limit) throw big(len);
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length > limit) throw big(b.length);
    return b;
  };
  const html = (s: string) => /^<(?:!doctype|html|head|body|\?xml)/i.test(s.trimStart());
  let at = direct(url), text = textOf(await one(at), limit, big);
  if (html(text) || pointerTo(text.trim())) {
    const next = pointerTo(text.trim()) ?? fileBehind(text, at);
    if (!next || next === at) throw new UserError(PAGE);
    at = next; text = textOf(await one(at), limit, big);
    if (html(text)) throw new UserError(PAGE);
  }
  return text;
}