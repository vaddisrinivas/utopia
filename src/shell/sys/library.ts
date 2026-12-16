// Shared capabilities for the screens that list and act on your apps (home, app lists): the installed apps with their look and use,
// folders, pinned games, what is new (the feed), where sync stands, opening a route, and what the app menu does.
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { Dimensions, Linking, Platform } from "react-native";
import { waLink } from "../../../packages/blocks/india";
import { toast } from "../../renderer/ui";
import { inbox } from "../../../packages/ai/inbox";
import curated from "../../../packages/device/curated.json";
import { catalog } from "../../../packages/device/bundled";
import { pinnedGames } from "../../games/hub";
import { undoEdit } from "../../../packages/ai/aiedit";
import { library, linkFor, native, sharePackage } from "../../../packages/device/device";
import { stackOf } from "../../../packages/ai/here";
import { archived, clearIconOverride, comingUp, deleteFolder, iconOverride, setIconOverride, folderCover, folders, bigWidgets, gridMetrics, homeCards, homeStyle, installed, isToday, moveTo, newFolder, renameFolder, setArchived, showLabels, togglePin, when, widget, type Widget } from "../../../packages/device/home";
import { plainHome, shownApps, showsWidget } from "../../../packages/device/modes";
import type { UtopiaPackage } from "../../../packages/runtime/package";
import { awayOf, hideAway, parked, saveResume } from "../../../packages/device/resume";
import { soloLive } from "../../../packages/device/solo";
import { isTV } from "../../../packages/device/tv";
import { scoped } from "../../../packages/device/workspace";
import { ops, provide } from "../capabilities";
import "./nav";
import { TOOLS_ID, shelve } from "../Folders";
import { ago, t } from "../strings";
import { localize, nm, w } from "../strings/localize";
import { removeApp, tell } from "../undo";
import { tile } from "./kit";
import { STATE } from "./sync";

const mine = () => scoped(shownApps(installed())).map((a) => localize(a)); // the mode on may show only some, and the open workspace (ADR 0062) only its own
const ranked = () => { const use = library.usage(); return mine().sort((a, b) => (use[b.utopia.id]?.n ?? 0) - (use[a.utopia.id]?.n ?? 0) || (use[b.utopia.id]?.at ?? 0) - (use[a.utopia.id]?.at ?? 0)); };
const rowOf = (a: UtopiaPackage, folder = "", fav = false) => {
  const id = a.utopia.id, u = library.usage()[id];
  return { id, name: a.name, ...tile(a), pinned: library.pinned().includes(id), archived: archived().includes(id), folder, loose: !folder, fav, uses: u?.n ?? 0, at: u?.at ?? 0, ago: u ? ago(u.at) : "" };
};
const find = (id: unknown) => { const a = library.get(String(id)); if (!a) throw new Error(w("No such app")); return a; };

provide("apps", "Installed apps, most used first: id, name, icon, glyph, color, url (its look on the home), pinned, archived, folder (id, or empty) and loose, fav (the dock: pinned, else the 4 most used), uses, at (last used), ago", () => {
  const all = ranked(), at = new Map(shelve(all).shelves.flatMap((f) => f.apps.map((id) => [id, f.id] as const))), live = all.filter((a) => !archived().includes(a.utopia.id)), pins = live.filter((a) => library.pinned().includes(a.utopia.id));
  const fav = new Set((pins.length ? pins : live).slice(0, 4).map((a) => a.utopia.id));
  return all.map((a) => rowOf(a, at.get(a.utopia.id), fav.has(a.utopia.id)));
});
provide("folders", "Home folders (yours, then Tools, worked out): id, name, cover image, tools (the built-in one), count, apps", () =>
  shelve(ranked()).shelves.map((f) => ({ id: f.id, name: f.name, cover: folderCover(f.id) ?? "", tools: f.id === TOOLS_ID, count: f.list.length, apps: f.list.map((a) => rowOf(a, f.id)) })));
provide("pinnedGames", "Games pinned to the home: key, name, accent colour", () => pinnedGames().map((g) => ({ key: g.key, name: g.name, accent: g.accent })));
provide("syncStatus", "Where your data is now: state (uploaded, device, waiting, conflicted), icon, label with the pending count, tone, and the route a tap opens", () => {
  const st = library.dataState(), tone = st.state === "uploaded" ? "good" : st.state === "device" ? "muted" : st.state === "waiting" ? "warn" : "bad";
  return { state: st.state, icon: STATE[st.state].icon, tone, label: `${STATE[st.state].label()}${st.pending ? ` · ${st.pending}` : ""}`, to: st.state === "conflicted" ? "/conflicts" : "/settings/sync", warn: st.state === "conflicted" || st.state === "waiting" ? [{}] : [] }; // `warn`: only a state that needs you shows on the home (Settings › Storage keeps the rest)
});
let offer: UtopiaPackage[] = []; // the shipped catalog, read once for the wide home's suggestions
/** A desktop-wide window (1100 points: the sidebar and two columns of at least a phone's width each): Home is a dashboard, not the phone's single column. */
const DASHBOARD = 1100;
const wide = () => !isTV() && Dimensions.get("window").width >= DASHBOARD;
const stat = (x: Widget) => ({ id: x.app.utopia.id, name: x.app.name, value: x.stats[0].value, label: x.stats[0].label, pct: x.stats[0].pct ?? -1 });
provide("feed", "What is new for the home: day and date, news (unseen inbox, open conflicts), dated items soon, cards and widgets from apps, what you missed while away, parked apps, recent apps, the grid's cell size and the wallpaper", () => {
  const apps = mine(), use = library.usage(), plain = plainHome(), put = archived(), rank = ranked().filter((a) => !put.includes(a.utopia.id)), ids = new Set(rank.map((a) => a.utopia.id));
  const pins = library.pinned().flatMap((id) => rank.filter((a) => a.utopia.id === id)), order = [...new Set([...pins, ...rank])];
  const news = library.inbox().filter((n) => !n.info && n.at > Number(globalThis.localStorage.getItem("utopia:inboxSeen") ?? 0)).length + library.conflicts().filter((c) => !c.done).length + inbox.waiting().length; // a step an agent waits on counts until it is answered
  const away = awayOf({ inbox: library.inbox(), changed: (since) => library.ids().filter((id) => library.history(id)[0]?.why === "Before a sync" && library.history(id)[0].at > since) });
  const soon = plain ? [] : comingUp(apps), m = gridMetrics(), now = new Date(), one = soloLive(library.get);
  return {
    day: now.toLocaleDateString(undefined, { weekday: "long" }), date: now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }),
    news, today: soon.filter((x) => isToday(x.date)).length, note: news || soon.some((x) => isToday(x.date)) ? [{}] : [], tvRow: isTV() ? [{}] : [], tv: isTV(), cell: isTV() ? 220 : m.min, icon: isTV() ? 88 : m.icon,
    soon: soon.map((x) => ({ key: x.key, id: x.app.utopia.id, text: x.text, line: `${when(x.date)} · ${x.app.name}` })),
    soonW: wide() ? soon.slice(0, 6).map((x) => ({ key: x.key, id: x.app.utopia.id, text: x.text, line: `${when(x.date)} · ${x.app.name}` })) : [],
    compact: Dimensions.get("window").width < 600 ? [{}] : [], // the sidebar (medium and up) has the one search box
    wideOn: wide() ? [{}] : [], narrow: wide() ? [] : [{}], fresh: wide() && apps.length < 10 ? [{}] : [],
    soonNone: wide() && !soon.length ? [{}] : [], recentNone: wide() && !apps.some((a) => use[a.utopia.id]) ? [{}] : [],
    suggestOn: wide() && offer.some((o) => !library.get(o.utopia.id) && curated.ids.includes(o.utopia.id)) ? [{}] : [],
    suggest: wide() ? curated.ids.filter((id) => !library.get(id)).flatMap((id) => offer.find((o) => o.utopia.id === id) ?? []).slice(0, 6).map((o) => ({ id: o.utopia.id, name: o.name, line: o.description ?? "", ...tile(o) })) : [],
    glances: wide() ? order.flatMap((a) => (showsWidget(a.utopia.id) ? widget(a) ?? [] : [])).slice(0, 8).map(stat) : [],
    cards: plain || wide() ? [] : homeCards(apps).map((x) => ({ id: x.app.utopia.id, title: x.title, screen: x.to.screen ?? "", ...tile(x.app), line: x.stats.map((s) => `${s.value} ${s.label}`.trim()).join(" · ") })),
    widgets: order.flatMap((a) => (showsWidget(a.utopia.id) ? widget(a) ?? [] : [])).slice(0, 4).map(stat),
    away: away ? [{ since: away.since, text: [away.inbox ? w("{n} new in your inbox", { n: away.inbox }) : "", away.changed.length ? w("{n} apps changed on your other devices", { n: away.changed.length }) : ""].filter(Boolean).join(" · ") }] : [],
    parked: parked().flatMap((p) => (ids.has(p.app) ? [{ id: p.app, name: apps.find((a) => a.utopia.id === p.app)!.name, note: p.note }] : [])),
    recent: apps.filter((a) => use[a.utopia.id]).sort((a, b) => use[b.utopia.id].at - use[a.utopia.id].at).slice(0, 6).map((a) => rowOf(a)),
    style: homeStyle(), labels: showLabels(), big: bigWidgets(), back: one && library.get(one) ? [{ id: one, name: library.get(one)!.name }] : [],
  };
}, { warm: () => catalog().then((l) => void (offer = l), () => undefined) });

const share = async (a: UtopiaPackage) => {
  const url = linkFor(a);
  try {
    if (Platform.OS === "web" && navigator.share) return void (await navigator.share({ title: a.name, url }).catch(() => undefined));
    await Clipboard.setStringAsync(url);
    toast(t("menu.copied"));
  } catch {
    toast(t("menu.copyFailed"));
  }
};
ops("library", {
  open: ["Open an installed app, on one of its screens if given", "id:string screen?:string", (a) => void (a.screen ? router.push({ pathname: "/app/[id]/[screen]", params: { id: String(a.id), screen: String(a.screen) } }) : router.push({ pathname: "/app/[id]", params: { id: String(a.id) } }))],
  pin: ["Pin an app to the home", "id:string", (a) => void (!library.pinned().includes(String(a.id)) && (togglePin(String(a.id)), toast(t("menu.pinned", { app: find(a.id).name }))))],
  unpin: ["Unpin an app from the home", "id:string", (a) => void (library.pinned().includes(String(a.id)) && (togglePin(String(a.id)), toast(t("menu.unpinned", { app: find(a.id).name }))))],
  archive: ["Archive an app (search still finds it) or bring it back", "id:string on:boolean", (a) => { setArchived(String(a.id), !!a.on); toast(a.on ? w("Archived {name}: search still finds it", { name: find(a.id).name }) : w("Unarchived {name}", { name: find(a.id).name })); }],
  remove: ["Remove an app; its toast has Undo", "id:string", (a) => { const x = find(a.id); toast(w("Removed {name}", { name: nm(x) }), removeApp(x.utopia.id)); }],
  share: ["Share an app's link (the share sheet, else copied)", "id:string", (a) => share(find(a.id))],
  whatsapp: ["Share an app's link on WhatsApp: its chat list opens with the message typed in, nothing is sent", "id:string", (a) => void Linking.openURL(waLink("", `${nm(find(a.id))}\n${linkFor(find(a.id))}`))],
  shareFile: ["Share an app as a file", "id:string", (a) => sharePackage(find(a.id))],
  qr: ["An app's link, for a QR code: with `data`, with its data in it", "id:string data?:boolean", (a) => linkFor(find(a.id), a.data ? library.data(String(a.id)) : undefined), "string"],
  park: ["Park the open app with a note, and leave it: it comes back where it was left", "id:string note?:string", (a) => {
    const stack = stackOf(String(a.id)), name = nm(find(a.id));
    if (!stack) throw new Error(w("Open {name} first", { name }));
    saveResume(String(a.id), stack, String(a.note ?? "").trim() || w("Parked"));
    toast(w("Parked {name}", { name }));
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }],
  undoAiEdit: ["Put an app back as it was before its last AI edit", "id:string", (a) => { undoEdit(String(a.id)); toast(w("{name} is back as before the AI edit", { name: find(a.id).name })); }],
  lock: ["Lock an app's data behind this device's own check, or turn the lock off", "id:string on:boolean", async (a) => {
    if (!(await library.setLock(String(a.id), !!a.on))) throw new Error(w("{name} didn't open: the check didn't pass", { name: find(a.id).name }));
    toast(a.on ? w("Locked {name}", { name: find(a.id).name }) : w("{name} isn't locked now", { name: find(a.id).name }));
  }],
  icon: ["Give an app an icon of its own: an emoji, a photo (`photo`), a colour, or `reset` to its own", "id:string emoji?:string color?:string photo?:boolean reset?:boolean", async (a) => {
    const id = String(a.id), cur = iconOverride(id), color = a.color ? String(a.color) : cur?.color;
    if (a.reset) return clearIconOverride(id);
    const image = a.photo ? await native("pickImage", { camera: true }, "utopia").catch(() => null) : null; // nothing when cancelled or photos aren't allowed
    if (a.photo && typeof image !== "string") return;
    setIconOverride(id, image ? { image: image as string, color } : a.emoji ? { emoji: String(a.emoji), color } : { ...cur, color });
  }],
  grant: ["Allow an app's contributions (its home card, shared types)", "id:string", (a) => void (library.grant(String(a.id)), tell())],
  revoke: ["Stop allowing an app's contributions", "id:string", (a) => void (library.revoke(String(a.id)), tell())],
  move: ["Put an app in a folder, or (no folder) out of its folder", "id:string folder?:string", (a) => { moveTo(String(a.id), a.folder ? String(a.folder) : undefined); toast(a.folder ? w("Moved {name} to {name2}", { name: find(a.id).name, name2: folders().find((f) => f.id === a.folder)?.name ?? "" }) : w("Moved {name} out", { name: find(a.id).name })); }],
  newFolder: ["Make a folder, with an app in it if given", "name:string id?:string", (a) => void newFolder(String(a.name), ...(a.id ? [String(a.id)] : []))],
  renameFolder: ["Rename a folder", "id:string name:string", (a) => renameFolder(String(a.id), String(a.name))],
  deleteFolder: ["Delete a folder (its apps stay); its toast has Undo", "id:string", (a) => { const f = folders().find((x) => x.id === a.id); if (f) toast(t("menu.deletedFolder", { folder: f.name }), deleteFolder(f.id)); }],
  seen: ["Hide the 'while you were away' line", "since:number", (a) => hideAway({ since: Number(a.since), inbox: 0, changed: [], parked: 0 })],
});
