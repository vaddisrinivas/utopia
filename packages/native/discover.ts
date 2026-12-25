// Discover's catalog logic (moved out of the shell by ADR 0079): the order of the listings, "New and updated", links between apps, the packs on offer and
// Get pack. Pure of screens: src/shell/sys/discover.ts keeps the screen state, the sheets and the ops.
import { Platform } from "react-native";
import { netFetch } from "@utopia/net/fetch";
import type { Flow } from "@utopia/runner/flows";
import { library } from "@utopia/util/libraryPort";
import { type Listing } from "@utopia/device/device";
import { folderOf, folders, moveTo, newFolder } from "@utopia/device/home";
import { categoryOf, initialData, type UtopiaPackage } from "@utopia/runtime/package";
import { parsePack, ruleApps, type Pack } from "./pack";
import { howToFix } from "@utopia/util/failure";
import { fingerprint, type Signed } from "@utopia/spec/sign";
import { w as tw, nm } from "@utopia/util/say";

const fetch = netFetch("shell");
declare const require: { context(dir: string, deep: boolean, re: RegExp): { keys(): string[]; (k: string): unknown } };
const BASE = process.env.EXPO_BASE_URL ?? "", web = Platform.OS === "web";
export const n = (k: number, one: "app" | "rule") => (one === "app" ? tw(k === 1 ? "1 app" : "{n} apps", { n: k }) : tw(k === 1 ? "1 rule" : "{n} rules", { n: k }));
/**
 * Discover's order. The published index adds `score` (0 to 100, scripts/score.mts) and `updated` (when its file last changed,
 * Unix seconds) to each listing's `utopia`; another source may have neither, or no category: those read as 0, 0 and "Other".
 */
export type Entry = { p: Listing; cat: string; score: number; updated: number; name: string };
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const byName = new Intl.Collator().compare; // one collator: localeCompare per pair is slow over 1,000 apps
/** Anything listed by a games index (`…/games/<id>/entry.json`, a web game; or an older `…/games/<id>.utopia.json`) is a game, whatever category it names; so is one a person added. */
export const isGame = (p: Listing) => /\/games\/[^/]+(\/entry\.json)?$/.test(p.url ?? "") || !!(p.utopia as { game?: boolean }).game;
/** Best first: score, then name. */
export const rank = (ps: Listing[]): Entry[] => ps.map((p) => {
  const u = p.utopia as { score?: unknown; updated?: unknown };
  return { p, cat: isGame(p) ? "Games" : categoryOf(p), score: num(u.score), updated: num(u.updated), name: nm(p, p.utopia.id) };
}).sort((a, b) => b.score - a.score || byName(a.name, b.name));
/**
 * New and updated: the most recently changed, newest first. A date most of them share is a bulk change (the first import,
 * a reformat, a shallow clone that dates every file alike), not news: those are left out, so with no dates there's no row.
 */
export const fresh = (es: Entry[], max = 12) => {
  const dated = es.filter((e) => e.updated > 0), k = new Map<number, number>();
  for (const e of dated) k.set(e.updated, (k.get(e.updated) ?? 0) + 1);
  const bulk = [...k].find(([, c]) => c * 2 > dated.length)?.[0];
  return dated.filter((e) => e.updated !== bulk).sort((a, b) => b.updated - a.updated || b.score - a.score || byName(a.name, b.name)).slice(0, max);
};

const full = new Map<string, Promise<UtopiaPackage>>();
/** The whole file behind a listing, downloaded once: the sheet reads its hosts and links, and Get installs that same copy. */
export const details = (p: Listing) => {
  const k = `${p.utopia.id}@${p.utopia.rev ?? ""}@${p.url ?? ""}`;
  let got = full.get(k);
  if (!got) full.set(k, (got = library.fetchApp(p)));
  got.catch(() => full.delete(k)); // a failed download is tried again, not remembered
  return got;
};
/** Whose a listing or file is: the key that signed its index (library.refresh checked it), or a whole file's own (checked as it is installed). "" when neither: a card's other claims count for nothing. */
export const keyFor = (p: Listing) => { const key = p.url ? p.by : (p as Signed).signature?.key; return typeof key === "string" ? key : ""; };
/** Who signed the file, short: the file's own signature when it has one, else "". */
export const signedBy = (p: UtopiaPackage) => { const k = (p as Signed).signature?.key; return k ? fingerprint(k) : ""; };
/** Installed apps it reads (`uses`, by name) and installed apps that read it, each name once. Pure: pass `mine` = what's installed. */
export function links(p: UtopiaPackage, mine: UtopiaPackage[]) {
  const id = p.utopia.id, name = (a: string) => nm(mine.find((m) => m.utopia.id === a));
  const reads = [...new Set((p.utopia.uses ?? []).map((u) => name(u.split("/")[0])).filter((x): x is string => !!x))];
  const readBy = [...new Set(mine.filter((m) => m.utopia.id !== id && (m.utopia.uses ?? []).some((u) => u.split("/")[0] === id)).map((m) => nm(m)))];
  return { reads, readBy };
}

/** Where pack rules live. */
export const WORKFLOWS = "workflows";
/** On the web the catalog's packs.json (publish.mts checked it against the index); on a phone the packs/ files shipped in the binary. */
const raw = async (): Promise<[unknown, string?][]> => {
  if (web) return ((await (await fetch(`${BASE}/catalog/packs.json`)).json())?.packs ?? []).map((p: unknown) => [p]);
  const ctx = require.context("../../packs", false, /\.pack\.json$/);
  return ctx.keys().map((k) => [ctx(k), k.replace(/^.*\/|\.pack\.json$/g, "")]);
};
let packList: Promise<Pack[]> | undefined;
/** The packs Discover offers. One that doesn't read is left out; none at all is an empty row, never an error. */
export const packs = () => (packList ??= raw().catch(() => []).then((ps) => ps.flatMap(([p, id]) => { try { return [parsePack(p, id).pack]; } catch { return []; } })));
const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
/** Your folder with the pack's folder name, if you have one: getting a pack again (or another pack naming it) files into it. */
export const folderFor = (k: Pack) => folders().find((f) => key(f.name) === key(k.folder));

/** What getting a pack did: ids got now, ids you had, things skipped (in words), rules added. */
export type Got = { pack: Pack; got: string[]; had: string[]; skipped: string[]; rules: number; folder?: string };
/**
 * Gets a pack: each app the way one Get does (its full file, checked against its listing, the publisher pin), files the pack's apps
 * in its folder (yours of that name if you have one), and adds its rules to Workflows switched off (Workflows too, if you lack it).
 * Grants nothing: each app asks for what it needs when you first open it, and a rule runs only once you turn it on, approve it and allow its
 * apps in Your data. Apps you have stay as they are. Getting it again files and adds nothing twice.
 */
export async function getPack(k: Pack, listings: Listing[]): Promise<Got> {
  const by = new Map(listings.map((p) => [p.utopia.id, p])), name = (id: string) => nm(library.get(id) ?? by.get(id), id);
  const want = [...k.apps, ...(k.rules.length && !k.apps.includes(WORKFLOWS) ? [WORKFLOWS] : [])], g: Got = { pack: k, got: [], had: [], skipped: [], rules: 0 };
  // downloads at once, installs one by one: a refused file skips that app, not the pack
  const files = await Promise.allSettled(want.map((id) => (library.get(id) ? Promise.resolve(null) : by.has(id) ? details(by.get(id)!) : Promise.reject(new Error(tw("it isn't in Discover"))))));
  want.forEach((id, i) => {
    const f = files[i];
    if (library.get(id)) return void (k.apps.includes(id) && g.had.push(id));
    try {
      if (f.status === "rejected") throw f.reason;
      library.install(f.value!);
      g.got.push(id);
    } catch (e) {
      const w = by.has(id) ? tw("couldn't get it: {why}", { why: howToFix(e).replace(/\.$/, "") }) : tw("it isn't in Discover");
      g.skipped.push(id === WORKFLOWS && !k.apps.includes(id) ? `its rules (they live in Workflows: ${w})` : `${name(id)} (${w})`);
    }
  });
  const mine = folderFor(k), filed = k.apps.filter((id) => library.get(id) && [undefined, mine?.id].includes(folderOf(id)?.id)); // an app you already filed stays in your folder
  if (filed.length) g.folder = mine ? (filed.forEach((id) => mine.apps.includes(id) || moveTo(id, mine.id)), mine.name) : (newFolder(k.folder, ...filed), k.folder);
  const wf = library.get(WORKFLOWS);
  if (wf && k.rules.length) {
    let add: Flow[] = [];
    const out = library.change(WORKFLOWS, (d) => {
      const have = ((d.flows ?? []) as unknown as Flow[]).filter(Boolean), ids = new Set(have.map((f) => f.id));
      add = k.rules.flatMap((r): Flow[] => {
        const id = `pack:${k.id}:${r.id}`, gone = ruleApps(r).find((a) => !library.get(a));
        if (ids.has(id)) return [];
        if (gone) return (g.skipped.push(`the rule "${r.name || r.id}" (it needs ${name(gone)})`), []);
        return [{ ...r, id, enabled: false, from: "catalog" }];
      });
      if (add.length) return { flows: [...have, ...add] as never };
    }, () => initialData(wf));
    if (out.ok) g.rules = add.length;
    else g.skipped.push(`its rules (${out.text})`);
  }
  return g;
}
/** A rule in words, for the pack's sheet. */
export const ruleText = (r: Flow, name: (id: string) => string) => {
  const [from, to] = [r.on, r.then].map((x) => name(String(x ?? "").split("/")[0]));
  return `${r.name ? `${r.name}: ` : ""}${tw(r.then === "notify" ? "when {from} gets a new item, notify you" : r.then === "speak" ? "when {from} gets a new item, read it aloud" : "when {from} gets a new item, add one to {to}", { from, to })}`;
};
/** What to say after: `done` for a toast, `problem` for a banner that stays until you've read it. */
export function told(g: Got): { done?: string; problem?: string } {
  const apps = g.got.filter((id) => g.pack.apps.includes(id)).length + g.had.length;
  const done = apps ? `${g.got.length || g.rules ? tw("Got {name}", { name: g.pack.name }) : tw("You already have {name}", { name: g.pack.name })}: ${n(apps, "app")}${g.folder ? ` ${tw("in {folder}", { folder: g.folder })}` : ""}${g.rules ? `, ${tw(g.rules === 1 ? "{rules} in Workflows, off until you turn it on" : "{rules} in Workflows, off until you turn them on", { rules: n(g.rules, "rule") })}` : ""}` : undefined;
  const problem = g.skipped.length ? `${apps ? "Skipped" : `Couldn't get ${g.pack.name}`}: ${g.skipped.join("; ")}.` : undefined;
  return { done, problem };
}

