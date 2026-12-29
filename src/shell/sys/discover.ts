import { router } from "expo-router";
import { Platform } from "react-native";
import { scheduleText, whileOpen } from "@utopia/runner/schedule";
import curated from "@utopia/device/curated.json";
import { EMOJI_GLYPHS } from "@utopia/ui/emojiGlyphs";
import { looksLikeGlyph } from "@utopia/ui/glyph";
import { toast } from "@utopia/core/ui";
import { acceptAssistant } from "@utopia/ai/layers";
import { asked as askedBy } from "../Consent";
import { catalog as builtin } from "@utopia/runtime/bundled";
import { cameFrom, noteFrom, readSource, library, pickPackage, liveProbe, type Listing, type Probe } from "@utopia/device/device";
import { CATEGORIES, permsAsked, schedules, type UtopiaPackage } from "@utopia/runtime/package";
import type { Pack } from "@utopia/native/pack";
import { fingerprint, follows, olderThanHere, rev, sameAsOneOf, type Signed } from "@utopia/spec/sign";
import { PUBLISHER, takesOver } from "@utopia/runtime/toolload";
import { fits, hereDevices, label as fitLabel, notOnLine, targetsOf, wontWork } from "@utopia/runtime/targets";
import { why } from "@utopia/runtime/why";
import { byFamily, familyOf } from "@utopia/device/families";
import { take } from "../incoming";
import { installedGames, paste } from "../../games/store";
import { ops, provide, system } from "../capabilities";
import { yours } from "@utopia/device/shipped";
import { howToFix } from "@utopia/util/failure";
import { details, fresh, getPack, isGame, keyFor, links, packs, rank, ruleText, told, WORKFLOWS, folderFor, type Entry } from "@utopia/native/discover";

import { localize, w as tw, nm, said } from "../strings/localize";
import { refused } from "./doctor";
import { netFetch } from "@utopia/net/fetch";
import { lazyApp } from "./kit";
const app = lazyApp("discover");
const fetch = netFetch("shell");
declare const require: { context(dir: string, deep: boolean, re: RegExp): { keys(): string[]; (k: string): unknown } };
const BASE = process.env.EXPO_BASE_URL ?? "", web = Platform.OS === "web";
const ICON = "shape-outline"; // an app or pack without its own icon, as on home

/** Games added here (not in any index), as listings, so they sit under Games with the catalog's. */
const added = (): Listing[] => installedGames().map(({ id, entry }) => ({ name: entry.name, description: entry.description, utopia: { v: 1, id, icon: "gamepad-variant-outline", category: "Games", game: true }, messages: [] }) as unknown as Listing);
// What the screen holds between ops: the catalog, packs and publisher (read on open), the open sheet, and a failure shown where it happened.
let shipped: Listing[] = [], builtIn = new Set<string>(), bundles: Pack[] = [], pub = "", loaded = false, seen = "";
let about: { p: Listing; file?: UtopiaPackage; bad?: boolean } | null = null, pack: Pack | null = null, fail: { at: string; msg: string } | null = null;
let pubAsk: Promise<string> | undefined, live: Probe | null = null;
/** The fingerprint the web catalog's index says signs it (the index entries themselves carry none). */
const indexPublisher = () => (pubAsk ??= !web ? Promise.resolve("") : fetch(`${BASE}/catalog/index.json`).then((r) => r.json()).then((j) => (typeof j?.publisher === "string" ? j.publisher : "")).catch(() => ""));
/** Installed apps by revision: what tells Get, Open and Update apart. */
const installed = () => new Map(library.all().map((p) => [p.utopia.id, rev(p)]));
const sig = () => [...installed()].join();
/** Installed apps changed since Discover last looked (one got from a file or link, one removed): the route opens it afresh. */
export const stale = () => seen !== "" && seen !== sig();
/** ADR 0187: Discover puts the kept apps in front (and the tools, listed apart); the rest are under one entry, and a search finds them after the kept ones. */
const KEPT = new Set(Object.keys(curated.ids));
const browsed = (p: Listing) => !KEPT.size || KEPT.has(p.utopia.id) || p.utopia.id.startsWith("tool-"); // an empty list browses every app
/**
 * A source's listing on the id of an app that didn't come from it stands beside that app, as one you can get: another publisher's, or an unsigned one unless
 * the app is known to be from that very listing. On the id of a built-in app that isn't here, only this build's own publisher takes the
 * built-in one's place. An app pinned to a publisher takes nobody else's file, so there an unsigned listing is refused as it is installed.
 */
const strange = (id: string, p: Listing) => { const key = keyFor(p); return key ? !!takesOver(id, key) : library.signer(id) ? builtIn.has(id) : !cameFrom(id, p.url); };
const apart = (p: Listing) => {
  if (shipped.includes(p)) return false;
  const id = p.utopia.id, have = library.get(id);
  if (isGame(p)) return (!!have || builtIn.has(id)) && !installedGames().some((g) => g.id === id); // it opens in its own frame, never over an app; one you added keeps its row
  return have ? strange(id, p) && rev(have) !== rev(p) : builtIn.has(id) && !follows(PUBLISHER, keyFor(p));
};
/** Ours to vouch for: a kept app that is the build's own, not another publisher's on its id. A game has its own list and checks. */
const tested = (p: Listing) => isGame(p) || (browsed(p) && !apart(p)), note = (p: Listing) => (tested(p) ? [] : [{ text: tw("We don't test this app, so parts of it may not work.") }]);
/** Who publishes it; the web index's signer only for its own listings. */
const by = (p: Listing, file?: UtopiaPackage) => { const key = (file && keyFor(file)) || keyFor(p), short = key ? fingerprint(key) : shipped.includes(p) ? pub : ""; return short ? tw("Publisher {key}", { key: short }) : tw("Publisher not shown"); };
const rowId = (p: Listing) => (apart(p) ? `${p.utopia.id}@${keyFor(p) || p.url || ""}` : p.utopia.id);
const ranked = () => rank([...new Map([...shipped, ...library.repo(), ...added()].map((p) => [rowId(p), p])).values()]);
const find = (id: unknown) => ranked().find((e) => rowId(e.p) === id)?.p;
const label = (p: Listing, mine = installed()) => {
  const have = apart(p) ? undefined : mine.get(p.utopia.id);
  return have === undefined ? "Get" : have === rev(p) ? "Open" : "Update";
};
const say = (at: string) => (fail?.at === at ? [{ msg: fail.msg }] : []);
/** A source's copy for a pinned app that may be older than what is here: it was here before, its date is earlier, or it is from elsewhere and can't be told apart. */
const mayBeOlder = (p: Listing, file: UtopiaPackage, from?: string) => {
  const id = p.utopia.id;
  return !shipped.includes(p) && !!library.signer(id) && (olderThanHere(library.get(id), library.history(id).map((k) => k.pkg), file) || (!cameFrom(id, from) && (!keyFor(p) || !loaded || builtIn.has(id))));
};
/** Gets it (if it isn't here or is older) and opens it. A failure is toasted where you are and stays at the top of the list. */
const open = async (p: Listing, shown?: UtopiaPackage) => {
  fail = null;
  try {
    if (label(p) !== "Open") {
      const file = await details(p), from = shipped.includes(p) ? undefined : p.url;
      const doubt = mayBeOlder(p, file, from);
      if (doubt || apart(p) || takesOver(p.utopia.id, (file as Signed).signature?.key) || (await yours(file, from))) return take({ pkg: file, from, doubt }); // another publisher's, one's own, or maybe older: /open asks, and a Replace asks for the permissions again
      library.install(file, undefined, shipped.includes(p)); // only the build's own files may take over another app unasked
      noteFrom(p.utopia.id, from);
    }
    if (shown) allow(p.utopia.id, shown);
    router.push({ pathname: "/app/[id]", params: { id: p.utopia.id } });
  } catch (e) {
    fail = { at: "app", msg: tw("Couldn't get {name}: {p2}", { name: p.name, p2: howToFix(e) }) };
    toast(fail.msg);
  }
};
/** Get on a sheet that listed everything is the yes: allowed exactly as listed, only for that very file. Otherwise the consent screen asks. */
const allow = (id: string, shown: UtopiaPackage) => {
  const got = library.get(id);
  if (!got || !sameAsOneOf([shown], got) || library.stolen(id)) return;
  library.grant(id);
  if ((got.utopia as { assistant?: unknown }).assistant) acceptAssistant(id);
};
/** One row's fields: only what a search should match (name, description) and what the row shows (its id, icon). */
const THERE = "\u2713"; // a row's `works` when this device is one the app is for: a mark no search matches
/** A pack's mark: an icon of the set; an older pack's emoji is drawn as the icon that says the same (emojiGlyphs.ts), never as a platform emoji. */
const mark = (i?: string): string => (!i ? ICON : looksLikeGlyph(i) ? i : EMOJI_GLYPHS[(i as string).replace(/[\uFE0F\u20E3]/gu, "")] ?? ICON);
const row = (e: Entry) => ({ id: rowId(e.p), tested: Number(tested(e.p)), family: familyOf(e.p).id, fit: fitLabel(targetsOf(e.p)), works: fits(targetsOf(e.p), hereDevices()) ? THERE : "", name: e.name, score: e.score, updated: e.updated, description: apart(e.p) ? `${by(e.p)}. ${e.p.description ?? ""}` : e.p.description ?? "", icon: e.p.utopia.icon ?? ICON, color: e.p.utopia.color ?? "" });
const lines = (title: string, texts: string[], note?: string) => (texts.length ? [{ title, lines: [...texts, ...(note ? [note] : [])].map((text) => ({ text })) }] : []);

/** What an app you don't have would like, before you get it. The index entry shows at once; hosts and links come with the full file. */
const sheet = ({ p, file, bad }: NonNullable<typeof about>) => {
  const u = (file ?? p).utopia, lk = file ? links(file, library.all()) : null, runs = schedules(file ?? p), perms = u.permissions ?? [];
  const running = runs.map((x) => scheduleText(x));
  const all = file ? askedBy(localize(file)).filter((l) => !running.includes(l)).map((l) => `• ${l}`) : []; // the consent screen's own lines: what Get then allows
  const asks = file
    ? (all.length ? all : [tw("Nothing: it only uses what you type into it.")])
    : [...(perms.length ? perms.map((x) => `• ${why(x)}`) : [tw("Nothing: it only uses what you type into it.")]), ...(bad ? [] : [tw("Checking its web hosts and links…")])];
  const linked = lk ? [...(lk.reads.length ? [tw("Reads: {keys}", { keys: lk.reads.join(", ") })] : []), ...(lk.readBy.length ? [tw("Read by: {apps}", { apps: lk.readBy.join(", ") })] : [])] : [];
  const here = hereDevices(), wont = wontWork(file ?? p, here); // what won't work on this device: said plainly, never a block
  const fit = [fitLabel(targetsOf(file ?? p)), notOnLine(targetsOf(file ?? p)), ...wont].filter(Boolean);
  return {
    icon: u.icon ?? ICON, color: u.color ?? "", name: nm(p), category: u.category ?? "", description: p.description ?? "",
    sections: [...lines(tw("It would like"), asks), ...lines(tw("On this device"), fit.map((x) => `• ${x}`)), ...lines(tw("Runs on its own"), running.map((x) => `• ${x}`), whileOpen()), ...(lk ? lines(tw("Links to your apps"), linked.length ? linked : [tw("None of your apps.")]) : [])],
    bad: bad ? [{ msg: tw("Couldn't load the full details. This is what the listing says; Get tries the download again.") }] : [],
    get: !apart(p) && (all.length || running.length) ? tw("Allow & open") : tw("Get"),
    publisher: by(p, file),
    untested: note(p),
  };
};
/** A pack before you get it: each app and what it asks for, the folder they go in, and its rules, which arrive switched off. */
const packSheet = (k: Pack) => {
  const by = new Map(shipped.map((p) => [p.utopia.id, p])), name = (id: string) => nm(library.get(id) ?? by.get(id), id), mine = folderFor(k);
  const wf = k.rules.length > 0 && !k.apps.includes(WORKFLOWS) && !library.get(WORKFLOWS); // the rules' home comes too
  return {
    icon: mark(k.icon), name: k.name, sub: tw("Pack · {length} apps", { length: k.apps.length }), description: k.description ?? "",
    apps: [...k.apps, ...(wf ? [WORKFLOWS] : [])].map((id) => {
      const p = library.get(id) ?? by.get(id), asks = (p ? permsAsked(p.utopia) : []).map((x) => why(x));
      return { icon: p?.utopia.icon ?? ICON, color: p?.utopia.color ?? "", name: ((name) => (id === WORKFLOWS && wf ? tw("{name}, for the rules", { name }) : name))(p ? nm(p) : id), sub: library.get(id) ? tw("You have it") : !p ? tw("Not in Discover, so it's skipped") : asks.length ? asks.join(", ") : tw("Asks for nothing") };
    }),
    folder: mine ? tw("Into your {name} folder.", { name: mine.name }) : tw("A new folder on your home screen: {name}.", { name: k.folder }),
    rules: lines(tw("Rules, off until you turn them on"), k.rules.map((r) => `• ${ruleText(r, name)}`), tw("A rule runs once you turn it on in Workflows and allow its apps in Your data.")),
  };
};

let asked = "", askedCat = "";
/** What the route was opened with (`?q=`): the search starts there. */
export const opening = (q: string, cat = "") => void ((asked = q), (askedCat = cat)); // `?cat=Games` opens on that category

/** Discover: every app you can get, the built-in catalog plus your app sources, best first. A source's newer copy of an installed app is an update. */
const store = () => {
  const all = ranked(), mine = installed(), apps = all.filter((e) => !e.p.utopia.id.startsWith("tool-")), groups = ["All", ...[...CATEGORIES, "Other"].filter((c) => all.some((e) => e.cat === c))]; // a category with nothing in it gets no chip
  seen = sig();
  const cats = groups.map((id) => {
    const every = id === "All" ? apps : all.filter((e) => e.cat === id), es = id === "Games" ? every : every.filter((e) => browsed(e.p)), f = fresh(es); // Games lists every game it has (none are curated), so its chip counts what it shows
    return { id, head: id === "All" ? tw("All apps") : tw(id), apps: es.map(row), all: every.map(row), shelf: f.length ? [{ list: f.map(row) }] : [] };
  });
  const rest = apps.filter((e) => !browsed(e.p) && !isGame(e.p)).map(row), more = tw("More apps, not tested");
  if (rest.length) cats.push({ id: "More", head: more, apps: rest, all: rest, shelf: [] }); // last, so the chips' places above it hold
  return {
    loaded, cats, more: rest.length ? [{ label: more }] : [],
    // the store front: a shelf per category, its top apps, games first (Discover's "All" with no search)
    rows: cats.filter((k) => !["All", "Tools", "More"].includes(k.id) && k.apps.length).sort((a, b) => Number(b.id === "Games") - Number(a.id === "Games")).map((k) => ({ id: k.id, title: k.head, list: k.apps.slice(0, 12) })),
    // the same apps by what they are for (tasks, money, health…): a second row of chips that narrows whatever the category shows
    fits: [{ value: "", label: tw("Any device") }, { value: THERE, label: tw("Works on this device") }],
    families: [{ value: "", label: tw("All families") }, ...byFamily(apps.map((e) => e.p)).map(({ family, apps }) => ({ value: family.id, label: `${tw(family.label)} · ${apps.length}` }))],
    // a chip's count (while searching) follows the search: the runtime counts it, as it filters the list
    chips: groups.flatMap((id, i) => (id === "Tools" ? [] : [{ value: id, label: { "@call": "if", args: { condition: { "@call": "isEmpty", args: { value: { "@path": "/q" } } }, then: tw(id), else: { "@call": "concat", args: { values: [tw(id), " · ", { "@call": "count", args: { list: { "@call": "if", args: { condition: { "@call": "isEmpty", args: { value: { "@path": "/q" } } }, then: { "@path": `/$sys/discover/cats/${i}/apps` }, else: { "@path": `/$sys/discover/cats/${i}/all` } } }, search: { "@path": "/q" }, only: ["name", "description", "id"] } }] } } } } }])), // categories only: a count shows while searching, where it says how many matched; Tools are their own place (a button beside Scan)
    mine: all.flatMap(({ p }) => (mine.has(p.utopia.id) && !apart(p) ? [{ id: p.utopia.id, label: tw(label(p, mine)) }] : [])),
    packs: bundles.length ? [{ list: bundles.map((k) => ({ id: k.id, name: tw(k.name), icon: mark(k.icon), description: tw(k.description ?? ""), count: tw("{length} apps", { length: k.apps.length }) })) }] : [],
  };
};
let shelves: ReturnType<typeof store> | undefined, letter = false; // `letter`: only the link was typed in since, which changes nothing in the list of a thousand apps
provide("discover", "Every app you can get, the built-in catalog plus your app sources, best first: categories, shelves, families, packs, and the open app or pack sheet", () => {
  shelves = (letter && shelves) || store();
  letter = false;
  return {
    ...shelves,
    about: about ? [sheet(about)] : [], pack: pack ? [packSheet(pack)] : [],
    fail: Object.fromEntries(["file", "link", "packs", "app"].map((at) => [at, say(at)])), live: live ? [{ msg: live.msg, icon: live.ok ? "check-circle-outline" : "alert-circle-outline" }] : [], // the paste box's note under it
  };
}, {
  reset: () => void ((about = null), (pack = null), (fail = null), (live = null), (letter = false)), // a sheet or a failed get from the last visit stays behind
  warm: () => (loaded ? undefined : Promise.all([builtin().then((s) => void ((shipped = s), (builtIn = new Set(s.map((p) => p.utopia.id))))), packs().then((k) => void (bundles = k)), indexPublisher().then((x) => void (pub = x))]).then(() => void (loaded = shipped.some((p) => !p.utopia.id.startsWith("tool-"))))), // only the built-in tools: the index could not be fetched, so the next visit asks again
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
  get: ["Get the app on the open sheet (or update it) and open it", "", async () => { const at = about; about = null; if (at) await open(at.p, at.file); }],
  close: ["Close the open sheet", "", () => void ((about = pack = null), (fail = null))],
  showPack: ["Open a pack's sheet", "id:string", (a) => void (pack = bundles.find((k) => k.id === a.id) ?? null)],
  getPack: ["Get the open pack: its apps, its folder and its rules (switched off)", "", async () => {
    const k = pack;
    if (!k) return;
    pack = fail = null; // Utopia's packs hold Utopia's own files, never a source's listing on the same id
    toast(tw("Getting {name}…", { name: k.name }));
    try {
      const { done, problem } = told(await getPack(k, shipped));
      toast(done ?? "");
      if (problem) fail = { at: "packs", msg: problem };
    } catch (e) {
      toast("");
      fail = { at: "packs", msg: tw("Couldn't get {name}: {p2}", { name: k.name, p2: howToFix(e) }) };
    }
  }],
  file: ["Pick an app file from this device", "", async () => {
    fail = null;
    try {
      const p = await pickPackage();
      if (p) take({ pkg: p }); // a file can be another app under an id you have: asked on /open
    } catch (e) {
      fail = { at: "file", msg: howToFix(e) };
    }
  }],
  paste: ["Add an app from a share link, the address of an app file, the app's JSON or YAML, or a game's JSON entry", "link:string", async (a) => {
    fail = null;
    try {
      const text = String(a.link ?? "");
      if (/^\s*\{[\s\S]*"commit"/.test(text)) return void router.push({ pathname: "/game/[id]", params: { id: paste(text) } }); // "Add a game": a pasted JSON entry
      take(await readSource({ kind: "text", input: text }));
    } catch (e) {
      refused({ text: String(a.link ?? ""), source: /^https?:\/\//i.test(String(a.link ?? "").trim()) ? String(a.link).trim() : undefined, error: e });
      fail = { at: "link", msg: said(e) };
    }
  }],
  checkLink: ["Check the paste box as you type: what Install would do, or what is wrong (offline for pasted text; an address is only recognised)", "link:string", async (a) => { const p = await liveProbe(String(a.link ?? "")); if (p !== undefined) live = p; letter = true; }],
  scan: ["Open the QR scanner", "", () => router.push("/scan")],
});
export const discover = system("discover", app, () => ({ q: asked, was: asked, ...(askedCat && { cat: askedCat }) })); // a new search (from empty) goes back to All
