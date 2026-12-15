import { router } from "expo-router";
import { publishOSIndex } from "../../../packages/native/osSearch";
import { catalog } from "../../../packages/device/bundled";
import { hiddenRoute } from "../../../packages/device/bundle";
import { library } from "../../../packages/device/device";
import { find as findData, installed } from "../../../packages/device/home";
import { shownApps } from "../../../packages/device/modes";
import { boxHits, type Hit } from "../../../packages/runtime/onebox";
import type { UtopiaPackage } from "../../../packages/runtime/package";
import { buildIndex, osItems } from "../../../packages/runtime/search";
import app from "../../../apps/system/find.utopia.json";
import { ops, provide, system } from "../capabilities";
import { howToFix } from "../failure";
import { openCode } from "../incoming";
import { t as tr } from "../strings";
import { localize, w } from "../strings/localize";
import { tile } from "./kit";

let q = "", store: UtopiaPackage[] = [], failed = ""; // what is typed, the apps to get, and why the last tap failed
const SUGGEST = [["auto-awesome", "launch.askAI", "/chat"], ["add", "nav.create", "/create"], ["apps", "launch.discover", "/discover"], ["qr-code-scanner", "launch.scan", "/scan"]] as const;
const CODE: Record<string, [string, string, string]> = {
  share: ["group-add", "Join this shared app", "You start as a viewer until the owner adds you."], sync: ["sync", "Pair this device for sync", "Your apps and data will sync with that device."],
  live: ["sports-esports", "Join this live game", "This device becomes a controller once the host lets you in."], app: ["download", "Open this app", "You see what it is before anything is installed."],
};
const go = (id: string) => router.push({ pathname: "/app/[id]", params: { id } });
const hits = (): Hit[] => {
  const mine = shownApps(installed()).map((a) => localize(a)), line = q.trim(), use = library.usage();
  if (line) return boxHits(line, { apps: mine, store: store.filter((p) => !library.get(p.utopia.id)), data: findData(line, mine).hits, ask: !hiddenRoute("/chat"), create: !hiddenRoute("/create") });
  return [...mine.filter((a) => use[a.utopia.id]).sort((a, b) => use[b.utopia.id].at - use[a.utopia.id].at).slice(0, 5).map((app) => ({ kind: "app", app }) as Hit), ...SUGGEST.filter(([, , to]) => !hiddenRoute(to)).map(([icon, key, to]) => ({ kind: "go", to, icon, label: tr(key) }) as Hit)];
};
const group = (h: Hit) => (h.kind === "app" ? (q.trim() ? tr("launch.apps") : tr("launch.recent")) : h.kind === "get" ? tr("launch.getGroup") : h.kind === "data" ? tr("launch.inApps") : h.kind === "go" ? tr("launch.suggest") : "");
const row = (h: Hit): Record<string, unknown> => {
  if (h.kind === "app" || h.kind === "get") return { ...tile(h.app), title: h.app.name, sub: h.app.description, label: tr(h.kind === "get" ? "launch.get" : "launch.open") };
  if (h.kind === "data") return { ...tile(h.hit.app), title: h.hit.text, sub: h.hit.app.name, label: "" };
  if (h.kind === "code") return { glyph: CODE[h.code][0], title: w(CODE[h.code][1]), sub: w(CODE[h.code][2]), label: "" };
  if (h.kind === "go") return { glyph: h.icon, title: h.label, sub: "", label: "" };
  return h.kind === "ask" ? { glyph: "creation", title: tr("launch.askQ", { q: q.trim() }), sub: tr("launch.askSub"), label: "" } : { glyph: "plus", title: tr("launch.createQ", { q: q.trim() }), sub: tr("launch.createSub"), label: "" };
};
const pick = async (h?: Hit) => {
  try {
    failed = "";
    if (!h) return;
    const line = q.trim(), to = (path: "/chat" | "/create", key: string) => router.push(line ? { pathname: path, params: { [key]: line } } : path);
    if (h.kind === "app" || h.kind === "data") go(h.kind === "app" ? h.app.utopia.id : h.hit.app.utopia.id);
    else if (h.kind === "get") { library.install(await library.fetchApp(h.app)); go(h.app.utopia.id); }
    else if (h.kind === "ask") to("/chat", "q");
    else if (h.kind === "create") to("/create", "d");
    else if (h.kind === "code") await openCode(line);
    else if (h.kind === "go") router.push(h.to as never);
  } catch (e) {
    failed = howToFix(e); // a download that doesn't match its listing, a refused publisher, no network
  }
};

/** `/find?q=…`, ⌘K, voice and Shortcuts: the one box. Apps by name, apps to get, what is inside your apps, a pasted Utopia code, Ask Utopia and Create with the line typed. */
provide("find", "The one box: what the typed line finds (apps, apps to get, items inside apps, a pasted code, Ask, Create), each with its group", () => {
  const all = hits();
  return { q, rows: all.map((h, i) => ({ i, ...row(h), head: group(h) && group(h) !== (all[i - 1] && group(all[i - 1])) ? [{ text: group(h) }] : [] })), failed: failed ? [{ text: failed }] : [] };
}, {
  reset: (p) => { q = p?.q ?? ""; failed = ""; },
  warm: () => Promise.all([catalog().then((x) => void (store = x)), publishOSIndex(osItems(buildIndex(installed()))).catch(() => undefined)]).then(() => undefined), // the OS search gets the index once per visit
});
ops("find", {
  type: ["Set the line typed in the box", "q:string", (a) => void (q = String(a.q ?? ""), failed = "")],
  pick: ["Take the row at index i (open, get, join, ask, create)", "i:number", (a) => pick(hits()[Number(a.i)])],
  first: ["Take the first row (Enter)", "", () => pick(hits()[0])],
});
export const find = system("find", app, () => ({ q }));
