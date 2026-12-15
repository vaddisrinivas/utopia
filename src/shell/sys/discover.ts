import { router } from "expo-router";
import { Platform } from "react-native";
import type { Flow } from "../../../packages/runner/flows";
import { scheduleText, whileOpen } from "../../../packages/runner/schedule";
import app from "../../../apps/system/discover.utopia.json";
import curated from "../../../packages/device/curated.json";
import { EMOJI_GLYPHS } from "../../renderer/emojiGlyphs";
import { looksLikeGlyph } from "../../renderer/glyph";
import { toast } from "../../renderer/ui";
import { catalog as builtin } from "../../../packages/device/bundled";
import { fromAny, library, pickPackage, type Listing } from "../../../packages/device/device";
import { folderOf, folders, moveTo, newFolder } from "../../../packages/device/home";
import { CATEGORIES, categoryOf, connectorAsks, initialData, schedules, type UtopiaPackage } from "../../../packages/runtime/package";
import { parsePack, ruleApps, type Pack } from "../../../packages/device/pack";
import { fingerprint, rev, type Signed } from "../../../packages/sync/sign";
import { fits, hereDevices, label as fitLabel, targetsOf, wontWork } from "../../../packages/device/targets";
import { why } from "../../../packages/runtime/why";
import { byFamily, familyOf } from "../../../packages/device/families";
import { take } from "../incoming";
import { installedGames, paste } from "../../games/store";
import { ops, provide, system } from "../capabilities";

import { w as tw, nm } from "../strings/localize";
import { netFetch } from "../../../packages/net/fetch";
const fetch = netFetch("shell");
declare const require: { context(dir: string, deep: boolean, re: RegExp): { keys(): string[]; (k: string): unknown } };
const BASE = process.env.EXPO_BASE_URL ?? "", web = Platform.OS === "web";
const line = (e: unknown) => String((e as Error)?.message ?? e).split("\n")[0];
const ICON = "shape-outline"; // an app or pack without its own icon, as on home
const n = (k: number, one: "app" | "rule") => (one === "app" ? tw(k === 1 ? "1 app" : "{n} apps", { n: k }) : tw(k === 1 ? "1 rule" : "{n} rules", { n: k }));

/**
 * Discover's order. The published index adds `score` (0 to 100, scripts/score.mts) and `updated` (when its file last changed,
 * Unix seconds) to each listing's `utopia`; another source may have neither, or no category: those read as 0, 0 and "Other".
 */
export type Entry = { p: Listing; cat: string; score: number; updated: number; name: string };
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const byName = new Intl.Collator().compare; // one collator: localeCompare per pair is slow over 1,000 apps
/** Anything listed by a games index (`…/games/<id>/entry.json`, a web game; or an older `…/games/<id>.utopia.json`) is a game, whatever category it names; so is one a person added. */
const isGame = (p: Listing) => /\/games\/[^/]+(\/entry\.json)?$/.test(p.url ?? "") || !!(p.utopia as { game?: boolean }).game;
/** Games added here (not in any index), as listings, so they sit under Games with the catalog's. */
const added = (): Listing[] => installedGames().map(({ id, entry }) => ({ name: entry.name, description: entry.description, utopia: { v: 1, id, icon: "gamepad-variant-outline", category: "Games", game: true }, messages: [] }) as unknown as Listing);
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
const details = (p: Listing) => {
  const k = `${p.utopia.id}@${p.utopia.rev ?? ""}@${p.url ?? ""}`;
  let got = full.get(k);
  if (!got) full.set(k, (got = library.fetchApp(p)));
  got.catch(() => full.delete(k)); // a failed download is tried again, not remembered
  return got;
};
/** Who signed the file, short: the file's own signature when it has one, else "". */
const signedBy = (p: UtopiaPackage) => { const k = (p as Signed).signature?.key; return k ? fingerprint(k) : ""; };
/** Installed apps it reads (`uses`, by name) and installed apps that read it, each name once. Pure: pass `mine` = what's installed. */
export function links(p: UtopiaPackage, mine: UtopiaPackage[]) {
  const id = p.utopia.id, name = (a: string) => nm(mine.find((m) => m.utopia.id === a));
  const reads = [...new Set((p.utopia.uses ?? []).map((u) => name(u.split("/")[0])).filter((x): x is string => !!x))];
  const readBy = [...new Set(mine.filter((m) => m.utopia.id !== id && (m.utopia.uses ?? []).some((u) => u.split("/")[0] === id)).map((m) => nm(m)))];
  return { reads, readBy };
}

/** Where pack rules live. */
const WORKFLOWS = "workflows";
/** On the web the catalog's packs.json (publish.mts checked it against the index); on a phone the packs/ files shipped in the binary. */
const raw = async (): Promise<[unknown, string?][]> => {
  if (web) return ((await (await fetch(`${BASE}/catalog/packs.json`)).json())?.packs ?? []).map((p: unknown) => [p]);
  const ctx = require.context("../../../packs", false, /\.pack\.json$/);
  return ctx.keys().map((k) => [ctx(k), k.replace(/^.*\/|\.pack\.json$/g, "")]);
};
let packList: Promise<Pack[]> | undefined;
/** The packs Discover offers. One that doesn't read is left out; none at all is an empty row, never an error. */
export const packs = () => (packList ??= raw().catch(() => []).then((ps) => ps.flatMap(([p, id]) => { try { return [parsePack(p, id).pack]; } catch { return []; } })));
const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
/** Your folder with the pack's folder name, if you have one: getting a pack again (or another pack naming it) files into it. */
const folderFor = (k: Pack) => folders().find((f) => key(f.name) === key(k.folder));

/** What getting a pack did: ids got now, ids you had, things skipped (in words), rules added. */
export type Got = { pack: Pack; got: string[]; had: string[]; skipped: string[]; rules: number; folder?: string };
/**
 * Gets a pack: each app the way one Get does (its full file, checked against its listing, the publisher pin), files the pack's apps
 * in its folder (yours of that name if you have one), and adds its rules to Workflows switched off (Workflows too, if you lack it).
 * Grants nothing: each app asks for what it needs when you first open it, and a rule runs only once you turn it on and allow its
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
      const w = by.has(id) ? tw("couldn't get it: {why}", { why: line(e).replace(/\.$/, "") }) : tw("it isn't in Discover");
      g.skipped.push(id === WORKFLOWS && !k.apps.includes(id) ? `its rules (they live in Workflows: ${w})` : `${name(id)} (${w})`);
    }
  });
  const mine = folderFor(k), filed = k.apps.filter((id) => library.get(id) && [undefined, mine?.id].includes(folderOf(id)?.id)); // an app you already filed stays in your folder
  if (filed.length) g.folder = mine ? (filed.forEach((id) => mine.apps.includes(id) || moveTo(id, mine.id)), mine.name) : (newFolder(k.folder, ...filed), k.folder);
  const wf = library.get(WORKFLOWS);
  if (wf && k.rules.length) {
    const d = library.data(WORKFLOWS) ?? initialData(wf), have = ((d.flows ?? []) as Flow[]).filter(Boolean), ids = new Set(have.map((f) => f.id));
    const add = k.rules.flatMap((r): Flow[] => {
      const id = `pack:${k.id}:${r.id}`, gone = ruleApps(r).find((a) => !library.get(a));
      if (ids.has(id)) return [];
      if (gone) return (g.skipped.push(`the rule "${r.name || r.id}" (it needs ${name(gone)})`), []);
      return [{ ...r, id, enabled: false }];
    });
    if (add.length) library.save(WORKFLOWS, { ...d, flows: [...have, ...add] });
    g.rules = add.length;
  }
  return g;
}
/** A rule in words, for the pack's sheet. */
const ruleText = (r: Flow, name: (id: string) => string) => {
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

// What the screen holds between ops: the catalog, packs and publisher (read on open), the open sheet, and a failure shown where it happened.
let shipped: Listing[] = [], bundles: Pack[] = [], pub = "", loaded = false, seen = "";
let about: { p: Listing; file?: UtopiaPackage; bad?: boolean } | null = null, pack: Pack | null = null, fail: { at: string; msg: string } | null = null;
let pubAsk: Promise<string> | undefined;
/** The fingerprint the web catalog's index says signs it (the index entries themselves carry none). */
const indexPublisher = () => (pubAsk ??= !web ? Promise.resolve("") : fetch(`${BASE}/catalog/index.json`).then((r) => r.json()).then((j) => (typeof j?.publisher === "string" ? j.publisher : "")).catch(() => ""));
/** Installed apps by revision: what tells Get, Open and Update apart. */
const installed = () => new Map(library.all().map((p) => [p.utopia.id, rev(p)]));
const sig = () => [...installed()].join();
/** Installed apps changed since Discover last looked (one got from a file or link, one removed): the route opens it afresh. */
export const stale = () => seen !== "" && seen !== sig();
/** ADR 0027: Discover browses the curated thirty (and the tools, listed apart); a search reaches every app. */
const CURATED = new Set(curated.ids);
const browsed = (e: Entry) => CURATED.has(e.p.utopia.id) || e.p.utopia.id.startsWith("tool-");
const ranked = () => rank([...new Map([...shipped, ...library.repo(), ...added()].map((p) => [p.utopia.id, p])).values()]);
const find = (id: unknown) => ranked().find((e) => e.p.utopia.id === id)?.p;
const label = (p: Listing, mine = installed()) => { const have = mine.get(p.utopia.id); return have === undefined ? "Get" : have === rev(p) ? "Open" : "Update"; };
const say = (at: string) => (fail?.at === at ? [{ msg: fail.msg }] : []);
/** Gets it (if it isn't here or is older) and opens it. A failure is toasted where you are and stays at the top of the list. */
const open = async (p: Listing) => {
  fail = null;
  try {
    if (label(p) !== "Open") library.install(await details(p));
    router.push({ pathname: "/app/[id]", params: { id: p.utopia.id } });
  } catch (e) {
    fail = { at: "app", msg: tw("Couldn't get {name}: {p2}", { name: p.name, p2: line(e) }) };
    toast(fail.msg);
  }
};
/** One row's fields: only what a search should match (name, description) and what the row shows (its id, icon). */
const THERE = "\u2713"; // a row's `works` when this device is one the app is for: a mark no search matches
/** A pack's mark: an icon of the set; an older pack's emoji is drawn as the icon that says the same (emojiGlyphs.ts), never as a platform emoji. */
const mark = (i?: string): string => (!i ? ICON : looksLikeGlyph(i) ? i : EMOJI_GLYPHS[(i as string).replace(/[\uFE0F\u20E3]/gu, "")] ?? ICON);
const row = (e: Entry) => ({ id: e.p.utopia.id, family: familyOf(e.p).id, fit: fitLabel(targetsOf(e.p)), works: fits(targetsOf(e.p), hereDevices()) ? THERE : "", name: e.name, score: e.score, updated: e.updated, description: e.p.description ?? "", icon: e.p.utopia.icon ?? ICON, color: e.p.utopia.color ?? "" });
const lines = (title: string, texts: string[], note?: string) => (texts.length ? [{ title, lines: [...texts, ...(note ? [note] : [])].map((text) => ({ text })) }] : []);

/** What an app you don't have would like, before you get it. The index entry shows at once; hosts and links come with the full file. */
const sheet = ({ p, file, bad }: NonNullable<typeof about>) => {
  const u = (file ?? p).utopia, lk = file ? links(file, library.all()) : null, runs = schedules(file ?? p), perms = u.permissions ?? [];
  const asks = [
    ...(perms.length ? perms.map((x) => `• ${why(x)}`) : [tw("Nothing: it only uses what you type into it.")]),
    ...(file ? (file.utopia.hosts?.length ? [tw("• Load content from {hosts}", { hosts: file.utopia.hosts.join(", ") })] : []) : bad ? [] : [tw("Checking its web hosts and links…")]),
    ...(file ? connectorAsks(file.utopia).map((c) => tw("• Use your {c} account (you connect it in Settings → Connections)", { c })) : []),
  ];
  const linked = lk ? [...(lk.reads.length ? [tw("Reads: {keys}", { keys: lk.reads.join(", ") })] : []), ...(lk.readBy.length ? [tw("Read by: {apps}", { apps: lk.readBy.join(", ") })] : [])] : [];
  const key = (file && signedBy(file)) || signedBy(p) || pub, here = hereDevices(), wont = wontWork(file ?? p, here); // what won't work on this device: said plainly, never a block
  const fit = [fitLabel(targetsOf(file ?? p)), ...wont];
  return {
    icon: u.icon ?? ICON, color: u.color ?? "", name: nm(p), category: u.category ?? "", description: p.description ?? "",
    sections: [...lines("It would like", asks), ...lines("On this device", fit.map((x) => `• ${x}`)), ...lines("Runs on its own", runs.map((x) => `• ${scheduleText(x)}`), whileOpen()), ...(lk ? lines("Links to your apps", linked.length ? linked : [tw("None of your apps.")]) : [])],
    bad: bad ? [{ msg: tw("Couldn't load the full details. This is what the listing says; Get tries the download again.") }] : [],
    publisher: key ? `Publisher ${key}` : "Publisher not shown",
  };
};
/** A pack before you get it: each app and what it asks for, the folder they go in, and its rules, which arrive switched off. */
const packSheet = (k: Pack) => {
  const by = new Map(ranked().map((e) => [e.p.utopia.id, e.p])), name = (id: string) => nm(library.get(id) ?? by.get(id), id), mine = folderFor(k);
  const wf = k.rules.length > 0 && !k.apps.includes(WORKFLOWS) && !library.get(WORKFLOWS); // the rules' home comes too
  return {
    icon: mark(k.icon), name: k.name, sub: tw("Pack · {length} apps", { length: k.apps.length }), description: k.description ?? "",
    apps: [...k.apps, ...(wf ? [WORKFLOWS] : [])].map((id) => {
      const p = library.get(id) ?? by.get(id), asks = (p?.utopia.permissions ?? []).map((x) => why(x));
      return { icon: p?.utopia.icon ?? ICON, color: p?.utopia.color ?? "", name: `${p ? nm(p) : id}${id === WORKFLOWS && wf ? ", for the rules" : ""}`, sub: library.get(id) ? tw("You have it") : !p ? tw("Not in Discover, so it's skipped") : asks.length ? asks.join(", ") : tw("Asks for nothing") };
    }),
    folder: mine ? `Into your ${mine.name} folder.` : `A new folder on your home screen: ${k.folder}.`,
    rules: lines("Rules, off until you turn them on", k.rules.map((r) => `• ${ruleText(r, name)}`), "A rule runs once you turn it on in Workflows and allow its apps in Your data."),
  };
};

let asked = "", askedCat = "";
/** What the route was opened with (`?q=`): the search starts there. */
export const opening = (q: string, cat = "") => void ((asked = q), (askedCat = cat)); // `?cat=Games` opens on that category

/** Discover: every app you can get, the built-in catalog plus your app sources, best first. A source's newer copy of an installed app is an update. */
provide("discover", "Every app you can get, the built-in catalog plus your app sources, best first: categories, shelves, families, packs, and the open app or pack sheet", () => {
  const all = ranked(), mine = installed(), apps = all.filter((e) => !e.p.utopia.id.startsWith("tool-")), groups = ["All", ...[...CATEGORIES, "Other"].filter((c) => all.some((e) => e.cat === c))]; // a category with nothing in it gets no chip
  seen = sig();
  const cats = groups.map((id) => {
    const every = id === "All" ? apps : all.filter((e) => e.cat === id), es = id === "Games" ? every : every.filter(browsed), f = fresh(es); // Games lists every game it has (none are curated), so its chip counts what it shows
    return { id, head: id === "All" ? tw("All apps") : tw(id), apps: es.map(row), all: every.map(row), shelf: f.length ? [{ list: f.map(row) }] : [] };
  });
  return {
    loaded, cats,
    // the store front: a shelf per category, its top apps, games first (Discover's "All" with no search)
    rows: cats.filter((k) => k.id !== "All" && k.id !== "Tools" && k.apps.length).sort((a, b) => Number(b.id === "Games") - Number(a.id === "Games")).map((k) => ({ id: k.id, title: k.head, list: k.apps.slice(0, 12) })),
    // the same apps by what they are for (tasks, money, health…): a second row of chips that narrows whatever the category shows
    fits: [{ value: "", label: tw("Any device") }, { value: THERE, label: tw("Works on this device") }],
    families: [{ value: "", label: tw("All families") }, ...byFamily(apps.map((e) => e.p)).map(({ family, apps }) => ({ value: family.id, label: `${tw(family.label)} · ${apps.length}` }))],
    // a chip's count (while searching) follows the search: the runtime counts it, as it filters the list
    chips: groups.flatMap((id, i) => (id === "Tools" ? [] : [{ value: id, label: { "@call": "if", args: { condition: { "@call": "isEmpty", args: { value: { "@path": "/q" } } }, then: tw(id), else: { "@call": "concat", args: { values: [tw(id), " · ", { "@call": "count", args: { list: { "@call": "if", args: { condition: { "@call": "isEmpty", args: { value: { "@path": "/q" } } }, then: { "@path": `/$sys/discover/cats/${i}/apps` }, else: { "@path": `/$sys/discover/cats/${i}/all` } } }, search: { "@path": "/q" } } }] } } } } }])), // categories only: a count shows while searching, where it says how many matched; Tools are their own place (a button beside Scan)
    mine: all.flatMap(({ p }) => (mine.has(p.utopia.id) ? [{ id: p.utopia.id, label: label(p, mine) }] : [])),
    packs: bundles.length ? [{ list: bundles.map((k) => ({ id: k.id, name: tw(k.name), icon: mark(k.icon), description: tw(k.description ?? ""), count: tw("{length} apps", { length: k.apps.length }) })) }] : [],
    about: about ? [sheet(about)] : [], pack: pack ? [packSheet(pack)] : [],
    fail: Object.fromEntries(["file", "link", "packs", "app"].map((at) => [at, say(at)])),
  };
}, {
  reset: () => void ((about = null), (pack = null), (fail = null)), // a sheet or a failed get from the last visit stays behind
  warm: () => (loaded ? undefined : Promise.all([builtin().then((s) => void (shipped = s)), packs().then((k) => void (bundles = k)), indexPublisher().then((x) => void (pub = x))]).then(() => void (loaded = true))),
});
ops("discover", {
  pick: ["A row or card: an app you have opens at once, a game opens its own screen, one you don't have shows its sheet (returns \"app\")", "id:string", async (a) => {
    const p = find(a.id);
    if (!p) return "";
    if (isGame(p)) return void router.push({ pathname: "/game/[id]", params: { id: p.utopia.id, ...(p.url ? { url: p.url } : {}) } }); // a web game: its own permission screen, then the sealed frame (src/games)
    if (label(p) !== "Get") return void (await open(p));
    fail = null;
    about = { p };
    return "app";
  }, "string"],
  load: ["Download the open sheet's full file and publisher", "", async () => {
    const at = about;
    if (!at) return;
    await details(at.p).then((f) => void (at.file = f), () => void (at.bad = true));
  }],
  get: ["Get the app on the open sheet (or update it) and open it", "", async () => { const p = about?.p; about = null; if (p) await open(p); }],
  close: ["Close the open sheet", "", () => void ((about = pack = null), (fail = null))],
  showPack: ["Open a pack's sheet", "id:string", (a) => void (pack = bundles.find((k) => k.id === a.id) ?? null)],
  getPack: ["Get the open pack: its apps, its folder and its rules (switched off)", "", async () => {
    const k = pack;
    if (!k) return;
    pack = fail = null;
    toast(tw("Getting {name}…", { name: k.name }));
    try {
      const { done, problem } = told(await getPack(k, ranked().map((e) => e.p)));
      toast(done ?? "");
      if (problem) fail = { at: "packs", msg: problem };
    } catch (e) {
      toast("");
      fail = { at: "packs", msg: tw("Couldn't get {name}: {p2}", { name: k.name, p2: line(e) }) };
    }
  }],
  file: ["Pick an app file from this device", "", async () => {
    fail = null;
    try {
      const p = await pickPackage();
      if (p) take({ pkg: p }); // a file can be another app under an id you have: asked on /open
    } catch (e) {
      fail = { at: "file", msg: line(e) };
    }
  }],
  paste: ["Add an app from a share link, the address of an app file, the app's JSON or YAML, or a game's JSON entry", "link:string", async (a) => {
    fail = null;
    try {
      const text = String(a.link ?? "");
      if (/^\s*\{[\s\S]*"commit"/.test(text)) return void router.push({ pathname: "/game/[id]", params: { id: paste(text) } }); // "Add a game": a pasted JSON entry
      take(await fromAny(text));
    } catch (e) {
      fail = { at: "link", msg: /^This link|signed|publisher|^That address|^Not JSON|^That isn't a (usable )?game/.test((e as Error).message) ? (e as Error).message : tw("That isn't a Utopia app") };
    }
  }],
  scan: ["Open the QR scanner", "", () => router.push("/scan")],
});
export const discover = system("discover", app, () => ({ q: asked, was: asked, ...(askedCat && { cat: askedCat }) })); // a new search (from empty) goes back to All
