import { router } from "expo-router";
import { catalog } from "@utopia/runtime/bundled";
import curated from "@utopia/device/curated.json";
import { hiddenRoute } from "@utopia/device/bundle";
import { library } from "@utopia/device/device";
import { find as findData, installed, lists } from "@utopia/device/home";
import { ShardedSearch } from "@utopia/search";
import { shownApps } from "@utopia/device/modes";
import { boxHits, type DataHit, type Hit } from "@utopia/runtime/onebox";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { ops, provide, system } from "../capabilities";
import { hhmm, ymd } from "@utopia/util/date";
import { howToFix } from "@utopia/util/failure";
import { hand } from "@utopia/util/handed";
import { isPrivate } from "@utopia/runtime/shut";
import { openCode } from "../incoming";
import { t as tr } from "../strings";
import { localize, w } from "../strings/localize";
import { tile, lazyApp } from "./kit";
import { settingsHits } from "./sections";
import { log } from "@utopia/net/log";
const app = lazyApp("find");

let past: string[] = []; // the last lines that led somewhere, newest first: kept until Utopia closes, never stored
let q = "", store: UtopiaPackage[] = [], failed = ""; // what is typed, the apps to get, and why the last tap failed
const SUGGEST = [["auto-awesome", "launch.askAI", "/chat"], ["add", "nav.create", "/create"], ["apps", "launch.discover", "/discover"], ["qr-code-scanner", "launch.scan", "/scan"]] as const;
const CODE: Record<string, [string, string, string]> = {
  share: ["group-add", "Join this shared app", "You start as a viewer until the owner adds you."], code: ["group-add", "Join with this share code", "What it carries opens here; you start as a viewer until the owner adds you."], sync: ["sync", "Pair this device for sync", "Your apps and data will sync with that device."],
  live: ["sports-esports", "Join this live game", "This device becomes a controller once the host lets you in."], app: ["download", "Open this app", "You see what it is before anything is installed."],
};
// ADR 0066: the sharded on-device index finds what a plain scan can't (misspellings, near meanings); built from the apps' lists once per visit, asked as you type.
const index = new ShardedSearch(), rows = new Map<string, DataHit>();
let extra: DataHit[] = [];
const reindex = async () => {
  index.unload(); rows.clear(); // only what is there now: nothing deleted, or of an app locked again, stays findable
  for (const app of shownApps(installed())) {
    if (!library.granted(app.utopia.id)) continue;
    for (const [key, items] of lists(app)) for (const [n, item] of items.entries()) {
      if (!item || typeof item !== "object") continue;
      const id = String(item.id ?? n), fields = Object.entries(item).filter(([k, v]) => typeof v === "string" && k !== "id" && !k.startsWith("$")).map(([k]) => k), text = fields.map((k) => String(item[k])).find(Boolean);
      if (!text) continue;
      rows.set(`${app.utopia.id}/${key}\0${id}`, { app, key, text, id });
      await index.index(`${app.utopia.id}/${key}`, { ...item, id }, fields);
    }
  }
};
const similar = async (line: string) => (line ? (await index.query(line, { limit: 8, semantic: true })).flatMap((h) => rows.get(`${h.collection}\0${h.id}`) ?? []).filter((h) => !isPrivate(h.app.utopia.id)) : []);
const go = (id: string, entry?: string) => router.push({ pathname: "/app/[id]", params: { id, ...(entry && { entry: `${Date.now()}:${entry}` }) } }); // `entry`: <list>:<id>, the row it opens at (newForm.ts openRow); the time makes the same one again a new address
const dedupe = (h: DataHit[]) => h.filter((x, i) => h.findIndex((y) => y.app.utopia.id === x.app.utopia.id && y.key === x.key && y.id === x.id) === i);
const hits = (): Hit[] => {
  const mine = shownApps(installed()).map((a) => localize(a)), line = q.trim(), use = library.usage();
  if (line) return boxHits(line, { apps: mine, store: store.filter((p) => !library.get(p.utopia.id)), data: dedupe([...findData(line, mine).hits, ...extra.filter((h) => !isPrivate(h.app.utopia.id))]), go: settingsHits(line), ask: !hiddenRoute("/chat"), create: !hiddenRoute("/create") });
  return [...mine.filter((a) => use[a.utopia.id]).sort((a, b) => use[b.utopia.id].at - use[a.utopia.id].at).slice(0, 5).map((app) => ({ kind: "app", app }) as Hit), ...past.map((label) => ({ kind: "go", to: "", icon: "history", label }) as Hit), ...SUGGEST.filter(([, , to]) => !hiddenRoute(to)).map(([icon, key, to]) => ({ kind: "go", to, icon, label: tr(key) }) as Hit)];
};
const group = (h: Hit) => (h.kind === "app" ? (q.trim() ? tr("launch.apps") : tr("launch.recent")) : h.kind === "get" ? tr("launch.getGroup") : h.kind === "data" ? tr("launch.inApps") : h.kind === "go" ? (q.trim() ? tr("settings.title") : h.to ? tr("launch.suggest") : tr("launch.recent")) : "");
const MOMENT = /(?<!\S)\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?(?!\S)/g, wall = (t: string) => { const d = new Date(t); return +d ? `${ymd(d)} ${hhmm(d.getHours() * 60 + d.getMinutes())}` : t; }; // a stored time, as the clock here shows it
const row = (h: Hit): Record<string, unknown> => {
  if (h.kind === "app" || h.kind === "get") return { ...tile(h.app), title: h.app.name, sub: h.app.description, label: tr(h.kind === "get" ? "launch.get" : "launch.open") };
  if (h.kind === "data") return { ...tile(h.hit.app), title: h.hit.text.replace(MOMENT, wall), sub: h.hit.app.name, label: "" };
  if (h.kind === "code") return { glyph: CODE[h.code][0], title: w(CODE[h.code][1]), sub: w(CODE[h.code][2]), label: "" };
  if (h.kind === "go") return { glyph: h.icon, title: h.label, sub: "", label: h.to ? "" : w("Search"), again: h.to ? "" : h.label }; // `again`: the screen types it
  return h.kind === "ask" ? { glyph: "creation", title: tr("launch.askQ", { q: q.trim() }), sub: tr("launch.askSub"), label: "" } : { glyph: "plus", title: tr("launch.createQ", { q: q.trim() }), sub: tr("launch.createSub"), label: "" };
};
const pick = async (h?: Hit) => {
  try {
    failed = "";
    if (!h) return;
    const line = q.trim(), to = (path: "/chat" | "/create", key: string) => router.push(line ? { pathname: path, params: { [key]: line } } : path);
    if (line && h.kind !== "code") past = [line, ...past.filter((x) => x.toLowerCase() !== line.toLowerCase())].slice(0, 3); // a pasted code is no search, and may be a secret
    if (h.kind === "app") go(h.app.utopia.id);
    else if (h.kind === "data") go(h.hit.app.utopia.id, h.hit.id && `${h.hit.key}:${h.hit.id}`);
    else if (h.kind === "get") { library.install(await library.fetchApp(h.app), undefined, true); go(h.app.utopia.id); }
    else if (h.kind === "ask") { hand(line); to("/chat", "q"); }
    else if (h.kind === "create") to("/create", "d");
    else if (h.kind === "code") await openCode(line);
    else if (h.kind === "go") router.push(h.to as never);
  } catch (e) {
    failed = howToFix(e); // a download that doesn't match its listing, a refused publisher, no network
  }
};

/** What the list shows, and the rows it was made of: a tap takes the app, page or entry that was seen (Ask and Create take the line as it is typed). `letters`: which letter is waited for; 0: the list says what is typed, and a letter still waiting ends: it must not write its line on the page a tap just opened. */
let shown: { q: string; rows: unknown[]; failed: unknown[] } | undefined, taken: Hit[] = [], letters = 0, typed = 0;
const PAUSE = 150; // ms without a letter before it searches
/** `/find?q=…`, ⌘K, voice and Shortcuts: the one box. Apps by name, apps to get, what is inside your apps, a pasted Utopia code, Ask Utopia and Create with the line typed. */
provide("find", "The one box: what the typed line finds (apps, apps to get, items inside apps, a pasted code, Ask, Create), each with its group", () => {
  if (letters && shown) return shown;
  const all = (taken = hits());
  return (shown = { q, rows: all.map((h, i) => ({ i, ...row(h), head: group(h) && group(h) !== (all[i - 1] && group(all[i - 1])) ? [{ text: group(h) }] : [] })), failed: failed ? [{ text: failed }] : [] });
}, {
  reset: (p) => { q = p?.q ?? ""; failed = ""; extra = []; shown = undefined; taken = []; letters = 0; },
  warm: () => Promise.all([catalog().then((x) => void (store = [...x].sort((a, b) => Number(b.utopia.id in curated.ids) - Number(a.utopia.id in curated.ids)))), reindex().catch((e: unknown) => log("", "sync", `search index not built: ${String(e)}`))]).then(() => undefined),
});
ops("find", {
  type: ["Set the line typed in the box", "q:string", async (a) => {
    const asked = (q = String(a.q ?? "")), me = (letters = ++typed);
    failed = "";
    await new Promise((r) => setTimeout(r, PAUSE));
    if (letters !== me) return; // another letter came: only the last looks through the apps, the store and the data, and until then the list stays as it is
    const more = await similar(asked.trim()).catch(() => []);
    if (letters !== me) return; // a slower, older answer is dropped
    extra = more; letters = 0;
    router.setParams?.({ q });
  }],
  pick: ["Take the row at index i (open, get, join, ask, create)", "i:number", (a) => { const h = (taken.length ? taken : hits())[Number(a.i)]; letters = 0; return pick(h); }],
  first: ["Take the first row (Enter)", "", () => { const h = hits().find((x) => x.kind !== "go" || x.to); letters = 0; return h?.kind === "get" ? router.push({ pathname: "/discover", params: { q: h.app.name } }) : pick(h); }], // Enter never installs, and passes over a past search: it leads nowhere by itself
});
export const find = system("find", app, () => ({ q }));
