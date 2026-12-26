import { staysIn } from "@utopia/net/manage";
import { isLocked } from "@utopia/sync/applock";
import { Inflate, strFromU8, strToU8 } from "fflate";
import { unb64 } from "@utopia/util/bytes";
import { fullApp } from "@utopia/blocks/shortForm";
import { parseText } from "@utopia/blocks/yaml";
import { BRAND } from "@utopia/util/brand";
import { LIMITS, breaksFor, dataVersionOf, extraAsks, olderThan, tooNew, validatePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { autofix } from "@utopia/ai/autofix";
import { forgetAllowed } from "@utopia/runtime/connectors";
import { downloadText, hostName } from "./appFile";
import * as crdt from "@utopia/runtime/session/crdt";
import { admit, contentOf, follows, rev, type Signed } from "@utopia/spec/sign";
import { readJson, writeJson } from "@utopia/util/store";
import { lower } from "@utopia/net/build";
import { netFetch } from "@utopia/net/fetch";
import { decimal, UserError } from "@utopia/util/say";
import { isObj } from "@utopia/util/obj";
import { newId } from "@utopia/util/id";
import { library, noFit } from "@utopia/util/libraryPort";
import { openHash } from "./link";

type JsonObject = NonNullable<Parameters<typeof library.save>[1]>;
const get = netFetch("shell");

// --- sharing: an app (and, if you like, its data) travels as a file, a link or QR codes; no server sees it ---
/** The public web address every share link starts with, on every device: a camera or a browser opens it, and the app takes over where it is installed (app.config.ts). */
export const webBase = () => `https://${BRAND.domain}`;
/** `why`: what History calls the version this replaces (a remix says so); links never carry it. */
export type Shared = { pkg: UtopiaPackage; data?: JsonObject; why?: string; /** what autofix repaired in the file before it was accepted */ fixed?: string[]; /** the address of the source's listing it was got from */ from?: string; /** it may be older than what is here: Replace or Keep both is asked */ doubt?: boolean };
/** Whether the app here is still the very file got from this listing of an app source, by its content and not the rev it claims. Unknown (got before 2.8.8, or changed since) is no. */
export const cameFrom = (id: string, url?: string) => { const was = url && readJson<{ url?: string; file?: string } | null>(`utopia:from:${id}`, null), p = library.get(id); return !!was && !!p && was.url === url && was.file === contentOf(p); };
/** Notes the listing the app here was just got from. No room for the note: its next update asks. */
export const noteFrom = (id: string, url?: string) => void (url && writeJson(`utopia:from:${id}`, { url, file: contentOf(library.get(id)!) }));
/** `…/open#z<deflated JSON>`: the app, or `{pkg, data}` when sharing data too. */
export const linkFor = (pkg: UtopiaPackage, data?: JsonObject) => { if (data) staysIn(pkg.utopia.id, pkg.name); return `${webBase()}/open${openHash(pkg, data)}`; }; // a link carries the spec 2 file
/** The most a QR carries and still scans on a phone camera. */
export const QR_MAX = 1800;
/** What an app may carry in from anywhere (file, link, address, pasted text): the file limit, one constant for every road in. */
const FILE_KB = lower("fileKB", LIMITS.fileKB), IN_BYTES = FILE_KB * 1024;
const mb = (kb: number) => decimal(kb / 1024);
const tooBig = (bytes?: number) => new UserError("This is too big to open: {mb} MB; the limit is {max} MB. Split the app, or share it as a file or backup instead", { mb: bytes ? decimal(bytes / 2 ** 20, 1) : `> ${mb(FILE_KB)}`, max: mb(FILE_KB) });
/** Inflates a little at a time and stops past the limit: a small link can't balloon. */
const inflateCapped = (z: Uint8Array) => {
  const out: Uint8Array[] = [];
  let n = 0;
  const s = new Inflate((c) => { if ((n += c.length) > IN_BYTES) throw tooBig(n); out.push(c); });
  for (let i = 0; i < z.length; i += 1024) s.push(z.subarray(i, i + 1024), i + 1024 >= z.length);
  const all = new Uint8Array(n);
  out.reduce((at, c) => (all.set(c, at), at + c.length), 0);
  return all;
};
export const fromLink = (link: string): Shared => {
  const h = link.replace(/^.*#/, ""); // older links are plain base64 JSON
  if (h.length > IN_BYTES * 2) throw tooBig(h.length * 0.75); // base64 of a deflated file: never larger than twice the file
  return sharedOf(parseText(h.startsWith("z") ? strFromU8(inflateCapped(unb64(h.slice(1)))) : new TextDecoder().decode(unb64(h))) as never); // a double-clicked .utopia.yaml arrives the same way as a .utopia.json
};
export const directLink = (u: string) => u.replace(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?(?:[^#]*&)?id=)([\w-]+).*$/, "https://drive.google.com/uc?export=download&id=$1")
  .replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/(.+)$/, "https://raw.githubusercontent.com/$1/$2")
  .replace(/^(https:\/\/(?:www\.)?dropbox\.com\/.*)([?&])dl=0/, "$1$2dl=1")
  .replace(/^https:\/\/gist\.github\.com\/([\w-]+\/[0-9a-f]+)(?:[#?].*)?$/, "https://gist.githubusercontent.com/$1/raw")
  .replace(/^https:\/\/pastebin\.com\/(?!raw\/)(\w+)$/, "https://pastebin.com/raw/$1")
  .replace(/^https:\/\/onedrive\.live\.com\/(?:redir|embed)\?/, "https://onedrive.live.com/download?")
  .replace(/^https:\/\/(?:u|e)\.pcloud\.link\/publink\/show\?code=([\w-]+).*$/, "https://api.pcloud.com/getpublinkdownload?code=$1")
  .replace(/^https:\/\/(?:app\.)?drime\.cloud\/drive\/s\/([\w-]+).*$/, "https://app.drime.cloud/api/v1/file-entries/download/$1"); // Drime: the entry hash from /file-entries/download/{hash} (packages/drime/openapi.yaml); a share page that answers with a page is followed once (appFile.ts)
/** PASTE1: a problem list that autofix could not clear. `problems` are check()'s own lines; the Discover note shows them and offers "Fix with AI" when a key is set. */
export class AppProblems extends UserError {
  constructor(readonly problems: string[], readonly fixed: unknown) { super("This app file has problems I can't fix by myself: {list}", { list: problems.slice(0, 3).join("; ") }); }
}
/** What someone pastes: a share link, the address of an app file (`.utopia.json`, `.utopia.yaml`, or a .zip / .gz holding one) or the text of one, as JSON or YAML. */
export async function fromAny(text: string): Promise<Shared> {
  const t = text.trim();
  if (/^https?:\/\//i.test(t) && !t.includes("/open#")) return sharedOf(parseText(await downloadText(t, get, directLink, IN_BYTES, tooBig)) as never);
  return pasted(t);
}
/** The offline half of fromAny: pasted JSON/YAML or a share link, no network. */
export const pasted = (t: string): Shared => (/^[{[]|\n/.test(t) ? sharedOf(parseText(t) as never) : fromLink(t));
/** Small mistakes an app file carries are repaired by code (autofix: unknown keys, times; shortForm expansion is in fullApp); `fixed` names what changed. What stays wrong is `AppProblems`. */
const clean = (pkg: unknown): { pkg: UtopiaPackage; fixed: string[] } => {
  const v = validatePackage(pkg);
  if (!v.errors.length) return { pkg: v.pkg as UtopiaPackage, fixed: [] };
  const f = autofix(pkg), again = validatePackage(f.pkg, { v1: true }); // autofix returns the runtime shape
  if (again.errors.length || !f.fixes.length) throw new AppProblems(again.errors.length ? again.errors : v.errors, f.pkg);
  return { pkg: again.pkg as UtopiaPackage, fixed: f.fixes };
};
const sharedOf = (v0: { pkg?: unknown; data?: JsonObject } & Record<string, unknown>): Shared => {
  const v = fullApp(v0) as typeof v0; // a short-form file (ADR 0077) opens as the full app it expands to
  if (!v?.pkg) { const c = clean(v); return { pkg: c.pkg, ...(c.fixed.length && { fixed: c.fixed }) }; }
  if (v.data != null && (typeof v.data !== "object" || Array.isArray(v.data))) throw new UserError("Unreadable data");
  const dataBytes = v.data ? strToU8(JSON.stringify(v.data)).length : 0;
  if (dataBytes > IN_BYTES) throw tooBig(dataBytes);
  const c = clean(v.pkg);
  return { pkg: c.pkg, data: v.data ?? undefined, ...(c.fixed.length && { fixed: c.fixed }) };
};
/** The paste box's live check (offline for text, host-only for an address): what Install would do, in words. */
export type Probe = { ok: boolean; msg: string };
export const probe = (text: string): Probe | null => {
  const t = text.trim();
  if (!t) return null;
  if (/^\s*\{[\s\S]*"commit"/.test(t)) return { ok: true, msg: "A game entry: Install adds it to Games." };
  if (/^https?:\/\//i.test(t) && !t.includes("/open#")) return /\s/.test(t) ? { ok: false, msg: "That is more than one address; paste one." } : { ok: true, msg: `Will download from ${hostName(t)}, check it, then install.` };
  try { const s = pasted(t); return { ok: true, msg: `${s.pkg.name ?? s.pkg.utopia.id} is valid${s.fixed ? ` (${s.fixed.length} small things fixed)` : ""}.` }; } catch (e) { return { ok: false, msg: (e as Error).message.split("\n")[0] }; }
};
/**
 * PIPE1: every way an app arrives goes read -> validate (parsePackage, in sharedOf) -> decide (incoming) -> install (receive); only `read` differs by source.
 * A Drive or GitHub address is a `url`: fromAny rewrites it with directLink.
 */
export type Source = { kind: "link" | "qr" | "file" | "text" | "url" | "drive"; input: string };
export const readSource = async (s: Source): Promise<Shared> => (s.kind === "link" || s.kind === "qr" ? fromLink(s.input) : fromAny(s.input));
/** Items per list in some data: what a link carries, shown before it's taken in. */
export const counts = (d?: JsonObject) => Object.entries(d ?? {}).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.length] as const] : []));

/** An incoming app next to what's installed: new, the same, an update from its pinned publisher, or another app on the same id. */
export type Incoming = { kind: "new" | "same" | "update" | "other"; have: UtopiaPackage | null; more: ReturnType<typeof extraAsks>; breaks: ReturnType<typeof breaksFor>; replace: boolean; copy: string; /** installed apps this file says it `replaces` and is not their publisher: their data moves only on a yes */ folds: string[] };
export function incoming(pkg: UtopiaPackage, doubt?: boolean): Incoming {
  const id = pkg.utopia.id, have = library.get(id), pinned = library.signer(id), signer = admit(pkg as Signed, ""); // throws if tampered
  const own = !!pinned && !!signer && follows(pinned, signer); // its publisher, maybe on a key it moved to
  const kind = !have ? "new" : rev(have) === rev(pkg) ? "same" : own && !doubt ? "update" : "other";
  let n = 2;
  while (library.get(`${id}-${n}`)) n++;
  // a pinned app can only be replaced by its own publisher; anyone can sit beside it
  return { kind, have, more: extraAsks(have?.utopia ?? {}, pkg.utopia), breaks: have ? breaksFor(have, pkg, library.all()) : [], replace: !pinned || own, copy: `${id}-${n}`, folds: kind === "same" ? [] : (pkg.utopia.replaces ?? []).filter((old) => old !== id && !!library.get(old) && !isLocked(old) && !(signer && library.signer(old) && follows(library.signer(old), signer))) };
}
/** The person's answer: another app on an installed id replaces it or sits beside it; data it carries is added, swapped in, or left out. */
export type Choice = { app?: "replace" | "both"; data?: "add" | "replace" | "ignore"; /** yes: move the data of the apps it says it replaces into it */ fold?: boolean };
/** Workflows' data from someone else: each rule marked so that it waits for review (guard.ts), and none in `yamlIn`, which the engine takes as the person's own. */
const toReview = ({ yamlIn: _, flows, ...d }: JsonObject): JsonObject => ({ ...d, ...(Array.isArray(flows) && { flows: (flows.filter(isObj) as JsonObject[]).map((f) => ({ id: newId(), ...f, from: "link" })) }) }) as JsonObject;
/** Refuses an app older than what is here, and data too new for the app: nothing could open it. */
function mustOpen(pkg: Shared["pkg"], sent: Shared["data"], what: ReturnType<typeof incoming>, both: boolean, how: Choice) {
  const here = both ? undefined : library.data(pkg.utopia.id);
  const back = what.have && what.kind !== "same" && !both && (dataVersionOf(pkg) < dataVersionOf(what.have) || (olderThan(pkg, here) && !olderThan(what.have, here))); // what is here would be too new for it
  if (back || (how.data && how.data !== "ignore" && tooNew(pkg, sent, here))) throw new UserError(noFit(pkg.name));
}
/** Take in something shared, as chosen. Nothing replaces another app without `app`, and data is only kept when `data` says so. Returns where it landed. */
export const receive = ({ pkg, data: sent, why, from, doubt }: Shared, how: Choice = {}) => {
  const what = incoming(pkg, doubt), app = what.kind === "other" ? how.app : undefined;
  if (what.kind === "other" && !app) throw new UserError("You already have an app with {name}'s id: choose Replace or Keep both", { name: pkg.name });
  mustOpen(pkg, sent, what, app === "both", how);
  const id = app === "both" ? what.copy : pkg.utopia.id, data = sent && id === "workflows" ? toReview(sent) : sent;
  if (app === "both") {
    const { signature: _, ...copy } = pkg as Signed; // its signature covered the old id
    library.install({ ...copy, name: `${pkg.name} ${id.slice(pkg.utopia.id.length + 1)}`, utopia: { ...pkg.utopia, id } });
  } else if (what.kind !== "same") {
    library.install(pkg, why ?? (app === "replace" ? "Before a replace" : "Before an update"), how.fold); // keeps the old app and data; refuses to replace a pinned app with another publisher's
    if (app === "replace") library.revoke(id), forgetAllowed(id); // your data stays; the new app asks again
    noteFrom(id, from);
  }
  if (what.kind === "same" && data && (how.data === "add" || how.data === "replace")) library.keep(id, "Before an import"); // a new file was kept above (or there was nothing)
  if (data && how.data === "add") {
    const out = library.change(id, (now) => crdt.union(now, data) as JsonObject);
    if (!out.ok) throw new UserError(out.text);
  }
  if (data && how.data === "replace" && library.save(id, data) === false) throw new UserError("Nothing was saved in {name}: what you had is kept", { name: pkg.name }); // a whole replace
  return id;
};
/** Debounced `probe` for typing: resolves undefined when a newer keystroke came in meanwhile, so the note only follows the last one. */
export const liveProbe = (() => { let n = 0; return async (text: string) => { const me = ++n; await new Promise((r) => setTimeout(r, 250)); return me === n ? probe(text) : undefined; }; })();
